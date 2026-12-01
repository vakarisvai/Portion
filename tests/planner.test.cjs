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
  for (const kcal of [187.6, 0, -70, 800]) {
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
  assert.deepEqual(Object.keys(planner.suggestMeals(library,{protein:0,kcal:500})),[]);
  assert.deepEqual(Object.keys(planner.suggestMeals([food('Oil',900,0)],{protein:10,kcal:-50})),[]);
});
