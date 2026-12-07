'use strict';

function newestSessions(sessions) {
  return [...sessions].sort((a,b) => b.date.localeCompare(a.date) || b.startedAt - a.startedAt);
}

function blankExercise() {
  return {id:uid(), name:'', sets:[{kg:'', reps:''}]};
}

function liftName(name) {
  return name.trim().replace(/\s+/g,' ').toLowerCase();
}

function exerciseDefaults(sessions) {
  const defaults = new Map();
  for (const session of newestSessions(sessions)) {
    for (const exercise of [...session.exercises].reverse()) {
      // Before per-exercise choices existed, only template sessions supplied defaults.
      const selected = exercise.useAsDefault ?? Boolean(session.templateId);
      const key = liftName(exercise.name);
      if (selected && !defaults.has(key)) defaults.set(key,exercise);
    }
  }
  return defaults;
}

function workoutFrom(template, sessions) {
  const draft = {id:uid(), date:dateKey(), startedAt:Date.now(), name:template?.name || 'Custom workout',
    templateId:template?.id || null, templateVersion:template?.version || null, exercises:[blankExercise()]};
  if (!template) return draft;
  const defaults = exerciseDefaults(sessions);
  draft.exercises = template.exercises.map(exercise => {
    const previous = defaults.get(liftName(exercise.name));
    const sets = exercise.sets.map((target,i) => ({
      kg:previous?.sets[i]?.kg ?? '', reps:previous?.sets[i]?.reps ?? target.reps
    }));
    return {...exercise,sets};
  });
  return draft;
}

function exerciseProgress(workouts, name) {
  const days = new Map();
  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      if (liftName(exercise.name) !== liftName(name)) continue;
      for (const set of exercise.sets) days.set(workout.date, Math.max(days.get(workout.date) ?? 0, set.kg));
    }
  }
  return [...days].sort(([a],[b]) => a.localeCompare(b)).map(([date,kg]) => ({date,kg}));
}

// Space measurements by elapsed days.
function weightChart(points, title) {
  if (!points.length) return '';
  const day = date => Date.parse(date+'T00:00:00Z');
  const first = points[0], last = points[points.length-1];
  const values = points.map(p=>p.kg);
  const low = values.reduce((a,b)=>Math.min(a,b)), high = values.reduce((a,b)=>Math.max(a,b));
  const coords = points.map(p=>({
    x:first.date===last.date ? 180 : 44 + 296*(day(p.date)-day(first.date))/(day(last.date)-day(first.date)),
    y:high===low ? 55 : 90 - 70*(p.kg-low)/(high-low)
  }));
  const label = date => new Date(date+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'2-digit'});
  return `<figure class="weight-chart"><figcaption>${esc(title)}</figcaption>
    <svg viewBox="0 0 360 120" role="img" aria-label="${esc(title)}. ${esc(first.date)} to ${esc(last.date)}, ${fmt(low)} to ${fmt(high)} kilograms">
    <path d="M44 12V98H340" fill="none" stroke="#bcc7ba"/>
    <text x="38" y="${high===low?59:24}" text-anchor="end">${fmt(high)}</text>
    ${high===low?'':`<text x="38" y="94" text-anchor="end">${fmt(low)}</text>`}
    <polyline points="${coords.map(p=>p.x+','+p.y).join(' ')}" fill="none" stroke="#204d40" stroke-width="2.5"/>
    ${coords.map((p,i)=>`<circle cx="${p.x}" cy="${p.y}" r="3" fill="#204d40"><title>${esc(points[i].date)} · ${fmt(points[i].kg)} kg</title></circle>`).join('')}
    <text x="${first.date===last.date?180:44}" y="115" text-anchor="${first.date===last.date?'middle':'start'}">${label(first.date)}</text>
    ${first.date===last.date?'':`<text x="340" y="115" text-anchor="end">${label(last.date)}</text>`}</svg></figure>`;
}

async function saveFitnessEntry(key, entry, original) {
  const entries = state[key] || [];
  const existing = entries.find(item=>item.id===entry.id);
  if (sameEntry(existing,entry)) return;
  if (!sameEntry(existing,original)) throw Error('This entry changed. Reopen it to review the latest values.');
  await commit({...state,[key]:existing ? entries.map(item=>item.id===entry.id?entry:item) : [...entries,entry]});
}

