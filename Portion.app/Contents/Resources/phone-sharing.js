(() => {
  const button=$('phoneSharing');
  async function show(info){
    if(info.url){
      const name=esc(state.profileName || 'My profile');
      const newCode=async e=>{
        e.target.disabled=true;
        try{await rpc('phoneStop');await show(await rpc('phoneStart'))}
        catch(error){dialog.close();notify(error.message)}
      };
      if(info.profileId!==desktopProfile){
        modal('Phone sharing',`<p class="note">Generate a pairing code for ${name}. Previously paired browsers will reconnect.</p>
          <button id="newCode" class="primary">New code for ${name}</button><button id="stopPhone">Stop sharing</button>`);
        $('newCode').onclick=newCode;
        $('stopPhone').onclick=async()=>{try{await rpc('phoneStop');dialog.close()}catch(e){notify(e.message)}};
        return;
      }
      modal('Phone sharing',`<p><strong>Pairing code for ${name}</strong></p><p class="note">Connect your phone to the same Wi-Fi and ${info.qr?'scan the QR code or open the address':'open the address'} in its browser.</p>
        <div class="pairCode">${info.qr?`<img alt="Phone connection address" src="${esc(info.qr)}">`:''}<div><p>${esc(info.url)}/pair</p><small>One-time pairing code · valid for 5 minutes</small><h2>${esc(info.code)}</h2></div></div>
        <button id="newCode">New code for ${esc(state.profileName || 'My profile')}</button>
        ${info.profileId==='default'?`<details class="gap"><summary>Pair the offline phone app</summary><p>Install Portion on your iPhone or Android, then scan this code with the phone camera. Start a new sharing session if the code has expired.</p>
        <div class="pairCode"><img alt="Pair the offline Portion app" src="${esc(info.iphoneQR)}"></div>
        <label>Pairing link<input readonly value="${esc('portionjournal://pair?address='+info.url+'&pin='+info.fingerprint.replaceAll(':','')+'&code='+info.code)}"></label></details>`:''}
        <details class="gap"><summary>Verify this computer’s certificate</summary><p class="note">Portion uses a local HTTPS certificate. Compare its SHA-256 fingerprint in the browser with the value below before accepting it.</p><code>${esc(info.fingerprint)}</code></details>
        <button id="stopPhone" class="gap">Stop sharing</button> <button id="forgetPhone">Forget paired phones</button>`);
      $('newCode').onclick=newCode;
      $('stopPhone').onclick=async()=>{try{await rpc('phoneStop');dialog.close();notify('Phone disconnected.')}catch(e){notify(e.message)}};
    }else{
      modal('Phone sharing','<p class="note">Use the same library and log meals from a browser on your Wi-Fi. Keep this computer awake with Portion open.</p><button id="startPhone" class="primary">Start sharing</button> <button id="forgetPhone">Forget paired phones</button><p class="note" role="status" id="shareStatus"></p>');
      $('startPhone').onclick=async()=>{
        const start=$('startPhone'),status=$('shareStatus');start.disabled=true;status.textContent='Starting local HTTPS…';
        try{const info=await rpc('phoneStart');if(dialog.open&&start.isConnected)await show(info)}
        catch(e){status.textContent=e.message||String(e);start.disabled=false}
      };
    }
    $('forgetPhone').onclick=async()=>{try{await rpc('forgetPhone');dialog.close();notify('Browser and offline phone pairings removed.')}catch(e){notify(e.message)}};
  }
  button.onclick=async()=>{try{await show(await rpc('phoneStatus'))}catch(e){notify(e.message)}};
})();
