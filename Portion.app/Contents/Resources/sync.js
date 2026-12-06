// Merge disjoint edits after a revision conflict. A concurrent edit of the same
// product, meal or daily goal needs the user's review.
function sameEntry(a,b) {
  if(a===b)return true;
  if(!a || !b || typeof a!=='object' || typeof b!=='object')return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&sameEntry(a[k],b[k]));
}
function mergeJournal(base,proposed,current){
  const merged={...current};
  const conflict=()=>{throw Error('This entry changed on your other device. Close the editor, refresh the journal, and review the latest entry.')};
  for(const key of ['meals','products','weights','templates','workouts']){
    const before=new Map((base[key] || []).map(x=>[x.id,x]));
    const edited=new Map((proposed[key] || []).map(x=>[x.id,x]));
    const live=new Map((current[key] || []).map(x=>[x.id,x]));
    const added=[];
    for(const id of new Set([...before.keys(),...edited.keys()])){
      const old=before.get(id), next=edited.get(id), other=live.get(id);
      if(sameEntry(old,next)||sameEntry(next,other))continue;
      if(!sameEntry(old,other))conflict();
      if(!next)live.delete(id);
      else if(old)live.set(id,next);
      else added.push(next);
    }
    merged[key]=key==='meals'?[...added,...live.values()]:[...live.values(),...added];
  }
  if(!sameEntry(base.goals,proposed.goals)){
    if(!sameEntry(base.goals,current.goals)&&!sameEntry(proposed.goals,current.goals))conflict();
    merged.goals=proposed.goals;
  }
  return merged;
}
function applyJournal(latest){
  if(state && (state.profileId || 'default')!==(latest.profileId || 'default')){
    location.reload();
    throw Error('Your phone pairing changed. Opening the paired profile.');
  }
  const library=new Map(latest.products.map(p=>[p.id,p]));
  for(const editor of [newMeal,editedMeal]){
    if(!editor)continue;
    editor.rows=editor.rows.filter(row=>row.snapshot || library.has(row.id));
    for(const row of editor.rows){
      if(row.snapshot || row.pieces===undefined)continue;
      const weight=library.get(row.id).gramsPerPiece;
      if(weight)row.grams=row.pieces*weight;
      else delete row.pieces;
    }
  }
  state=latest;
}
async function refreshJournal(silent=false){
  if(!state||saving||dialog.open||thinking)return;
  const base=state;
  try {
    const latest=await rpc('load');
    if(!latest||state!==base||saving||dialog.open||latest.revision===base.revision)return;
    applyJournal(latest);navigate(page);
  } catch(e){if(!silent)notify(e.message)}
}