function weightView() {
  const entries = [...(state.weights || [])].sort((a,b)=>a.date.localeCompare(b.date));
  main.innerHTML = header('Weight','<button class="primary" id="logWeight">Log weight</button>')+
    (entries.length ? `<section class="panel">${weightChart(entries,'Body weight (kg)')}</section>
      <section class="panel"><h2>Measurements</h2>${entries.reverse().map(entry=>`<div class="row entry">
      <time>${esc(entry.date)}</time><strong>${fmt(entry.kg)} kg</strong><button data-measure="${esc(entry.id)}">Edit</button></div>`).join('')}</section>` :
      '<section class="panel"><p>Log your first measurement to see your weight over time.</p></section>');
  $('logWeight').onclick=()=>weightForm();
  main.querySelectorAll('[data-measure]').forEach(button=>button.onclick=()=>weightForm(entries.find(e=>e.id===button.dataset.measure)));
}

function parseKilograms(value) {
  const text=String(value).trim().replace(',','.');
  return /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(text) ? Number(text) : NaN;
}

function weightForm(entry) {
  modal(entry?'Edit weight':'Log weight',`<form id="weightForm"><div class="fields">
    <label>Date<input type="date" id="weighDate" required value="${esc(entry?.date || dateKey())}" ${entry?'readonly':''}></label>
    <label>Weight (kg)<input type="text" inputmode="decimal" id="weighKg" required></label></div>
    <button class="primary">Save weight</button><p class="note" role="status" id="weighStatus"></p></form>`);
  let original;
  function showDay() {
    original=(state.weights || []).find(item=>item.date===$('weighDate').value);
    $('weighKg').value=original?.kg ?? '';
    $('weighStatus').textContent=original?'Saving updates the measurement for this date.':'';
  }
  showDay();
  $('weighDate').onchange=showDay;
  $('weightForm').onsubmit=async event=>{
    event.preventDefault();
    const date=$('weighDate').value, kg=parseKilograms($('weighKg').value);
    if (!(kg>0 && Number.isFinite(kg))) { $('weighStatus').textContent='Enter a positive weight in kilograms, such as 86,3 or 86.3.'; return; }
    try {
      await saveFitnessEntry('weights',{id:date,date,kg},original);
      dialog.close(); weightView(); notify('Weight saved.');
    } catch(error) { $('weighStatus').textContent=error.message; }
  };
}

let trainingTab='workouts', selectedLift='', workoutDraft=null;
function workoutDraftKey() {
  const profile=state?.profileId || 'default';
  return profile==='default' ? 'portion.workout.draft.v1' : 'portion.workout.draft.v1.'+profile;
}
function rememberWorkout(draft) {
  workoutDraft=draft;
  try {
    if (draft) localStorage.setItem(workoutDraftKey(),JSON.stringify(draft));
    else localStorage.removeItem(workoutDraftKey());
  } catch {}
}
function currentDraft() {
  if (!workoutDraft) {
    try { workoutDraft=JSON.parse(localStorage.getItem(workoutDraftKey())); } catch {}
  }
  return workoutDraft;
}

function workoutsView() {
  const templates=state.templates || [], workouts=newestSessions(state.workouts || []);
  const editingTemplates=trainingTab==='templates';
  main.innerHTML=header('Workouts')+`<div class="actions training-tabs">
    <button id="sessionTab" aria-pressed="${!editingTemplates}">Workouts</button>
    <button id="templateTab" aria-pressed="${editingTemplates}">Templates</button></div>
    <section class="panel"><div class="row"><h2>${editingTemplates?'Templates':'Workout log'}</h2>
    <button id="trainingNew" class="primary">${editingTemplates?'New template':currentDraft()?'Resume workout':'New workout'}</button></div>
    ${editingTemplates ? templates.map(t=>`<div class="entry row"><div><strong>${esc(t.name)}</strong><p>${t.exercises.map(e=>esc(e.name)).join(' · ')}</p></div><button data-template="${esc(t.id)}">Edit</button></div>`).join('') || '<p class="note">Create a template for a workout you repeat.</p>' :
    workouts.map(w=>`<details class="entry"><summary>${esc(w.date)} · <strong>${esc(w.name)}</strong></summary>${w.exercises.map(e=>`<div class="detail"><strong>${esc(e.name)}</strong><p>${e.sets.map(s=>`${fmt(s.kg)} kg × ${fmt(s.reps)}`).join(' · ')}</p></div>`).join('')}</details>`).join('') || '<p class="note">Your finished workouts will appear here.</p>'}</section>`;
  $('sessionTab').onclick=()=>{trainingTab='workouts';workoutsView()};
  $('templateTab').onclick=()=>{trainingTab='templates';workoutsView()};
  $('trainingNew').onclick=()=>{
    if (editingTemplates) trainingEditor({id:uid(),name:'',exercises:[blankExercise()]},true);
    else if (currentDraft()) trainingEditor(workoutDraft,false);
    else chooseWorkout();
  };
  main.querySelectorAll('[data-template]').forEach(button=>button.onclick=()=>{
    const template=templates.find(t=>t.id===button.dataset.template);
    trainingEditor(structuredClone(template),true,template);
  });
  if (!editingTemplates && workouts.length) {
    const names=[...new Map(workouts.flatMap(w=>w.exercises.map(e=>[liftName(e.name),e.name]))).values()].sort((a,b)=>a.localeCompare(b));
    if (!names.includes(selectedLift)) selectedLift=names[0];
    main.insertAdjacentHTML('beforeend',`<section class="panel"><h2>Exercise progress</h2><label class="gap">Exercise<select id="liftChoice">${names.map(name=>`<option ${name===selectedLift?'selected':''}>${esc(name)}</option>`).join('')}</select></label><div id="liftChart"></div></section>`);
    const draw=()=>{$('liftChart').innerHTML=weightChart(exerciseProgress(workouts,selectedLift),'Heaviest set each day (kg)')};
    $('liftChoice').onchange=e=>{selectedLift=e.target.value;draw()};draw();
  }
}

