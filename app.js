// Stub dell'ESP: carica questo file da ui_url. Scarica la pagina statica (site/<pagina>.html, generata da
// build.js dalle viste di xaqua-web) e sostituisce il documento. Se qualcosa va storto, /mini dell'ESP.
(() => {
  window.XAQUA_OK = true;
  const BASE = new URL('.', document.currentScript.src).href + 'site/';
  const PAGES = ['home', 'color', 'schedule', 'lampinfo', 'settings', 'logs', 'oscilloscope'];
  const wanted = location.hash.replace(/^#\/?/, '') || 'home';
  const page = PAGES.includes(wanted) ? wanted : 'home';
  fetch(BASE + page + '.html', { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
    .then((html) => { document.open(); document.write(html.replaceAll('@@BASE@@', BASE)); document.close(); })
    .catch(() => { location.href = '/mini'; });
})();
