const foodRoles = {
  main: 'Meat, fish, eggs, tofu or legumes',
  starch: 'Pasta, rice, potatoes or grains',
  vegetable: 'Vegetable',
  oats: 'Oats or quick cereal',
  dairy: 'Milk or milk alternative',
  yogurt: 'Curd, cottage cheese, skyr or yogurt',
  fruit: 'Fruit or berries',
  powder: 'Protein powder',
  nuts: 'Nuts or nut butter',
  bread: 'Bread or crackers',
  other: 'Exclude from suggestions'
};

function productRole(product) {
  if (Object.hasOwn(foodRoles,product.role)) return product.role;
  const name = (product.name+' '+(product.refName||'')).toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
  const patterns = [
    ['main',/\bbean curd\b/],
    ['other',/\b(?:lemon|lime|passion ?fruit|fruit) curd\b/],
    ['powder',/protein powder|whey|casein|baltymu miltel|proteino miltel/],
    ['yogurt',/yog[h]?urt|jogurt|skyr|varsk|cottage cheese|quark|\bcurds?\b/],
    ['dairy',/\bmilk\b|pien(as|o|u)|kef[yi]r|oat drink|soya drink/],
    ['oats',/\boats?\b|oatmeal|aviz|muesli|musli/],
    ['bread',/bread|duon|cracker|trapuc/],
    ['nuts',/peanut|riesut|almond|migdol|walnut|pistach/],
    ['main',/pork|kiaul|vistien|chicken|turkey|kalakut|jautien|beef|ground meat|salmon|lasis|tuna|tun[ao]s|tofu|lentil|lesi|chickpea|avinz|pupel|\bbeans?\b|\beggs?\b|kiausin|fish|zuv/],
    ['starch',/pasta|makaron|rice|ryz|potato|bulv|griki|buckwheat|quinoa|couscous/],
    ['vegetable',/broc|brok|spinach|spinat|carrot|mork|tomat|pomidor|pepper|paprik|cabbage|kopust|vegetab|darzov|peas|zirn|zucchini|cukin/],
    ['fruit',/banana|banan|berr|uog|melyn|aviet|brask|apple|obuol|orange|apelsin|peach|persik|mango|pear|kriaus/]
  ];
  return patterns.find(([,pattern])=>pattern.test(name))?.[0] || 'other';
}

const recipes = [
  {kind:'cooked',name:'Protein & grain plate',roles:['main','starch','vegetable'],method:'Cook or reheat each ingredient as appropriate and serve together.'},
  {kind:'cooked',name:'Protein & starch plate',roles:['main','starch'],method:'Cook or reheat the protein and starch as directed on their packages.'},
  {kind:'cooked',name:'Vegetable skillet',roles:['main','vegetable'],method:'Cook the protein thoroughly and serve with the vegetables.'},
  {kind:'cooked',name:'Grain & vegetable bowl',roles:['starch','vegetable'],method:'Cook the starch, warm the vegetables and combine.'},
  {kind:'cooked',name:'Stovetop porridge',roles:['oats','dairy'],method:'Simmer the oats in the milk until soft, adding water as needed.'},
  {kind:'simple',name:'Fruit shake',roles:['dairy','fruit'],method:'Blend the milk and fruit until smooth.'},
  {kind:'simple',name:'Protein shake',roles:['powder','dairy'],method:'Shake the powder with the milk until mixed.'},
  {kind:'simple',name:'Protein & fruit shake',roles:['powder','dairy','fruit'],method:'Blend all ingredients until smooth.'},
  {kind:'simple',name:'Fruit oatmeal',roles:['oats','fruit'],method:'Prepare the oats with water according to the package and top with fruit.'},
  {kind:'simple',name:'Fresh dairy & fruit bowl',roles:['yogurt','fruit'],method:'Spoon the yogurt or fresh cheese into a bowl and add the fruit.'},
  {kind:'simple',name:'Oat & yogurt bowl',roles:['yogurt','oats'],method:'Prepare the oats according to the package and stir into the yogurt.'},
  {kind:'simple',name:'Nut butter or nuts with bread',roles:['bread','nuts'],method:'Serve the bread with the nut butter or nuts.'},
];

function portionRange(role,product) {
  const ranges = {main:[40,250,5],vegetable:[40,250,10],oats:[15,100,5],dairy:[80,400,10],
    yogurt:[60,350,10],fruit:[30,200,5],powder:[5,50,1],nuts:[5,40,5],bread:[20,140,5]};
  if (role==='starch') return product.kcal>230 ? [15,120,5] : [40,300,10];
  return ranges[role];
}

function dayBalance(meals,goals,date) {
  const logged=meals.filter(m=>m.date===date);
  const eaten=totals(logged.flatMap(m=>m.items));
  return {count:logged.length,eaten,kcal:goals.kcal-eaten.kcal,protein:goals.protein-eaten.protein};
}

// A portion dominated by another choice of the same role can never lower a
// recipe's energy. The remaining options increase in both protein and kcal.
function efficientPortions(choices) {
  choices.sort((a,b)=>b.protein-a.protein || a.kcal-b.kcal);
  const frontier=[];
  let lowest=Infinity;
  for(const choice of choices) {
    if(choice.kcal>=lowest) continue;
    frontier.push(choice);
    lowest=choice.kcal;
  }
  return frontier.reverse();
}

function suggestMeals(products,balance) {
  const target=balance.protein;
  const best={}, buckets={};
  if(target<=0) return best;
  for(const product of products) {
    if(product.role==='other' || !Number.isFinite(product.protein) || product.protein<0 ||
       !Number.isFinite(product.kcal) || product.kcal<0) continue;
    const role=productRole(product);
    if(product.protein>0) {
      const grams=Math.max(1,Math.ceil(target*100/product.protein-1e-10));
      const kcal=grams*product.kcal/100;
      if(grams<=100000 && (!best.product || kcal<best.product.kcal)) {
        const method=role==='powder'?'Mix with water.':'';
        best.product={recipe:{name:product.name,method},kcal,items:[{product,grams}]};
      }
    }
    if(role==='other') continue;
    const [min,max,step]=portionRange(role,product);
    const choices=buckets[role] ||= [];
    for(let grams=min;grams<=max;grams+=step) {
      choices.push({product,grams,kcal:product.kcal*grams/100,protein:product.protein*grams/100});
    }
  }
  for(const role of Object.keys(buckets)) buckets[role]=efficientPortions(buckets[role]);
  for(const recipe of recipes) {
    if(recipe.roles.some(role=>!buckets[role])) continue;
    const groups=recipe.roles.map(role=>buckets[role]);
    const items=[];
    function search(index,kcal,protein) {
      if(best[recipe.kind] && kcal>=best[recipe.kind].kcal) return;
      const group=groups[index];
      if(index===groups.length-1) {
        // Find the least-energy final ingredient that closes the protein gap.
        let low=0, high=group.length;
        while(low<high) {
          const mid=Math.floor((low+high)/2);
          if(protein+group[mid].protein+1e-10>=target) high=mid; else low=mid+1;
        }
        const last=group[low];
        if(last && (!best[recipe.kind] || kcal+last.kcal<best[recipe.kind].kcal))
          best[recipe.kind]={recipe,kcal:kcal+last.kcal,items:[...items,last]};
        return;
      }
      for(const choice of group) {
        items.push(choice);
        search(index+1,kcal+choice.kcal,protein+choice.protein);
        items.pop();
      }
    }
    search(0,0,0);
  }
  return best;
}
