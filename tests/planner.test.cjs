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
