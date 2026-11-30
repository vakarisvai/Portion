const foodRoles = {
  main: 'Meat, fish, eggs, tofu or legumes',
  starch: 'Pasta, rice, potatoes or grains',
  vegetable: 'Vegetable',
  oats: 'Oats or quick cereal',
  dairy: 'Milk or milk alternative',
  yogurt: 'Yogurt, skyr or cottage cheese',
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
    ['powder',/protein powder|whey|casein|baltymu miltel|proteino miltel/],
    ['yogurt',/yog[h]?urt|jogurt|skyr|varsk|cottage cheese|quark/],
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
  {kind:'simple',name:'Quick oatmeal',roles:['oats'],method:'Add water and microwave or simmer according to the package.'},
  {kind:'simple',name:'Fruit oatmeal',roles:['oats','fruit'],method:'Prepare the oats with water according to the package and top with fruit.'},
  {kind:'simple',name:'Yogurt bowl',roles:['yogurt','fruit'],method:'Spoon the yogurt or fresh cheese into a bowl and add the fruit.'},
  {kind:'simple',name:'Oat & yogurt bowl',roles:['yogurt','oats'],method:'Prepare the oats according to the package and stir into the yogurt.'},
  {kind:'simple',name:'Nut butter or nuts with bread',roles:['bread','nuts'],method:'Serve the bread with the nut butter or nuts.'},
  {kind:'simple',name:'Protein shake with water',roles:['powder'],method:'Shake the powder with water until mixed.'},
  {kind:'simple',name:'Fresh dairy bowl',roles:['yogurt'],method:'Weigh the yogurt or fresh cheese into a bowl.'}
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

function suggestMeals(products,balance) {
  const kcal=Math.max(0,balance.kcal), protein=Math.max(0,balance.protein);
  if (!kcal && !protein) return {};
  const buckets={};
  for (const product of products) {
    const role=productRole(product);
    if (role==='other'||product.kcal<=0) continue;
    const [min,max,step]=portionRange(role,product);
    const choices=buckets[role] ||= [];
    for(let grams=min;grams<=max;grams+=step) {
      choices.push({product,grams,kcal:product.kcal*grams/100,protein:product.protein*grams/100});
    }
  }
  function distance(energy,p,fraction) {
    const de=(energy-kcal*fraction)/Math.max(100,kcal);
    const dp=protein ? (p-protein*fraction)/Math.max(8,protein) : 0;
    return de*de+dp*dp;
  }
  const best={};
  for (const recipe of recipes) {
    if (recipe.roles.some(role=>!buckets[role])) continue;
    let partials=[{kcal:0,protein:0,items:[]}];
    recipe.roles.forEach((role,index)=>{
      const last=index===recipe.roles.length-1;
      const frontier=new Map();
      for(const left of partials) for(const option of buckets[role]) {
        const energy=left.kcal+option.kcal, p=left.protein+option.protein;
        const score=distance(energy,p,(index+1)/recipe.roles.length);
        if(last) {
          // Prefer the fuller meal only when both goals are comparably close.
          const rank=score+0.0003*(3-recipe.roles.length);
          if(!best[recipe.kind]||rank<best[recipe.kind].rank)
            best[recipe.kind]={recipe,rank,items:[...left.items,option]};
        } else {
          // Keep a range of energy/protein combinations for the next ingredient.
          const key=Math.round(energy/5)+','+Math.round(p*2);
          if(!frontier.has(key)||score<frontier.get(key).score)
            frontier.set(key,{kcal:energy,protein:p,score,items:[...left.items,option]});
        }
      }
      partials=Array.from(frontier.values()).sort((a,b)=>a.score-b.score).slice(0,200);
    });
  }
  return best;
}
