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

// Each offer already covers the missing protein. Prefer a portion within the
// remaining calorie budget, then the smallest calorie gap and protein excess.
function compareOffers(a,b,budget) {
  const aOver=a.kcal>budget+1e-8, bOver=b.kcal>budget+1e-8;
  if(aOver!==bOver) return aOver?1:-1;
  const energy=aOver?a.kcal-b.kcal:b.kcal-a.kcal;
  return Math.abs(energy)>1e-8 ? energy : a.protein-b.protein;
}

function suggestMeals(products,balance) {
  const target=Math.max(0,balance.protein), budget=balance.kcal;
  const best={}, buckets={};
  if(target<=1e-10 && budget<=1e-8) return best;

  // With the other ingredients fixed, the best weight either fills the
  // calorie budget from below or is the first step that supplies enough protein.
  function fittingGrams(product,min,max,step,kcal,protein) {
    const missing=Math.max(0,target-protein);
    if(missing>1e-10 && product.protein===0) return null;
    const needed=product.protein>0 ? missing*100/product.protein : 0;
    const first=Math.max(0,Math.ceil((needed-min)/step-1e-10));
    const last=Math.floor((max-min)/step);
    if(first>last) return null;
    const byEnergy=product.kcal>0 ? Math.floor(((budget-kcal)*100/product.kcal-min)/step+1e-10) : first;
    return min+step*Math.max(first,Math.min(last,byEnergy));
  }

  for(const product of products) {
    if(product.role==='other' || !Number.isFinite(product.protein) || product.protein<0 ||
       !Number.isFinite(product.kcal) || product.kcal<0 || (!product.kcal && !product.protein)) continue;
    const role=productRole(product);
    const range=portionRange(role,product);
    // Keep a standalone protein top-up available above the usual serving
    // range. Additional calories can come from the side dishes in a meal.
    const needed=product.protein>0?Math.ceil(target*100/product.protein-1e-10):0;
    const max=Math.min(100000,Math.max(needed,range?range[1]:product.pack || 100));
    const grams=fittingGrams(product,1,max,1,0,0);
    if(grams!==null) {
      const offer={recipe:{name:product.name,method:role==='powder'?'Mix with water.':''},
        kcal:grams*product.kcal/100,protein:grams*product.protein/100,items:[{product,grams}]};
      if(!best.product || compareOffers(offer,best.product,budget)<0) best.product=offer;
    }
    if(range) (buckets[role] ||= []).push({product,range});
  }

  for(const recipe of recipes) {
    const groups=recipe.roles.map(role=>buckets[role]);
    if(groups.some(group=>!group)) continue;
    const items=[];
    function search(index,kcal,protein) {
      // Additional ingredients cannot improve an existing offer if this
      // partial meal already exceeds both its energy and the day's budget.
      const current=best[recipe.kind];
      if(current && kcal>budget && kcal>current.kcal) return;
      for(const {product,range:[min,max,step]} of groups[index]) {
        if(index===groups.length-1) {
          const grams=fittingGrams(product,min,max,step,kcal,protein);
          if(grams===null) continue;
          const offer={kcal:kcal+grams*product.kcal/100,protein:protein+grams*product.protein/100};
          if(!best[recipe.kind] || compareOffers(offer,best[recipe.kind],budget)<0)
            best[recipe.kind]={...offer,recipe,items:[...items,{product,grams}]};
        } else {
          for(let grams=min;grams<=max;grams+=step) {
            items.push({product,grams});
            search(index+1,kcal+grams*product.kcal/100,protein+grams*product.protein/100);
            items.pop();
          }
        }
      }
    }
    search(0,0,0);
  }
  return best;
}
