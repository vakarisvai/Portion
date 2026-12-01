// Adult food-label reference values in Regulation (EU) 1169/2011, Annex XIII.
const NRV = {
  'Vitamin A (RE)':['µg RE',800], 'Vitamin D':['µg',5], 'Vitamin E':['mg α-TE',12],
  'Vitamin B1 (thiamin)':['mg',1.1], 'Vitamin B2 (riboflavin)':['mg',1.4],
  'Niacin equivalents':['mg NE',16], 'Vitamin B6 (pyridoxine)':['mg',1.4],
  'Vitamin B9 (folate)':['µg',200], 'Vitamin B12 (cobalamin)':['µg',2.5],
  'Vitamin C (askorbic acid)':['mg',80], 'Calcium (Ca)':['mg',800],
  'Iron (Fe)':['mg',14], 'Magnesium (Mg)':['mg',375], 'Potassium (K)':['mg',2000],
  'Phosphorus (P)':['mg',700], 'Zinc (Zn)':['mg',10], 'Selenium (Se)':['µg',55],
  'Copper (Cu)':['mg',1], 'Iodine (I)':['µg',150]
};
const macroKeys = ['kcal','protein','carbs','fat'];
// A logged ingredient retains its portion, price and other facts from that meal.
function correctedProduct(logged, current) {
  if (!current) return logged;
  const result = {...logged};
  for (const key of macroKeys) result[key] = current[key];
  result.fiber = current.fiber ?? null;
  result.estimate = current.estimate ?? null;
  return result;
}
function journalMeals(journal) {
  const library = new Map(journal.products.map(p => [p.id, p]));
  return journal.meals.map(meal => ({
    ...meal,
    items: meal.items.map(item => ({
      ...item, product: correctedProduct(item.product, library.get(item.product.id))
    }))
  }));
}
function totals(items) {
  const result = {kcal:0, protein:0, carbs:0, fat:0, price:0, fiber:0, missingFiber:0};
  let hasKnownFiber=false;
  for (const {product,grams} of items) {
    for (const key of macroKeys) result[key] += product[key] * grams / 100;
    if(Number.isFinite(product.fiber)) {
      result.fiber += product.fiber * grams / 100;
      if(grams>0)hasKnownFiber=true;
    }
    else if(grams>0) result.missingFiber++;
    result.price += product.price * grams / product.pack;
  }
  if(result.missingFiber && !hasKnownFiber) result.fiber=null;
  return result;
}
function fiberText(t) {
  if(t.fiber===null)return 'Unknown';
  return fmt(t.fiber)+' g'+(t.missingFiber?' (partial)':'');
}
function macroEnergy(protein,carbs,fat,fiber) {
  return 4*(protein+carbs)+9*fat+2*(fiber??0);
}
function dateKey(d = new Date()) {
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function report(meals,period,now=new Date()) {
  const start = new Date(now);
  start.setDate(start.getDate()-period+1);
  const selected = meals.filter(m=>m.date>=dateKey(start)&&m.date<=dateKey(now));
  const days = new Set(selected.map(m=>m.date)).size;
  const items = selected.flatMap(m=>m.items);
  const nutrients = Object.entries(NRV).map(([name,[unit,reference]])=>{
    const measured = items.filter(i=>Number.isFinite(i.product.micro?.[name]));
    const known = measured.reduce((sum,i)=>sum+i.grams*i.product.micro[name]/100,0);
    const avg = days && measured.length ? known/days : null;
    return {name,unit,reference,avg,pct:avg===null?null:100*avg/reference,known:measured.length};
  });
  return {selected,days,items:items.length,totals:totals(items),nutrients};
}
