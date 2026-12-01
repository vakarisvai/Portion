window.portionDesktopRPC = async msg => {
  const response = await fetch('/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(msg)});
  if(response.status===403) throw Error('Open the desktop link printed by Portion to reconnect.');
  const result=await response.json();
  if(!response.ok) throw Error(result.error || 'The desktop request failed.');
  return result.value;
};
