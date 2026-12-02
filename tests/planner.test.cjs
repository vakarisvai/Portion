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
