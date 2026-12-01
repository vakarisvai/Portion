(() => {
  const button = $('appUpdate'), status = $('updateStatus');
  let action = 'checkUpdate', timer;
  async function run(automatic = false) {
    if (button.disabled || (automatic && action !== 'checkUpdate')) return;
    if (action === 'restartUpdate' && (saving || dialog.open || thinking)) {
      status.textContent = 'Finish your current action before restarting.';
      return;
    }
    const requested = action;
    button.disabled = true;
    button.textContent = {checkUpdate:'Checking…',installUpdate:'Updating…',restartUpdate:'Restarting…'}[requested];
    try {
      const result = await rpc(requested);
      if (requested === 'restartUpdate') return;
      if (result.state === 'installed') {
        action = 'restartUpdate';
        status.textContent = 'Save any unfinished meal before restarting.';
      } else if (result.state === 'available') {
        action = 'installUpdate';
        status.textContent = 'A new version is available.';
      } else {
        action = 'checkUpdate';
        status.textContent = automatic ? '' : result.detail;
        if (result.state === 'unavailable') clearInterval(timer);
      }
    } catch (error) {
      action = requested === 'restartUpdate' ? requested : 'checkUpdate';
      status.textContent = automatic ? '' : (error.message || String(error));
    } finally {
      button.disabled = false;
      button.textContent = {checkUpdate:'Check for updates',installUpdate:'Update',restartUpdate:'Restart Portion'}[action];
      button.classList.toggle('available', action !== 'checkUpdate');
    }
  }
  button.onclick = () => run();
  timer = setInterval(() => { if (!document.hidden) run(true) }, 60 * 60 * 1000);
  run(true);
})();
