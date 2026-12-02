'use strict';
// Pagina Colore: popup "Scegli un tipo" -> carica i valori del tipo negli slider (poi Applica).
(function () {
  var TYPES = (window.__COLOR__ || {}).types || [];
  var $ = function (id) { return document.getElementById(id); };
  var dlg = $('type-dialog'), grid = $('type-grid'), loaded = $('color-loaded'), opener = $('btn-types');
  if (!TYPES.length || !dlg) { if (opener) opener.hidden = true; return; }

  function rgbOf(c) {
    var f = (c.Power !== undefined ? c.Power : 100) / 100, a = (c.Amber || 0) / 100, b = (c.Blue || 0) / 100, w = (c.White || 0) / 100;
    return 'rgb(' + Math.round(a * 200 * f) + ',' + Math.round(w * 150 * f + a * 50 * f) + ',' + Math.round(b * 255 * f + w * 100 * f) + ')';
  }
  function tile(t) {
    var b = document.createElement('button');
    b.type = 'button'; b.dataset.id = t.id;
    b.className = 'flex items-center gap-2 p-2 rounded-xl border border-gray-200 dark:border-ocean-700 hover:bg-gray-50 dark:hover:bg-ocean-700 text-left text-sm';
    var sw = document.createElement('span');
    sw.className = 'w-6 h-6 rounded-lg shrink-0 border border-black/10'; sw.style.background = rgbOf(t.color || {});
    var name = document.createElement('span'); name.textContent = (t.emoji ? t.emoji + ' ' : '') + t.label;
    b.append(sw, name);
    return b;
  }
  function list(items) {
    var g = document.createElement('div'); g.className = 'grid grid-cols-2 sm:grid-cols-3 gap-2';
    items.forEach(function (t) { g.appendChild(tile(t)); });
    return g;
  }
  var order = [], by = {};
  TYPES.forEach(function (t) { if (t.group && !by[t.group]) { by[t.group] = []; order.push(t.group); } if (t.group) by[t.group].push(t); });
  grid.appendChild(list(TYPES.filter(function (t) { return !t.group; })));
  order.forEach(function (g) {
    var h = document.createElement('h3'); h.className = 'mt-4 mb-2 pb-1 text-xs font-semibold text-gray-500 border-b border-gray-200 dark:border-ocean-700'; h.textContent = g;
    grid.append(h, list(by[g]));
  });

  opener.addEventListener('click', function () { dlg.showModal(); });
  $('type-close').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  grid.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-id]'); if (!b) return;
    var t = TYPES.filter(function (x) { return x.id === b.dataset.id; })[0], c = t.color || {};
    $('slider-amber').value = c.Amber || 0; $('slider-blue').value = c.Blue || 0; $('slider-white').value = c.White || 0;
    $('slider-power').value = c.Power !== undefined ? c.Power : 100;
    window.updatePreview();
    loaded.textContent = 'Caricato: ' + t.label + ' · premi Applica';
    dlg.close();
  });
  ['amber', 'blue', 'white', 'power'].forEach(function (k) { $('slider-' + k).addEventListener('input', function () { loaded.textContent = ''; }); });
})();