function chooseWorkout() {
  const templates=state.templates || [];
  modal('New workout',`<form id="startTraining"><label class="gap">Start from<select id="routineChoice">
    ${templates.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}
    <option value="">Custom workout</option></select></label><button class="primary gap">Start workout</button></form>`);
  $('startTraining').onsubmit=event=>{
    event.preventDefault();
    const template=templates.find(t=>t.id===$('routineChoice').value);
    const draft=workoutFrom(template,state.workouts || []);
    rememberWorkout(draft);trainingEditor(draft,false);
    $('trainingNew').textContent='Resume workout';
  };
}
function removeLiftButton(action,label,disabled=false) {
  return `<button type="button" class="remove" data-do="${action}" aria-label="${esc(label)}" ${disabled?'disabled':''}>×</button>`;
}

function setFields(set,i,template,onlySet) {
  return `<div class="set-inputs" data-set="${i}"><strong>Set ${i+1}</strong>
      ${template?'':`<label>kg<input type="text" inputmode="decimal" required data-field="kg" value="${esc(set.kg)}"></label>`}
      <label>Reps<input type="number" step="1" min="1" inputmode="numeric" required data-field="reps" value="${esc(set.reps)}"></label>
      ${removeLiftButton('removeSet','Remove set '+(i+1),onlySet)}</div>`;
}

function exerciseFields(exercise, index, template) {
  return `<fieldset class="lift-group" data-exercise="${index}"><legend>Exercise ${index+1}</legend>
    <div class="exercise-name"><label>Name<input required list="liftNames" data-field="exerciseName" value="${esc(exercise.name)}"></label>
    ${removeLiftButton('removeExercise','Remove exercise '+(index+1))}</div>
    <div data-sets>${exercise.sets.map((set,i)=>setFields(set,i,template,exercise.sets.length===1)).join('')}</div>
    <button type="button" data-do="addSet">Add set</button></fieldset>`;
}

