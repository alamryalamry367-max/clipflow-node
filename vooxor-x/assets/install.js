(() => {
  const button = document.querySelector('#install');
  const dialog = document.querySelector('#install-dialog');
  const help = document.querySelector('#install-help');
  const mode = matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)');
  const key = 'vooxor.pwa.installed';
  let offer;
  let confirmed = false;
  function installed() {
    try { if (localStorage.getItem(key) === '1') return true; } catch {}
    return confirmed || mode.matches || navigator.standalone === true;
  }
  function refresh() {
    button.hidden = installed();
    if (button.hidden && dialog.open) dialog.close();
  }
  function remember() {
    confirmed = true;
    offer = null;
    try { localStorage.setItem(key,'1'); } catch {}
    refresh();
  }
  window.addEventListener('appinstalled', remember);
  window.addEventListener('storage',refresh);
  mode.addEventListener('change',refresh);
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    offer = e;
    // A fresh install offer also covers a previous uninstall.
    confirmed = false;
    try { localStorage.removeItem(key); } catch {}
    refresh();
  });
  window.addEventListener('vooxor-video-ready', () => {
    if (offer && !installed() && !dialog.open) dialog.showModal();
  });
  async function install() {
    if (dialog.open) dialog.close();
    if (installed()) return refresh();
    if (!offer) { help.hidden = false; return; }
    const pending = offer;
    offer = null;
    try { await pending.prompt(); await pending.userChoice; }
    catch { help.hidden = false; }
  }
  button.addEventListener('click',install);
  dialog.querySelector('[data-yes]').addEventListener('click',install);
  dialog.querySelector('[data-later]').addEventListener('click',()=>dialog.close());
  if (mode.matches || navigator.standalone === true) remember();
  refresh();
  // Discover the existing site's app identity, including any explicit base URL.
  fetch('/',{credentials:'same-origin'}).then(async response => {
    if(!response.ok) return;
    const doc = new DOMParser().parseFromString(await response.text(),'text/html');
    const href = doc.querySelector('link[rel~="manifest"]')?.getAttribute('href');
    if(!href) return;
    const base = new URL(doc.querySelector('base[href]')?.getAttribute('href') || response.url,response.url);
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = new URL(href,base).href;
    document.head.append(link);
  }).catch(()=>{});
})();
