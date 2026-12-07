const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const planner = vm.createContext({});
for (const script of ['nutrition.js', 'planner.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../Portion.app/Contents/Resources', script),'utf8'), planner);
}
const food = (name,kcal,protein,role='') => ({name,id:name,kcal,protein,role,pack:100,price:1,carbs:0,fat:0});
const library = [food('Curd',98,19),food('Milk',35,3.3),food('Pork',180,20),food('Rice',350,7),food('Banana',88,1.1)];

test('every suggestion reaches protein using only library ingredients, including when over calories', () => {
  for (const kcal of [187.6, 0, -70]) {
    const found = planner.suggestMeals(library,{kcal,protein:49.88});
    assert.equal(found.product.items[0].product.name,'Curd');
    assert.equal(found.product.items[0].grams,263);
    for (const kind of ['product','simple','cooked']) {
      const items=found[kind].items;
      assert.ok(items.every(item=>library.includes(item.product)));
      assert.ok(planner.totals(items).protein>=49.88);
      if(kind!=='product') assert.ok(items.length>=2);
    }
  }
});
test('unclassified names qualify from their label and explicit exclusions still apply', () => {
  const unknown=food('Brand X',90,20);
  const options=planner.suggestMeals([...library,unknown,food('Excluded',25,20,'other')],{protein:30,kcal:50});
  assert.equal(options.product.items[0].product,unknown);
  assert.equal(options.product.items[0].grams,150);
});
test('met goals and missing protein sources yield no suggestions', () => {
  assert.deepEqual(Object.keys(planner.suggestMeals(library,{protein:0,kcal:0})),[]);
  assert.deepEqual(Object.keys(planner.suggestMeals([food('Oil',900,0)],{protein:10,kcal:-50})),[]);
});

test('a removed meal frees calories and changes the best offer even at the same protein target', () => {
  const foods=[...library,food('Eggs',130,10),food('Pasta',370,13),food('Peas',311,22)];
  const rank = budget => Object.values(planner.suggestMeals(foods,{kcal:budget,protein:54.83}))
    .sort((a,b)=>planner.compareOffers(a,b,budget));
  const tight=rank(187.6)[0], roomy=rank(1045.6)[0];
  assert.equal(tight.recipe.name,'Curd');
  assert.equal(tight.items[0].grams,289);
  assert.ok(Math.abs(roomy.kcal-1045.6)<1e-8);
  assert.ok(roomy.protein>=54.83);
  assert.ok(roomy.items.length>1);
});

test('calories can be filled after protein is met, and ties favor less excess protein', () => {
  const foods=[food('Rice',350,7),food('Pork',180,20),food('Milk',35,3.3)];
  const found=planner.suggestMeals(foods,{kcal:350,protein:-5});
  assert.equal(found.product.kcal,350);
  assert.equal(found.product.items[0].product.name,'Rice');
  assert.ok(planner.compareOffers({kcal:350,protein:9},{kcal:350,protein:10},350)<0);
});

