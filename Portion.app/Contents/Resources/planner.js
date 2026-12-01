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
  {kind:'cooked',roles:['main','starch','vegetable']},
  {kind:'cooked',roles:['main','starch']},
  {kind:'cooked',roles:['main','vegetable']},
  {kind:'cooked',roles:['starch','vegetable']},
  {kind:'cooked',roles:['oats','dairy'],prepare:([grain,liquid])=>`Simmer ${grain} in ${liquid} until soft.`},
  {kind:'simple',roles:['dairy','fruit'],prepare:([liquid,fruit])=>`Blend ${liquid} and ${fruit} until smooth.`},
  {kind:'simple',roles:['powder','dairy'],prepare:([powder,liquid])=>`Shake ${powder} with ${liquid} until mixed.`},
  {kind:'simple',roles:['powder','dairy','fruit'],prepare:names=>`Blend ${names.join(', ')} until smooth.`},
  {kind:'simple',roles:['oats','fruit'],prepare:([grain,fruit])=>`Prepare ${grain} as directed on the package, then top with ${fruit}.`},
  {kind:'simple',roles:['yogurt','fruit'],prepare:([base,fruit])=>`Spoon ${base} into a bowl and top with ${fruit}.`},
  {kind:'simple',roles:['yogurt','oats'],prepare:([base,grain])=>`Prepare ${grain} as directed on the package, then stir into ${base}.`},
  {kind:'simple',roles:['bread','nuts'],prepare:([bread,topping])=>`Serve ${bread} with ${topping}.`},
];

function describeMeal(template,items) {
  const names=items.map(item=>item.product.name);
  return {kind:template.kind,name:names.join(' & '),
    method:template.prepare ? template.prepare(names) : 'Prepare each ingredient as directed on its package and serve together.'};
}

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
      const offer={recipe:{name:product.name,method:''},
        kcal:grams*product.kcal/100,protein:grams*product.protein/100,items:[{product,grams}]};
      if(!best.product || compareOffers(offer,best.product,budget)<0) best.product=offer;
    }
    if(range) (buckets[role] ||= []).push({product,range});
  }

  function searchRecipe(recipe,groups,kind) {
    const items=[];
    function search(index,kcal,protein) {
      // Additional ingredients cannot improve an existing offer if this
      // partial meal already exceeds both its energy and the day's budget.
      const current=best[kind];
      if(current && kcal>budget && kcal>current.kcal) return;
      for(const {product,range:[min,max,step]} of groups[index]) {
        if(index===groups.length-1) {
          const grams=fittingGrams(product,min,max,step,kcal,protein);
          if(grams===null) continue;
          const offer={kcal:kcal+grams*product.kcal/100,protein:protein+grams*product.protein/100};
          if(!best[kind] || compareOffers(offer,best[kind],budget)<0)
            best[kind]={...offer,recipe,items:[...items,{product,grams}]};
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
  const single=best.product;
  const anchor=single?.items[0];
  const anchorRole=anchor && productRole(anchor.product);
  for(const recipe of recipes) {
    const groups=recipe.roles.map(role=>buckets[role]);
    if(groups.some(group=>!group)) continue;
    searchRecipe(recipe,groups,recipe.kind);
    // Try reducing the standalone portion and spending the remaining calories
    // on a compatible side. Use whole grams for both ingredients.
    if(!anchor || single.kcal>=budget || groups.length!==2 || !recipe.roles.includes(anchorRole)) continue;
    const pairGroups=groups.map((group,i)=>{
      if(recipe.roles[i]!==anchorRole)
        return group.map(({product,range:[min,max]})=>({product,range:[min,max,1]}));
      const [min]=portionRange(anchorRole,anchor.product);
      return [{product:anchor.product,range:[min,anchor.grams-1,1]}];
    });
    searchRecipe(recipe,pairGroups,'paired');
  }
  if(best.paired && best.paired.kcal<=budget+1e-8 && best.paired.kcal>single.kcal+1e-8) {
    delete best.product;
    const kind=best.paired.recipe.kind;
    const other=best[kind];
    const sameFoods=other?.items.length===2 &&
      other.items.every((item,i)=>item.product.id===best.paired.items[i].product.id);
    if(sameFoods) {
      if(compareOffers(best.paired,other,budget)<0) best[kind]=best.paired;
      delete best.paired;
    }
  } else delete best.paired;
  for(const offer of Object.values(best)) {
    if(offer.recipe.roles) offer.recipe=describeMeal(offer.recipe,offer.items);
  }
  return best;
}
