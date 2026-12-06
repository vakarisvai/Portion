(() => {
  const post=async(path,body)=>{
    let response;
    try{response=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})}
    catch{throw Error('Cannot reach the computer. Check Wi-Fi and that Portion is open. Refresh before retrying a save.')}
    if(response.status===401){location.reload();throw Error('Pair again to reconnect.')}
    const result=await response.json();
    if(response.status===409 && result.profileChanged){location.reload();throw Error('Opening the newly paired profile.')}
    if(!response.ok)throw Error(result.error||'The computer could not complete this request.');
    return result;
  };
  const form=document.getElementById('pair');
  if(form){
    form.onsubmit=async e=>{
      e.preventDefault();
      const button=form.querySelector('button');button.disabled=true;
      try{await post('/pair',{code:form.elements.code.value.trim()});location.replace('/')}
      catch(err){document.getElementById('pairStatus').textContent=err.message;button.disabled=false}
    };
  } else {
    document.body.classList.add('phone');
    window.portionPhoneRPC=async msg=>(await post('/rpc',msg)).value;
  }
})();
