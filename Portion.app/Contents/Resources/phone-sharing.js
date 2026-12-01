(() => {
  const button=$('phoneSharing');
  async function show(info){
    if(info.url){
      modal('Phone sharing',`<p class="note">Connect your phone to the same Wi-Fi and ${info.qr?'scan the QR code or open the address':'open the address'} in its browser.</p>
        <div class="pairCode">${info.qr?`<img alt="Phone connection address" src="${esc(info.qr)}">`:''}<div><p>${esc(info.url)}</p><small>One-time pairing code · valid for 5 minutes</small><h2>${esc(info.code)}</h2></div></div>
        <details class="gap"><summary>Pair the offline iPhone app</summary><p>Install Portion on your iPhone, then scan this code with Camera. Use a fresh code if five minutes have passed.</p>
        <div class="pairCode"><img alt="Pair the Portion iPhone app" src="${esc(info.iphoneQR)}"></div></details>
        <details class="gap"><summary>Verify this Mac’s certificate</summary><p class="note">Portion uses a local HTTPS certificate. Compare its SHA-256 fingerprint in the browser with the value below before accepting it.</p><code>${esc(info.fingerprint)}</code></details>
        <button id="stopPhone" class="gap">Stop sharing</button> <button id="forgetPhone">Forget paired iPhone</button>`);
      $('stopPhone').onclick=async()=>{try{await rpc('phoneStop');dialog.close();notify('Phone disconnected.')}catch(e){notify(e.message)}};
    }else{
      modal('Phone sharing','<p class="note">Use the same library and log meals from a browser on your Wi-Fi. Keep this Mac awake with Portion open.</p><button id="startPhone" class="primary">Start sharing</button> <button id="forgetPhone">Forget paired iPhone</button><p class="note" role="status" id="shareStatus"></p>');
      $('startPhone').onclick=async()=>{
        const start=$('startPhone'),status=$('shareStatus');start.disabled=true;status.textContent='Starting local HTTPS…';
        try{const info=await rpc('phoneStart');if(dialog.open&&start.isConnected)show(info)}
        catch(e){status.textContent=e.message||String(e);start.disabled=false}
      };
    }
    $('forgetPhone').onclick=async()=>{try{await rpc('forgetPhone');dialog.close();notify('iPhone pairing removed.')}catch(e){notify(e.message)}};
  }
  button.onclick=async()=>{try{await show(await rpc('phoneStatus'))}catch(e){notify(e.message)}};
})();
