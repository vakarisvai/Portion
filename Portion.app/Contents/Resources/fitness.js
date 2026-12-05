'use strict';

function newestSessions(sessions) {
  return [...sessions].sort((a,b) => b.date.localeCompare(a.date) || b.startedAt - a.startedAt);
}

function blankExercise() {
  return {id:uid(), name:'', sets:[{kg:'', reps:''}]};
}

function workoutFrom(template, sessions) {
  const draft = {id:uid(), date:dateKey(), startedAt:Date.now(), name:template?.name || 'Custom workout',
    templateId:template?.id || null, templateVersion:template?.version || null, exercises:[blankExercise()]};
  if (!template) return draft;
  const previous = newestSessions(sessions).find(session => session.templateId === template.id);
  if (previous && previous.templateVersion === template.version) {
    draft.exercises = structuredClone(previous.exercises);
  } else {
    draft.exercises = template.exercises.map(exercise => {
      const earlier = previous?.exercises.find(e => e.id === exercise.id && e.name === exercise.name);
      return {...exercise, sets:exercise.sets.map((set,i) => ({kg:earlier?.sets[i]?.kg ?? '', reps:earlier?.sets[i]?.reps ?? set.reps}))};
    });
  }
  return draft;
}

function exerciseProgress(workouts, name) {
  const days = new Map();
  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      if (exercise.name.toLowerCase() !== name.toLowerCase()) continue;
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

function weightForm(entry) {
  modal(entry?'Edit weight':'Log weight',`<form id="weightForm"><div class="fields">
    <label>Date<input type="date" id="weighDate" required value="${esc(entry?.date || dateKey())}" ${entry?'readonly':''}></label>
    <label>Weight (kg)<input type="number" step="any" min="0" inputmode="decimal" id="weighKg" required></label></div>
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
    const date=$('weighDate').value, kg=$('weighKg').valueAsNumber;
    if (!(kg>0 && Number.isFinite(kg))) { $('weighStatus').textContent='Enter a weight greater than zero.'; return; }
    try {
      await saveFitnessEntry('weights',{id:date,date,kg},original);
      dialog.close(); weightView(); notify('Weight saved.');
    } catch(error) { $('weighStatus').textContent=error.message; }
  };
}

let trainingTab='workouts', selectedLift='', workoutDraft=null;
const workoutDraftKey='portion.workout.draft.v1';
function rememberWorkout(draft) {
  workoutDraft=draft;
  try {
    if (draft) localStorage.setItem(workoutDraftKey,JSON.stringify(draft));
    else localStorage.removeItem(workoutDraftKey);
  } catch {}
}
function currentDraft() {
  if (!workoutDraft) {
    try { workoutDraft=JSON.parse(localStorage.getItem(workoutDraftKey)); } catch {}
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
    const names=[...new Map(workouts.flatMap(w=>w.exercises.map(e=>[e.name.toLowerCase(),e.name]))).values()].sort((a,b)=>a.localeCompare(b));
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
function exerciseFields(exercise, index, template) {
  const remove = (action, label, disabled=false) =>
    `<button type="button" class="remove" data-do="${action}" aria-label="${esc(label)}" ${disabled?'disabled':''}>×</button>`;
  return `<fieldset class="lift-group" data-exercise="${index}"><legend>Exercise ${index+1}</legend>
    <div class="exercise-name"><label>Name<input required data-field="exerciseName" value="${esc(exercise.name)}"></label>
    ${remove('removeExercise','Remove exercise '+(index+1))}</div>
    ${exercise.sets.map((set,i)=>`<div class="set-inputs" data-set="${i}"><strong>Set ${i+1}</strong>
      ${template?'':`<label>kg<input type="number" step="any" min="0" inputmode="decimal" required data-field="kg" value="${esc(set.kg)}"></label>`}
      <label>Reps<input type="number" step="1" min="1" inputmode="numeric" required data-field="reps" value="${esc(set.reps)}"></label>
      ${remove('removeSet','Remove set '+(i+1),exercise.sets.length===1)}</div>`).join('')}
    <button type="button" data-do="addSet">Add set</button></fieldset>`;
}

function trainingEditor(draft, template, original) {
  const title=template?(original?'Edit template':'New template'):'Log workout';
  modal(title,`<form id="trainingForm"><div class="fields">
    <label>${template?'Template':'Workout'} name<input required id="trainingName" value="${esc(draft.name)}"></label>
    ${template?'':`<label>Date<input type="date" required id="trainingDate" value="${esc(draft.date)}"></label>`}</div>
    <div id="exerciseList"></div><button type="button" data-do="addExercise">Add exercise</button>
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
      template?{reps:Number(s.reps)}:{kg:Number(s.kg),reps:Number(s.reps)})}));
    const entry={...draft,name:draft.name.trim(),exercises};
    if (template) entry.version=uid();
    const submit=form.querySelector('button[type="submit"]');
    submit.disabled=true;
    try {
      await saveFitnessEntry(template?'templates':'workouts',entry,original);
      if (!template) rememberWorkout(null);
      dialog.close();workoutsView();notify(template?'Template saved.':'Workout saved.');
    } catch(error) { status.textContent=error.message; }
    finally { submit.disabled=false; }
  };
}
