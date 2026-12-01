function goalsView() {
  const today=dateKey(), goals=state.goals;
  const balance=goals ? dayBalance(journalMeals(state),goals,today) : null;
  const amount=(n,unit)=>fmt(Math.abs(Math.round(n*10)/10))+' '+unit;
  function difference(n,unit) {
    if(Math.abs(n)<0.05)return 'on target';
    return amount(n,unit)+(n>0?' short':' over');
  }
  main.innerHTML=header('Fill calories')+`
    <section class="panel"><h2>Daily goals</h2><form id="goalForm"><div class="fields">
    <label>Energy (kcal)<input type="number" step="any" min="1" max="100000" required id="goalKcal" value="${goals?.kcal??''}"></label>
    <label>Protein (g)<input type="number" step="any" min="0" max="10000" required id="goalProtein" value="${goals?.protein??''}"></label>
    </div><button>Save goals</button></form></section>
    ${balance?`<section class="summary"><h2>Today’s balance</h2><p class="note">${balance.count} saved meals · ${fmt(balance.eaten.kcal)} kcal and ${fmt(balance.eaten.protein)} g protein logged · Fiber ${fiberText(balance.eaten)}</p>
    <div class="row"><div><strong>${amount(balance.kcal,'kcal')}</strong> ${balance.kcal>=0?'remaining':'over goal'}<br><strong>${amount(balance.protein,'g protein')}</strong> ${balance.protein>=0?'remaining':'over goal'}</div>
    <button class="primary" id="fill">Fill calories</button></div></section><div id="options" aria-live="polite"></div>`:'<p>Save your daily goals to get meal suggestions from your product library.</p>'}`;
  $('goalForm').onsubmit=async e=>{
    e.preventDefault();
    try {
      await commit({...state,goals:{kcal:$('goalKcal').valueAsNumber,protein:$('goalProtein').valueAsNumber}});
      goalsView();notify('Daily goals saved.');
    } catch(err){notify(err.message)}
  };
  if(!balance)return;
  $('fill').onclick=()=>{
    if(today!==dateKey()){goalsView();return}
    const options=$('options');
    if(balance.kcal<=0 && balance.protein<=0){options.textContent='Both daily goals are met.';return}
    const found=suggestMeals(state.products,balance);
    options.innerHTML=['cooked','simple'].map(kind=>{
      const option=found[kind], title=kind==='cooked'?'Cooked meal':'Quick meal';
      if(!option)return `<section class="panel"><h2>${title}</h2><p class="note">${kind==='cooked'?'Add a protein with a starch or vegetable, or oats with milk.':'Add oats, yogurt, protein powder, or fruit with milk.'} For unfamiliar product names, set “Use in meal suggestions” in the library.</p></section>`;
      const t=totals(option.items);
      return `<section class="panel"><small>${title}</small><h2>${esc(option.recipe.name)}</h2>
      <ul>${option.items.map(i=>`<li>${fmt(i.grams)} g ${esc(i.product.name)}${i.product.estimate?' · estimated macros':''}</li>`).join('')}</ul>
      <p>${esc(option.recipe.method)}</p><p class="note"><strong>${fmt(t.kcal)} kcal · ${fmt(t.protein)} g protein · Fiber ${fiberText(t)} · ${money(t.price)}</strong><br>
      After this meal · Energy ${difference(balance.kcal-t.kcal,'kcal')} · Protein ${difference(balance.protein-t.protein,'g')}</p>
      <button data-log="${kind}">Log this meal</button></section>`;
    }).join('');
    options.querySelectorAll('[data-log]').forEach(button=>button.onclick=async()=>{
      if(saving||!button.isConnected)return;
      if(today!==dateKey()){goalsView();return}
      const {items,recipe}=found[button.dataset.log];
      const meal={id:uid(),date:today,name:recipe.name,items:items.map(({product,grams})=>({product,grams}))};
      try{await commit({...state,meals:[meal,...state.meals]});goalsView();notify('Meal logged. Today’s balance is updated.')}
      catch(err){notify(err.message)}
    });
  };
}
