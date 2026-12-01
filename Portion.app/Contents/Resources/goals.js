let proteinSuggestionsOpen=false;
function openProteinPlanner(){ proteinSuggestionsOpen=true; navigate('goals'); }
function goalsView() {
  const renderedState=state, today=dateKey(), goals=state.goals;
  const balance=goals ? dayBalance(journalMeals(state),goals,today) : null;
  const amount=(n,unit)=>fmt(Math.abs(Math.round(n*10)/10))+' '+unit;
  function difference(n,unit) {
    if(Math.abs(n)<0.05)return 'on target';
    return amount(n,unit)+(n>0?' short':' over');
  }
  main.innerHTML=header('Fill protein')+`
    <section class="panel"><h2>Daily goals</h2><form id="goalForm"><div class="fields">
    <label>Energy (kcal)<input type="number" step="any" min="1" max="100000" required id="goalKcal" value="${goals?.kcal??''}"></label>
    <label>Protein (g)<input type="number" step="any" min="0" max="10000" required id="goalProtein" value="${goals?.protein??''}"></label>
    </div><button>Save goals</button></form></section>
    ${balance?`<section class="summary"><h2>Today’s balance</h2><p class="note">${balance.count} saved meals · ${fmt(balance.eaten.kcal)} kcal and ${fmt(balance.eaten.protein)} g protein logged · Fiber ${fiberText(balance.eaten)}</p>
    <div class="row"><div><strong>${amount(balance.kcal,'kcal')}</strong> ${balance.kcal>=0?'remaining':'over goal'}<br><strong>${amount(balance.protein,'g protein')}</strong> ${balance.protein>=0?'remaining':'over goal'}</div>
    <button class="primary" id="fill">Fill protein</button></div></section><div id="options" aria-live="polite"></div>`:'<p>Save your daily goals to get meal suggestions from your product library.</p>'}`;
  $('goalForm').onsubmit=async e=>{
    e.preventDefault();
    try {
      await commit({...state,goals:{kcal:$('goalKcal').valueAsNumber,protein:$('goalProtein').valueAsNumber}});
      goalsView();notify('Daily goals saved.');
    } catch(err){notify(err.message)}
  };
  if(!balance)return;
  function showOffers(){
    const options=$('options');
    if(balance.protein<=1e-10 && balance.kcal<=1e-8){options.textContent='You’ve reached both daily goals.';return}
    const found=suggestMeals(state.products,balance);
    const titles={product:found.product?.kcal>balance.kcal?'Lowest-calorie product':'Library product',cooked:'Cooked meal',simple:'Quick meal'};
    const kinds=Object.keys(found).sort((a,b)=>compareOffers(found[a],found[b],balance.kcal));
    if(!kinds.length){options.textContent='No eligible portion reaches the target. Check the protein values and suggestion settings in your product library.';return}
    options.innerHTML=kinds.map(kind=>{
      const option=found[kind], title=titles[option.recipe.kind || kind];
      const t=totals(option.items);
      return `<section class="panel"><small>${title}</small><h2>${esc(option.recipe.name)}</h2>
      <ul>${option.items.map(i=>`<li>${fmt(i.grams)} g ${esc(i.product.name)}${i.product.estimate?' · estimated macros':''}</li>`).join('')}</ul>
      ${option.recipe.method?`<p>${esc(option.recipe.method)}</p>`:''}<p class="note"><strong>${fmt(t.kcal)} kcal · ${fmt(t.protein)} g protein · Fiber ${fiberText(t)} · ${money(t.price)}</strong><br>
      After this meal · Energy ${difference(balance.kcal-t.kcal,'kcal')} · Protein ${difference(balance.protein-t.protein,'g')}</p>
      <button data-log="${kind}">${kind==='product'?'Log this portion':'Log this meal'}</button></section>`;
    }).join('');
    options.querySelectorAll('[data-log]').forEach(button=>button.onclick=async()=>{
      if(saving||!button.isConnected)return;
      if(today!==dateKey()){goalsView();return}
      const {items,recipe}=found[button.dataset.log];
      const meal={id:uid(),date:today,name:recipe.name,items:items.map(({product,grams})=>({product,grams}))};
      try{await commit({...state,meals:[meal,...state.meals]});goalsView();notify('Meal logged. Today’s balance is updated.')}
      catch(err){notify(err.message)}
    });
  }
  const fill=$('fill');
  fill.onclick=async()=>{
    if(saving || fill.disabled)return;
    const base=state;
    fill.disabled=true;
    try {
      const latest=await rpc('load');
      if(!fill.isConnected || saving)return;
      if(state===base && latest && latest.revision!==base.revision) applyJournal(latest);
      proteinSuggestionsOpen=true;
      if(state!==renderedState || today!==dateKey()) goalsView();
      else showOffers();
      $('options')?.scrollIntoView({block:'start'});
    } catch(err){notify(err.message)}
    finally{fill.disabled=false}
  };
  if(proteinSuggestionsOpen) showOffers();
}