function trainingEditor(draft, template, original) {
  const title=template?(original?'Edit template':'New template'):'Log workout';
  const defaults=exerciseDefaults(state.workouts || []);
  modal(title,`<form id="trainingForm"><div class="fields">
    <label>${template?'Template':'Workout'} name<input required id="trainingName" value="${esc(draft.name)}"></label>
    ${template?'':`<label>Date<input type="date" required id="trainingDate" value="${esc(draft.date)}"></label>`}</div>
    <datalist id="liftNames">${[...defaults.values()].map(e=>`<option value="${esc(e.name)}"></option>`).join('')}</datalist><div id="exerciseList"></div><button type="button" data-do="addExercise">Add exercise</button>
    <div class="actions gap"><button class="primary" type="submit">${template?'Save template':'Finish workout'}</button>
    ${template?'':'<button type="button" data-do="discard">Discard workout</button>'}</div>
    <p class="note" role="status" id="trainingStatus"></p></form>`);
  const form=$('trainingForm'), list=$('exerciseList');
  function draw() { list.innerHTML=draft.exercises.map((e,i)=>exerciseFields(e,i,template)).join(''); }
  function keep() { if (!template) rememberWorkout(draft); }
  draw();
  form.oninput=event=>{
    const input=event.target;
    if (input.id==='trainingName') draft.name=input.value;
    else if (input.id==='trainingDate') draft.date=input.value;
    else {
      const exercise=draft.exercises[input.closest('[data-exercise]').dataset.exercise];
      if (input.dataset.field==='exerciseName') exercise.name=input.value;
      else exercise.sets[input.closest('[data-set]').dataset.set][input.dataset.field]=input.value;
    }
    keep();
  };
  form.onchange=event=>{
    if (template || event.target.dataset.field!=='exerciseName') return;
    const field=event.target.closest('[data-exercise]');
    const exercise=draft.exercises[field.dataset.exercise];
    const previous=defaults.get(liftName(exercise.name));
    if (!previous || exercise.sets.some(set=>set.kg!=='' || set.reps!=='')) return;
    exercise.sets=structuredClone(previous.sets);
    keep();
    const rows=field.querySelector('[data-sets]');
    for (const [i,set] of exercise.sets.entries()) {
      const row=rows.children[i];
      if (!row) rows.insertAdjacentHTML('beforeend',setFields(set,i,false,false));
      else {
        row.querySelector('[data-field="kg"]').value=set.kg;
        row.querySelector('[data-field="reps"]').value=set.reps;
        row.querySelector('[data-do="removeSet"]').disabled=exercise.sets.length===1;
      }
    }
    while (rows.children.length>exercise.sets.length) rows.lastElementChild.remove();
  };
  form.onclick=event=>{
    const button=event.target.closest('button[data-do]');
    if (!button) return;
    if (button.dataset.do==='discard') {
      if (confirm('Discard this unfinished workout?')) { rememberWorkout(null); dialog.close(); workoutsView(); }
      return;
    }
    const index=button.closest('[data-exercise]')?.dataset.exercise;
    const exercise=draft.exercises[index];
    switch(button.dataset.do) {
      case 'addExercise': draft.exercises.push(blankExercise());break;
      case 'removeExercise': draft.exercises.splice(index,1);break;
      case 'addSet': exercise.sets.push({...exercise.sets[exercise.sets.length-1]});break;
      case 'removeSet': exercise.sets.splice(button.closest('[data-set]').dataset.set,1);break;
    }
    keep();draw();
    if(button.dataset.do==='addExercise') list.lastElementChild.querySelector('input').focus();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const status=$('trainingStatus');
    if (!draft.name.trim() || !draft.exercises.length || draft.exercises.some(e=>!e.name.trim())) {
      status.textContent='Enter a name and at least one named exercise.';return;
    }
    const exercises=draft.exercises.map(e=>({id:e.id,name:e.name.trim(),sets:e.sets.map(s=>
      template?{reps:Number(s.reps)}:{kg:parseKilograms(s.kg),reps:Number(s.reps)})}));
    if (!template) {
      for (const [i,exercise] of exercises.entries()) {
        const index=exercise.sets.findIndex(set=>!Number.isFinite(set.kg));
        if (index===-1) continue;
        status.textContent=`${exercise.name}, set ${index+1}: enter a weight in kg, such as 27,5 or 27.5. Use 0 for bodyweight.`;
        list.querySelector(`[data-exercise="${i}"] [data-set="${index}"] [data-field="kg"]`).focus();
        return;
      }
    }
    const entry={...draft,name:draft.name.trim(),exercises};
    if (!template) return reviewWorkout(draft,entry);
    entry.version=uid();
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    try {
      await saveFitnessEntry('templates',entry,original);
      dialog.close();workoutsView();notify('Template saved.');
    } catch(error) { status.textContent=error.message; }
    finally { submit.disabled=false; }
  };
}

function reviewWorkout(draft, entry) {
  modal('Finish workout',`<form id="reviewWorkout"><fieldset class="lift-group">
    <legend>Update exercise defaults</legend><p class="note">Select the exercises whose weights and reps you want to use next time. Every set goes into your history.</p>
    ${entry.exercises.map((exercise,i)=>`<label class="default-choice">
      <input type="checkbox" data-choice="${i}" ${(draft.exercises[i].useAsDefault ?? Boolean(draft.templateId)) ? 'checked':''}>
      <span><strong>${esc(exercise.name)}</strong><small>${exercise.sets.map(s=>`${fmt(s.kg)} kg × ${fmt(s.reps)}`).join(' · ')}</small></span></label>`).join('')}
    </fieldset><div class="actions"><button type="submit" class="primary">Save workout</button>
    <button id="backToWorkout" type="button">Back to sets</button></div><p class="note" role="status" id="reviewStatus"></p></form>`);
  const form=$('reviewWorkout');
  form.onchange=event=>{
    const choice=event.target;
    draft.exercises[Number(choice.dataset.choice)].useAsDefault=choice.checked;
    rememberWorkout(draft);
  };
  $('backToWorkout').onclick=()=>trainingEditor(draft,false);
  form.onsubmit=async event=>{
    event.preventDefault();
    const exercises=entry.exercises.map((exercise,i)=>({
      ...exercise,useAsDefault:draft.exercises[i].useAsDefault ?? Boolean(draft.templateId)
    }));
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    try {
      await saveFitnessEntry('workouts',{...entry,exercises});
      rememberWorkout(null);dialog.close();workoutsView();notify('Workout saved.');
    } catch(error) { $('reviewStatus').textContent=error.message; }
    finally { submit.disabled=false; }
  };
}