test('pressing Fill protein loads the latest journal and brings the recalculated offers into view', async () => {
  const foods=[...library,food('Eggs',130,10),food('Pasta',370,13),food('Peas',311,22)];
  const logged=food('Previous meals',1554.4,95.17,'other');
  const removed=food('Removed meal',858,4.95,'other');
  const entry=product=>({date:'2026-12-01',items:[{product,grams:100}]});
  const old={revision:'before',goals:{kcal:2600,protein:150},products:foods,meals:[entry(logged),entry(removed)]};
  const latest={...old,revision:'after',meals:[entry(logged)]};
  const elements={};
  let scrolled=false;
  const get=id=>elements[id]??={isConnected:true,querySelectorAll:()=>[],scrollIntoView:()=>{scrolled=true}};
  const ctx=vm.createContext({main:{},$:get,state:old,saving:false,header:()=>'',esc:String,fmt:String,
    money:String,rpc:async op=>{assert.equal(op,'load');return latest},notify:assert.fail});
  for(const name of ['nutrition','planner','goals'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../Portion.app/Contents/Resources',name+'.js'),'utf8'),ctx);
  ctx.dateKey=()=>'2026-12-01';
  ctx.applyJournal=journal=>{ctx.state=journal};
  vm.runInContext('proteinSuggestionsOpen=true; goalsView()',ctx);
  assert.match(get('options').innerHTML,/263 g Curd/);
  await get('fill').onclick();
  assert.equal(ctx.state,latest);
  assert.match(get('options').innerHTML,/Energy on target/);
  assert.match(get('options').innerHTML,/^<section[^>]*><small>Cooked meal/);
  assert.ok(scrolled);
});

test('meal names and preparation use the selected library products', () => {
  const foods=[food('Curd',98,19),food('Oats',352,14.9)];
  const bowl=planner.suggestMeals(foods,{kcal:1045.6,protein:54.83}).simple;
  assert.equal(bowl.recipe.name,'Curd & Oats');
  assert.match(bowl.recipe.method,/Oats.*Curd/);
  assert.doesNotMatch(bowl.recipe.method,/yogurt/i);
  const alternatives=[food('Skyr',63,11,'yogurt'),food('Rye flakes',330,10,'oats')];
  const other=planner.suggestMeals(alternatives,{kcal:350,protein:30}).simple;
  assert.equal(other.recipe.name,'Skyr & Rye flakes');
  assert.match(other.recipe.method,/Rye flakes.*Skyr/);
});

test('salmon and a saved starch replace the short standalone offer and can be logged together', async () => {
  const salmon=food('Salmon',240,15), pasta=food('Pasta',370,13);
  const foods=[salmon,pasta,food('Curd',98,19),food('Oats',352,14.9)];
  const state={goals:{kcal:1045.6,protein:54.83},products:foods,meals:[]};
  const elements={}, buttons=[];
  const get=id=>elements[id]??={isConnected:true,querySelectorAll:()=>buttons};
  const ctx=vm.createContext({main:{},$:get,state,saving:false,fmt:String,esc:String,header:()=>'',money:String,
    notify:()=>{},uid:()=>'meal1',commit:async next=>{ctx.state=next}});
  for(const name of ['nutrition','planner','goals'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../Portion.app/Contents/Resources',name+'.js'),'utf8'),ctx);
  const offers=ctx.suggestMeals(foods,state.goals);
  const pairs=Object.entries(offers).filter(([,offer])=>offer.recipe.name==='Salmon & Pasta');
  assert.equal(pairs.length,1);
  assert.equal(offers.product,undefined);
  const [kind,pair]=pairs[0];
  assert.equal(pair.kcal,1045.6);
  assert.equal(pair.protein,56.44);
  buttons.push({dataset:{log:kind},isConnected:true});
  vm.runInContext('proteinSuggestionsOpen=true; goalsView()',ctx);
  assert.match(get('options').innerHTML,/300 g Salmon/);
  assert.match(get('options').innerHTML,/88 g Pasta/);
  await buttons[0].onclick();
  const meal=ctx.state.meals[0];
  assert.equal(meal.name,'Salmon & Pasta');
  assert.equal(meal.items.length,2);
  assert.equal(meal.items[0].product,salmon);
  assert.equal(meal.items[1].product,pasta);
  assert.equal(ctx.totals(meal.items).kcal,1045.6);
  const excluded=ctx.suggestMeals([salmon,{...pasta,role:'other'}],state.goals);
  assert.deepEqual(Object.keys(excluded),['product']);
});

test('history groups meals by local date and opens only the selected day', () => {
  const elements=new Map();
  let buttons=[];
  const makeDay=(day,panel)=>{
    const attr={'aria-controls':panel};
    return {dataset:{day},getAttribute:key=>attr[key],setAttribute:(key,value)=>{attr[key]=value}};
  };
  const main={innerHTML:'',querySelectorAll:selector=>selector==='[data-day]'?buttons:[]};
  const get=id=>{
    if(!elements.has(id))elements.set(id,{});
    return elements.get(id);
  };
  const meal=(id,date,grams)=>({id,name:id,date,items:[{product:library[0],grams}]});
  const state={products:library,meals:[meal('Snack','2026-12-01',100),meal('Breakfast','2026-12-02',200),meal('Lunch','2026-12-01',50)]};
  elements.set('main',main);
  const ctx=vm.createContext({document:{getElementById:get},window:{portionDesktopRPC:()=>new Promise(()=>{})},initialJournal:state,REFERENCES:[]});
  const dir=path.join(__dirname,'../Portion.app/Contents/Resources');
  for(const name of ['nutrition.js','goals.js','app.js'])vm.runInContext(fs.readFileSync(path.join(dir,name),'utf8'),ctx);
  vm.runInContext('state=initialJournal',ctx);
  buttons=[makeDay('2026-12-02','dayMeals0'),makeDay('2026-12-01','dayMeals1')];
  ctx.historyView();
  assert.match(main.innerHTML,/Wednesday, 2 December 2026[\s\S]*Breakfast[\s\S]*Tuesday, 1 December 2026[\s\S]*2 meals · 147 kcal[\s\S]*Snack[\s\S]*Lunch/);
  buttons[0].onclick(); buttons[1].onclick();
  assert.equal(get('dayMeals0').hidden,true);
  assert.equal(get('dayMeals1').hidden,false);
  ctx.historyView();
  assert.match(main.innerHTML,/data-day="2026-12-01"[^>]+aria-expanded="true"/);
  assert.match(main.innerHTML,/data-edit-meal="Snack"/);
  assert.match(main.innerHTML,/data-delete="Lunch"/);
  state.meals=[];
  ctx.historyView();
  assert.match(main.innerHTML,/Save your first meal/);
});

function trainingContext(extra={}) {
  let seq=0;
  const context=vm.createContext({uid:()=>String(++seq),dateKey:()=>'2026-12-05',structuredClone,
    esc:String,fmt:String,...extra});
  for(const name of ['fitness','sync']) vm.runInContext(fs.readFileSync(
    path.join(__dirname,'../Portion.app/Contents/Resources',name+'.js'),'utf8'),context);
  return context;
}

test('repeating a template copies the most recent matching session set by set and preserves history',()=>{
  const ctx=trainingContext();
  const routine={id:'push',version:'v1',name:'Push 1',exercises:[{id:'bench',name:'Bench',sets:[{reps:8},{reps:8}]}]};
  const first=ctx.workoutFrom(routine,[]);
  assert.equal(first.exercises[0].sets[0].kg,'');
  first.exercises[0].sets=[{kg:45,reps:9},{kg:42.5,reps:7}];
  const older={...first,date:'2026-11-01',exercises:[]};
  const unrelated={...first,templateId:'pull',date:'2026-12-06',exercises:[]};
  const next=ctx.workoutFrom(routine,[older,unrelated,first]);
  assert.deepEqual(structuredClone(next.exercises[0].sets),first.exercises[0].sets);
  next.exercises[0].sets[1].reps=9;
  assert.equal(first.exercises[0].sets[1].reps,7);
  const expanded=structuredClone(routine);
  expanded.version='v2';
  expanded.exercises[0].sets.push({reps:6});
  const edited=ctx.workoutFrom(expanded,[first]);
  assert.equal(edited.exercises[0].sets[1].kg,42.5);
  assert.equal(edited.exercises[0].sets[2].reps,6);
  assert.equal(edited.exercises[0].sets[2].kg,'');
  assert.equal(ctx.workoutFrom(null,[first]).templateId,null);
});

test('weight charts use dated points, and lifts use the heaviest set each day',()=>{
  const ctx=trainingContext();
  const workout=(date,name,kg)=>({date,exercises:[{name,sets:[{kg,reps:4}]}]});
  const points=ctx.exerciseProgress([workout('2026-12-05','Bench',25),workout('2026-12-01','BENCH',20),
    workout('2026-12-05','Bench',30),workout('2026-12-02','Squat',80)],'Bench');
  assert.deepEqual(JSON.parse(JSON.stringify(points)),[{date:'2026-12-01',kg:20},{date:'2026-12-05',kg:30}]);
  assert.doesNotMatch(ctx.weightChart([points[0]],'Body weight'),/NaN|Infinity/);
});

test('legacy journals merge independent fitness edits and flag conflicting weigh-ins',()=>{
  const ctx=trainingContext(), base={products:[],meals:[]};
  const weight={id:'2026-12-05',date:'2026-12-05',kg:72};
  const other={...base,workouts:[{id:'pull'}]};
  const merged=ctx.mergeJournal(base,{...base,weights:[weight]},other);
  assert.equal(merged.weights[0],weight);
  assert.equal(merged.workouts[0].id,'pull');
  assert.throws(()=>ctx.mergeJournal(base,{...base,weights:[weight]},{...base,weights:[{...weight,kg:74}]}),/changed/);
});

test('the workout editor keeps a draft across reload and finishes through the journal save',async()=>{
  const elements=new Map(),storage=new Map(), journal={products:[],meals:[]};
  const get=id=>{
    if(!elements.has(id))elements.set(id,{querySelector:()=>({})});
    return elements.get(id);
  };
  const make=()=>{
    const ctx=trainingContext({$:get,state:journal,modal:()=>{},dialog:{close(){}},notify:()=>{},
      localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
    ctx.commit=async next=>Object.assign(journal,next);
    ctx.workoutsView=()=>{};
    return ctx;
  };
  const ctx=make();
  const template={id:'push',name:'Push',exercises:[{id:'p',name:'Press',sets:[{reps:9}]}]};
  let draft=ctx.workoutFrom(template,[]);
  ctx.trainingEditor(draft,false);
  assert.match(get('exerciseList').innerHTML,/<input type="text" inputmode="decimal" required data-field="kg"/);
  const kgField={value:'27,5',dataset:{field:'kg'},closest:()=>({dataset:{exercise:'0',set:'0'}})};
  get('trainingForm').oninput({target:kgField});
  const reloaded=make();
  draft=reloaded.currentDraft();
  assert.equal(draft.exercises[0].sets[0].kg,'27,5');
  draft.exercises[0].sets.push({kg:'27.5',reps:8},{kg:0,reps:7});
  reloaded.trainingEditor(draft,false);
  let focused;
  get('exerciseList').querySelector=selector=>({focus:()=>{focused=selector}});
  for(const invalid of ['','-1','27,5.1','abc','9'.repeat(310)]){
    draft.exercises[0].sets[1].kg=invalid;
    await get('trainingForm').onsubmit({preventDefault(){}});
    assert.match(get('trainingStatus').textContent,/Press, set 2/);
    assert.match(focused,/data-set="1"/);
    assert.equal(get('reviewWorkout').onsubmit,undefined);
  }
  draft.exercises[0].sets[1].kg='27.5';
  await get('trainingForm').onsubmit({preventDefault(){}});
  assert.equal(journal.workouts,undefined);
  await get('reviewWorkout').onsubmit({preventDefault(){}});
  const exercise=journal.workouts[0].exercises[0];
  assert.equal(exercise.useAsDefault,true);
  assert.deepEqual(structuredClone(exercise.sets),[{kg:27.5,reps:9},{kg:27.5,reps:8},{kg:0,reps:7}]);
  assert.equal(reloaded.workoutFrom(template,journal.workouts).exercises[0].sets[0].kg,27.5);
  assert.equal(reloaded.exerciseProgress(journal.workouts,'Press')[0].kg,27.5);
  assert.equal(storage.size,0);
});

test('logging weight updates a selected date without duplicating its measurement', async()=>{
  const results={}, stored={products:[],meals:[],weights:[{id:'2026-12-01',date:'2026-12-01',kg:70}]};
  const get=id=>results[id]??={};
  const ctx=trainingContext({$:get,state:stored,modal:(title,html)=>{
    assert.match(html,/<input type="text" inputmode="decimal" id="weighKg"/);
  },notify:()=>{},dialog:{close(){}}});
  ctx.commit=async next=>Object.assign(stored,next);
  ctx.weightView=()=>{};
  ctx.weightForm();
  get('weighDate').value='2026-12-01';
  get('weighDate').onchange();
  assert.equal(get('weighKg').value,70);
  get('weighKg').value='70.5';
  await get('weightForm').onsubmit({preventDefault(){}});
  assert.equal(stored.weights.length,1);
  assert.equal(stored.weights[0].kg,70.5);
  get('weighDate').value='2026-12-05';
  get('weighDate').onchange();
  for (const invalid of ['86,3.2','abc','0','-1']) {
    get('weighKg').value=invalid;
    await get('weightForm').onsubmit({preventDefault(){}});
    assert.equal(stored.weights.length,1);
    assert.match(get('weighStatus').textContent,/positive weight/);
  }
  get('weighKg').value='86,3';
  await get('weightForm').onsubmit({preventDefault(){}});
  assert.equal(stored.weights.length,2);
  assert.equal(stored.weights[1].kg,86.3);
});

test('posterior rotation shares selected exercise sets across templates and skips unchecked sessions',()=>{
  const ctx=trainingContext();
  const routine=(id,name)=>({id,name,version:id,exercises:[{id:id+'-rdl',name:id==='p1'?'RDL':' rdl ',sets:[{reps:8},{reps:8}]}]});
  const p1=routine('p1','Posterior 1'), p2=routine('p2','Posterior 2');
  const first=ctx.workoutFrom(p1,[]);
  first.date='2026-12-01';
  first.exercises[0].sets=[{kg:80,reps:8},{kg:75,reps:9}];
  const frontier={date:'2026-12-02',exercises:[{name:'Press',sets:[{kg:20,reps:10}],useAsDefault:true}]};
  const second=ctx.workoutFrom(p2,[frontier,first]);
  assert.deepEqual(structuredClone(second.exercises[0].sets),first.exercises[0].sets);
  second.date='2026-12-03';
  second.exercises[0].sets=[{kg:85,reps:7},{kg:80,reps:8}];
  second.exercises[0].useAsDefault=true;
  const custom={date:'2026-12-04',templateId:null,exercises:[
    {name:'RDL',sets:[{kg:40,reps:15}],useAsDefault:false},
    {name:'Press',sets:[{kg:22,reps:10}],useAsDefault:true}]};
  const sessions=[second,custom,frontier,first];
  assert.deepEqual(structuredClone(ctx.workoutFrom(p1,sessions).exercises[0].sets),second.exercises[0].sets);
  assert.equal(ctx.exerciseDefaults(sessions).get('press').sets[0].kg,22);
  assert.equal(ctx.exerciseProgress(sessions,'RDL').at(-1).kg,40);
  custom.exercises[0].useAsDefault=true;
  const next=ctx.workoutFrom(p2,sessions);
  assert.deepEqual(structuredClone(next.exercises[0].sets),[{kg:40,reps:15},{kg:'',reps:8}]);
});

test('finish review saves a mixed selection atomically and leaves history and draft intact on failure',async()=>{
  const elements={}, get=id=>elements[id]??={querySelector:()=>({})};
  let markup,fail=true;
  const journal={workouts:[]};
  const ctx=trainingContext({state:journal,$:get,modal:(title,html)=>{markup=html},dialog:{close(){}},notify:()=>{}});
  ctx.workoutsView=()=>{};
  ctx.commit=async next=>{
    if(fail) throw Error('Disconnected');
    Object.assign(journal,next);
  };
  const draft={id:'w',date:'2026-12-05',templateId:'posterior',exercises:['RDL','Curl'].map(name=>({name,sets:[{kg:25,reps:10}]}))};
  ctx.rememberWorkout(draft);
  ctx.reviewWorkout(draft,structuredClone(draft));
  assert.equal((markup.match(/ checked>/g)||[]).length,2);
  get('reviewWorkout').onchange({target:{dataset:{choice:'1'},checked:false}});
  const submit=()=>get('reviewWorkout').onsubmit({preventDefault(){}});
  await submit();
  assert.equal(get('reviewStatus').textContent,'Disconnected');
  assert.equal(ctx.currentDraft(),draft);
  assert.equal(journal.workouts.length,0);
  fail=false;
  await submit();
  const saved=journal.workouts[0];
  assert.equal(saved.exercises.length,2);
  assert.equal(saved.exercises[0].useAsDefault,true);
  assert.equal(saved.exercises[1].useAsDefault,false);
});

test('main navigation opens Nutrition and routes all five tools within it',async()=>{
  const dir=path.join(__dirname,'../Portion.app/Contents/Resources');
  const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
  function buttons(markup,attr) {
    return [...markup.matchAll(new RegExp('<button data-'+attr+'="([^"]+)">','g'))].map(([,id])=>({
      dataset:{[attr]:id},classList:{toggle(){}},
      setAttribute(key,value){this[key]=value},removeAttribute(key){delete this[key]}
    }));
  }
  const tabs=buttons(html,'page'), elements={}, get=id=>elements[id]??={};
  assert.deepEqual(tabs.map(b=>b.dataset.page),['nutrition','weight','workouts']);
  let tools;
  get('main').querySelectorAll=()=>tools=buttons(get('main').innerHTML,'tool');
  const ctx=vm.createContext({document:{getElementById:get,querySelectorAll:()=>tabs,addEventListener(){}},
    window:{portionPhoneRPC:async({op})=>op==='load'?{version:1,products:[],meals:[]}:null,scrollTo(){}},
    REFERENCES:[],setInterval(){}});
  for(const name of ['nutrition','goals','fitness','app'])
    vm.runInContext(fs.readFileSync(path.join(dir,name+'.js'),'utf8'),ctx);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(tabs[0]['aria-current'],'page');
  assert.match(get('main').innerHTML,/<h1>Nutrition<\/h1>/);
  assert.deepEqual(tools.map(b=>b.dataset.tool),['library','meal','history','goals','insights']);
  const views={library:'libraryView',meal:'mealView',history:'historyView',goals:'goalsView',insights:'insightView',weight:'weightView',workouts:'workoutsView'};
  let shown;
  for(const [page,view] of Object.entries(views))ctx[view]=()=>{shown=page};
  for(const button of tools){
    button.onclick();
    assert.equal(shown,button.dataset.tool);
    assert.equal(tabs[0]['aria-current'],'location');
    tabs[0].onclick();
  }
  assert.equal(vm.runInContext('proteinSuggestionsOpen',ctx),true);
  for(const button of tabs.slice(1)){
    button.onclick();
    assert.equal(shown,button.dataset.page);
    assert.equal(button['aria-current'],'page');
    assert.equal(tabs[0]['aria-current'],undefined);
  }
});

test('workout drafts survive profile changes without sharing local sets',()=>{
  const storage=new Map();
  const forProfile=profileId=>trainingContext({state:{profileId},localStorage:{
    getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
  storage.set('portion.workout.draft.v1',JSON.stringify({name:'Existing draft'}));
  const other=forProfile('sister');
  assert.equal(other.currentDraft(),null);
  other.rememberWorkout({name:'Sister workout'});
  assert.equal(forProfile('default').currentDraft().name,'Existing draft');
  assert.equal(forProfile('sister').currentDraft().name,'Sister workout');
});

test('desktop selection scopes journal requests and each phone uses its assigned profile',async()=>{
  const dir=path.join(__dirname,'../Portion.app/Contents/Resources');
  const storage=new Map(), people=[{id:'default',name:'Sister'},{id:'second',name:'Boyfriend'}];
  async function launch(phone){
    const elements={}, get=id=>elements[id]??={querySelectorAll:()=>[]};
    const requests=[];
    const bridge=async msg=>{
      requests.push(msg);
      if(msg.op==='profiles')return [...people];
      if(msg.op==='load'){
        const person=phone?people[0]:people.find(p=>p.id===msg.profileId);
        return {version:1,profileId:person.id,profileName:person.name,products:[],meals:[],revision:'r'};
      }
      return null;
    };
    const location={reload(){this.reloaded=true},assign(url){this.url=url}};
    const ctx=vm.createContext({document:{getElementById:get,querySelectorAll:()=>[],addEventListener(){}},
      window:{[phone?'portionPhoneRPC':'portionDesktopRPC']:bridge,scrollTo(){}},location,
      REFERENCES:[],setInterval(){},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
    for(const name of ['nutrition','goals','fitness','app'])vm.runInContext(fs.readFileSync(path.join(dir,name+'.js'),'utf8'),ctx);
    await new Promise(resolve=>setImmediate(resolve));
    return {get,ctx,location,requests};
  }
  const first=await launch(false);
  assert.match(first.get('profileButton').textContent,/Sister/);
  first.ctx.modal=()=>{};
  await first.ctx.openProfiles();
  first.get('chooseProfile').onchange({target:{value:'second'}});
  assert.equal(first.location.reloaded,true);
  const second=await launch(false);
  assert.equal(second.requests[0].profileId,'second');
  assert.match(second.get('profileButton').textContent,/Boyfriend/);
  const mobile=await launch(true);
  assert.equal(mobile.requests[0].profileId,undefined);
  assert.match(mobile.get('phoneProfile').textContent,/Sister/);
  mobile.get('phoneProfile').onclick();
  assert.equal(mobile.location.url,'/pair');
});
