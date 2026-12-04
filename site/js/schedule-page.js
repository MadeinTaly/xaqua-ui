'use strict';
// Pagina Schedule: colla tra <day-rhythm> (libreria dayrhythm) e il server xaqua.
// Ogni slot ha un ASSET = colore fisso (tabelle dell'app originale), che non dipende dall'ora.
// Ritoccando i cursori di uno slot diventa 'custom': il colore viaggia nello slot (values -> color).
// Il bottone Applica e' della pagina: change -> dirty, click -> POST /api/schedule/compose.
(function () {
  var SM = window.__SM__ || {};
  var ASSETS = SM.models || [];
  var el = document.getElementById('sm-timeline');
  var $ = function (id) { return document.getElementById(id); };
  var state = { dirty: false, lastApply: null };

  var assetOf = function (id) { return ASSETS.filter(function (a) { return a.id === id; })[0]; };
  var toSlot = function (t, mid, id, label, values) { return { id: id, time: t, model: mid, label: label || undefined, values: values || undefined }; };
  var KEYS = [['A', 'Ambra', '#f59e0b'], ['B', 'Blu', '#3b82f6'], ['W', 'Bianco', '#9ca3af']];
  var FIELDS = KEYS.map(function (k) {
    return { key: k[0], type: 'range', label: k[1], min: 0, max: 100, step: 0.1, unit: '%', default: 0, accent: k[2] };
  }).concat([{ key: 'F', type: 'toggle', label: 'Fade', default: true },
    { key: 'T', type: 'toggle', label: 'Temporizzata', default: false },
    { key: 'I', type: 'number', label: 'Entrata', min: 0, max: 720, step: 5, default: 0 },
    { key: 'O', type: 'number', label: 'Uscita', min: 0, max: 720, step: 5, default: 0 },
    { key: 'X', type: 'select', label: 'Effetto', default: '', options: [['', 'Nessuno'], ['clouds', 'Nuvole'], ['rain', 'Pioggia'],
      ['lightning', 'Fulmini'], ['storm', 'Temporale'], ['ripple', 'Riflessi'], ['fog', 'Nebbia']].map(function (o) { return { value: o[0], label: o[1] }; }) },
    { key: 'XI', type: 'range', label: 'Intensità', min: 0, max: 100, step: 1, unit: '%', default: 50 },
    { key: 'XS', type: 'range', label: 'Velocità', min: 0, max: 100, step: 1, unit: '%', default: 50 }]);
  // Fade e' un interruttore; Temporizzata (sotto Fade) apre i minuti di rampa in entrata/uscita.
  // La libreria non ha campi condizionali: li disegna la pagina e li nasconde lei.
  // Sezioni richiudibili (Colore, Dissolvenza, Effetto): l'intestazione sta sopra il primo campo del gruppo;
  // chiusa mostra un riassunto. Lo stato resta tra un dialog e l'altro.
  var GROUP = { A: 'col', B: 'col', W: 'col', F: 'fade', T: 'fade', I: 'fade', O: 'fade', X: 'fx', XI: 'fx', XS: 'fx' };
  var HEAD = { A: ['col', 'Colore'], F: ['fade', 'Dissolvenza'], X: ['fx', 'Effetto'] };
  var closed = { col: false, fade: true, fx: true };
  function withHead(row, k) {
    if (!HEAD[k]) return row;
    var g = HEAD[k][0], wrap = document.createElement('div'), h = document.createElement('button');
    var name = document.createElement('span'), sum = document.createElement('span');
    h.type = 'button'; h.className = 'sm-head'; h.dataset.g = g; name.textContent = HEAD[k][1]; sum.className = 'sm-sum';
    h.append(name, sum);
    h.onclick = function () { closed[g] = !closed[g]; syncFade(h); };
    wrap.append(h, row);
    return wrap;
  }
  function syncFade(node) {
    var root = node.getRootNode(), q = function (k) { return root.querySelector('.sm-fade-' + k); };
    var f = q('F'), t = q('T'), on = f && f.querySelector('input').checked, timed = on && t && t.querySelector('input').checked;
    var x = q('X'), fx = x && x.querySelector('select');
    var vis = { A: 1, B: 1, W: 1, F: 1, T: on, I: timed, O: timed, X: 1, XI: fx && fx.value, XS: fx && fx.value };
    Object.keys(vis).forEach(function (k) {
      var n = q(k), w = n && (HEAD[k] ? n : n.closest('.dr-field') || n);
      if (w) w.style.display = vis[k] && !closed[GROUP[k]] ? '' : 'none';
    });
    var val = function (k) { var n = q(k); return n ? n.querySelector('.sm-val').textContent : ''; };
    var mins = function (k) { var n = q(k); return n ? n.querySelector('input').value + '′' : ''; };
    var sum = { col: 'A ' + val('A') + ' · B ' + val('B') + ' · W ' + val('W'),
      fade: !on ? 'no' : timed ? mins('I') + ' / ' + mins('O') : 'sì',
      fx: fx ? fx.options[fx.selectedIndex].text : '' };
    Array.prototype.forEach.call(root.querySelectorAll('.sm-head'), function (h) {
      var g = h.dataset.g;
      h.setAttribute('aria-expanded', !closed[g]);
      h.querySelector('.sm-sum').textContent = closed[g] ? sum[g] : '';
    });
  }
  // Effetto: select + intensità/velocità (visibili solo con un effetto scelto, vedi syncFade).
  function fxField(ctx) {
    var k = ctx.field.key, row = document.createElement('label'), txt = document.createElement('span'), inp;
    row.className = 'sm-fade sm-fade-' + k + (k === 'X' ? '' : ' sm-fade-sub'); txt.textContent = ctx.field.label;
    if (k === 'X') {
      inp = document.createElement('select');
      ctx.field.options.forEach(function (o) { var op = document.createElement('option'); op.value = o.value; op.textContent = o.label; inp.append(op); });
      inp.value = ctx.value; inp.onchange = function () { ctx.set(inp.value, true); syncFade(row); };
      row.append(txt, inp);
    } else {
      var out = document.createElement('span');
      inp = document.createElement('input'); inp.type = 'range'; inp.min = 0; inp.max = 100; inp.step = 1; inp.value = ctx.value; out.textContent = ctx.value + '%';
      inp.oninput = function () { out.textContent = ctx.set(inp.value, false) + '%'; };
      inp.onchange = function () { inp.value = ctx.set(inp.value, true); out.textContent = inp.value + '%'; };
      row.append(txt, inp, out);
    }
    setTimeout(function () { syncFade(row); });
    return withHead(row, k);
  }
  // Canale colore: barra + tastino "0,1" per lo zoom sui decimali (fine-range.js).
  var pctTxt = function (v) { return String(v).replace('.', ',') + '%'; };
  function channelField(ctx) {
    var row = document.createElement('div'), txt = document.createElement('span'), out = document.createElement('span');
    var inp = document.createElement('input'), btn = document.createElement('button');
    row.className = 'sm-fade sm-ch sm-fade-' + ctx.field.key; out.className = 'sm-val'; txt.textContent = ctx.field.label; btn.className = 'sm-fine';
    inp.type = 'range'; inp.style.accentColor = ctx.field.accent; inp.setAttribute('aria-label', ctx.field.label);
    out.textContent = pctTxt(Number(ctx.value) || 0);
    inp.oninput = function () { out.textContent = pctTxt(ctx.set(inp.value, false)); };
    inp.onchange = function () { out.textContent = pctTxt(ctx.set(inp.value, true)); };
    var fr = window.fineRange(inp, btn, Number(ctx.value) || 0);
    row.append(txt, fr.box, out, btn);
    setTimeout(function () { syncFade(row); });
    return withHead(row, ctx.field.key);
  }
  function fadeField(ctx) {
    var k = ctx.field.key; if (k === 'X' || k === 'XI' || k === 'XS') return fxField(ctx);
    if (k === 'A' || k === 'B' || k === 'W') return channelField(ctx);
    if ('FTIO'.indexOf(k) < 0) return null;
    var row = document.createElement('label'), inp = document.createElement('input'), txt = document.createElement('span');
    row.className = 'sm-fade sm-fade-' + k + (k === 'F' ? '' : ' sm-fade-sub'); txt.textContent = ctx.field.label;
    if (k === 'F' || k === 'T') {
      inp.type = 'checkbox'; inp.checked = !!ctx.value;
      inp.onchange = function () { ctx.set(inp.checked, true); syncFade(row); };
      row.append(inp, txt);
    } else {
      inp.type = 'number'; inp.min = 0; inp.max = 720; inp.step = 5; inp.inputMode = 'numeric'; inp.value = ctx.value;
      inp.onchange = function () { inp.value = ctx.set(inp.value, true); };
      var unit = document.createElement('span'); unit.textContent = 'min';
      row.append(txt, inp, unit);
    }
    setTimeout(function () { syncFade(row); });
    return withHead(row, k);
  }

  function assetColor(a) {
    if (!a || a.off || a.custom) return null;
    var c = a.color;
    var fd = a.fade;
    return c ? { A: c.A, B: c.B, W: c.W, F: fd ? true : !a.hold, T: !!fd, I: fd ? fd.I : 0, O: fd ? fd.O : 0,
      X: a.fx ? a.fx.name : '', XI: a.fx ? a.fx.intensity : 50, XS: a.fx ? a.fx.speed : 50 } : null;
  }
  // Stesso colore della striscia sopra la curva: somma dei canali dello slot.
  function slotRgb(c) {
    return c ? rgb({ Amber: +c.A || 0, Blue: +c.B || 0, White: +c.W || 0 }) : '#1a1a1a';
  }
  // Anteprima: custom dal colore dello slot, gli altri dal colore fisso dell'asset.
  function previewCss(values, model) {
    return model.id === 'custom' ? slotRgb(values) : slotRgb(assetColor(assetOf(model.id)));
  }

  // La libreria non raggruppa i tipi: il primo di ogni categoria extra ha una classe e,
  // quando il picker si apre, gli si mette davanti un divisore a tutta riga (shadow DOM).
  // Custom in testa: senza gruppo, in coda finirebbe sotto l'ultimo divisore.
  function buildModels() {
    var groupOf = {};
    var ordered = ASSETS.filter(function (a) { return a.custom; }).concat(ASSETS.filter(function (a) { return !a.custom; }));
    return ordered.map(function (a) {
      var m = { id: a.id, label: a.label, icon: a.emoji, off: !!a.off, preview: previewCss };
      if (!a.off) { m.fields = FIELDS; m.defaults = assetColor(a) || { A: 0, B: 60, W: 18, F: true, T: false, I: 0, O: 0, X: '', XI: 50, XS: 50 }; }
      if (a.group && !groupOf[a.group]) { groupOf[a.group] = a.id; m.classes = 'sm-grp'; }
      return m;
    });
  }
  var sameColor = function (v, c) {
    return !!c && !!v.F === c.F && !v.T && KEYS.every(function (k) { return Number(v[k[0]]) === c[k[0]]; }) &&
      (v.X || '') === c.X && (!c.X || (Number(v.XI) === c.XI && Number(v.XS) === c.XS));
  };
  // Custom che torna uguale a un tipo esistente (colore + fade) = quel tipo. I dinamici cambiano colore: esclusi.
  var assetMatching = function (v) {
    return ASSETS.filter(function (a) { return !a.custom && !a.off && !a.dynamic && sameColor(v, assetColor(a)); })[0];
  };
  var styles = ':host{--dr-tint-opacity:1}.dr-slot{color:var(--dr-slot-ink,inherit)}' +
    '.sm-divider{grid-column:1/-1;margin-top:.8rem;padding-bottom:.25rem;border-bottom:1px solid currentColor;' +
    'opacity:.65;font-size:.75rem;font-weight:600}' +
    '.sm-fade{display:flex;align-items:center;gap:.7rem;min-height:2.5rem}.sm-fade-sub{padding-left:1.4rem}' +
    '.sm-fade input[type=checkbox]{width:1.5rem;height:1.5rem;margin:0;flex:none;accent-color:#10b981}' +
    '.sm-fade-I span:first-child,.sm-fade-O span:first-child{min-width:4.5rem}' +
    '.sm-fade input[type=number]{width:5rem;height:2.3rem;font:inherit;text-align:end;padding:0 .4rem}' +
    '.sm-fade select{flex:1;min-width:0;height:2.3rem;font:inherit}.sm-fade input[type=range]{flex:1;min-width:0}' +
    '.sm-fade-X span:first-child,.sm-fade-XI span:first-child,.sm-fade-XS span:first-child{min-width:5.5rem}' +
    '.sm-ch>span:first-child{min-width:4rem}.sm-ch input{flex:1;min-width:0}.sm-ch>span:nth-child(3){min-width:3.2rem;text-align:end}' +
    '.sm-head{display:flex;align-items:center;gap:.6rem;width:100%;margin:.4rem 0 .2rem;padding:.35rem 0;border:0;' +
    'border-bottom:1px solid rgb(255 255 255/.12);background:none;color:inherit;font:inherit;font-weight:600;cursor:pointer;text-align:start}' +
    '.sm-head::before{content:"▾";transition:transform .15s}.sm-head[aria-expanded=false]::before{transform:rotate(-90deg)}' +
    '.sm-sum{margin-inline-start:auto;font-weight:400;font-size:.8rem;opacity:.6}' +
    '.fr{flex:1;min-width:0;display:flex;flex-direction:column}.fr input{width:100%;margin:0}.fr-ticks{height:7px;margin:2px 8px 0;opacity:.6;background:linear-gradient(90deg,currentColor 1px,transparent 1px) 0 0/calc((100% - 1px) / var(--n)) 100% repeat-x}.fr-scale{display:flex;justify-content:space-between;font-size:.7rem;opacity:.6;margin:1px 4px 0}' +
    '.sm-fine{flex:none;font:inherit;font-size:.7rem;padding:.15rem .4rem;border:1px solid currentColor;border-radius:.4rem;' +
    'background:none;color:inherit;opacity:.55;cursor:pointer}.sm-fine[aria-pressed=true]{opacity:1;background:#3b82f6;border-color:#3b82f6;color:#fff}';
  function addDividers(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.dr-model-option.sm-grp'), function (b) {
      var prev = b.previousElementSibling;
      if (prev && prev.classList.contains('sm-divider')) return;
      var a = assetOf(b.dataset.model), d = document.createElement('div');
      d.className = 'sm-divider'; d.setAttribute('role', 'presentation'); d.textContent = a ? a.group : '';
      b.parentNode.insertBefore(d, b);
    });
  }
  var json = function (url, init) { return fetch(url, init).then(function (r) { return r.json(); }); };
  var post = function (url, body) { return json(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); };

  // ---- conversioni fasce/selection <-> slot ----
  var fasciaLabel = {}; (SM.fasce || []).forEach(function (f) { fasciaLabel[f.key] = f.label; });
  var customColor = function (s) { return s.model === 'custom' ? s.values : undefined; };
  // Custom salvati prima del Fade: il server li fa sfumare, tranne l'ultimo slot che tiene.
  function withFade(slots) {
    var last = slots.reduce(function (m, s) { return !m || s.time > m.time ? s : m; }, null);
    slots.forEach(function (s) { if (s.values && typeof s.values.F !== 'boolean') s.values.F = s !== last; });
    return slots;
  }
  function selToSlots(sel) { return withFade(sel.map(function (s, i) { return toSlot(s.time, s.modelId, s.fascia || 's' + i, fasciaLabel[s.fascia], s.color); })); }
  var toSelection = function () { return el.getValue().map(function (s) { return { fascia: s.id, modelId: s.model, time: s.time, color: customColor(s) }; }); };
  var presetSlots = function (p) { return function () { return (SM.fasce || []).filter(function (f) { return p.sel[f.key]; }).map(function (f) {
    return toSlot((p.times && p.times[f.key]) || f.defTime, p.sel[f.key], f.key, f.label); }); }; };
  var toDay = function (d) { return { id: d.id, name: d.name, slots: withFade(d.fasce.map(function (f, i) { return toSlot(f.time, f.modelId, 'd' + i, f.label, f.color); })) }; };
  var storage = {
    list: function () { return json('/api/schedule/daypresets').then(function (d) { return (d.presets || []).map(toDay); }); },
    save: function (day) {
      var fasce = day.slots.map(function (s) { return { label: s.label || '', time: s.time, modelId: s.model, color: customColor(s) }; });
      return post('/api/schedule/daypresets', { name: day.name, fasce: fasce }).then(function (d) {
        if (!d.ok) throw new Error(d.error || 'Errore'); return { id: d.id, name: day.name, slots: day.slots }; });
    },
    remove: function (id) { return json('/api/schedule/daypresets/' + encodeURIComponent(id), { method: 'DELETE' }); }
  };

  var cfg = {
    locale: 'it', theme: window.DR_THEME_OVERPRINT || 'organic', timeFormat: '24h', minSlots: 2, snap: 5, minGap: 30, credits: 'minimal',
    origin: 'midnight', styles: styles, renderers: { field: fadeField },
    messages: { nowLabel: 'Ora lampada', title: 'Il ritmo della luce', presetsLabel: 'Preset', daysLabel: 'Le mie giornate' },
    models: buildModels(), storage: storage,
    presets: (SM.presets || []).map(function (p) { return { id: p.id, label: p.name, icon: p.emoji, group: p.group || 'Base', slots: presetSlots(p) }; })
  };
  el.config = cfg;

  if (el.shadowRoot) new MutationObserver(function () { addDividers(el.shadowRoot); var sp = el.shadowRoot.querySelector('.dr-spectrum'); if (sp && sp.style.display !== 'none' && window.XA) redrawCurve(); }).observe(el.shadowRoot, { childList: true, subtree: true });

  el.addEventListener('change', function (e) {
    setDirty(true);
    var d = e.detail || {};
    if (d.source !== 'values' || !d.id) return;
    var s = el.getValue().filter(function (x) { return x.id === d.id; })[0];
    if (!s || !s.values) return;
    var v = s.values;
    if (s.model === 'custom') {
      var a = assetMatching(v);
      if (a) queueMicrotask(function () { el.updateSlot(d.id, { model: a.id, values: v }); });
      return;
    }
    if (sameColor(v, assetColor(assetOf(s.model)))) return;
    queueMicrotask(function () { el.updateSlot(d.id, { model: 'custom', values: v }); });
  });
  // ---- anteprima a curve (barra colore + Ambra/Blu/Bianco, cursore sull'ora della lampada) ----
  // Solo dove la composizione gira nel browser (window.XA, interfaccia servita all'ESP).
  var curve = $('sm-curve');
  function colorAt(list, sec) {
    var steps = list.map(function (s) { var t = String(s.Time).split(' ').pop().split(':').map(Number); return { st: t[0] * 3600 + t[1] * 60 + (t[2] || 0), d: s.DeltaSeconds, f: s.From, t: s.To }; });
    var best = null, bestOff = 1e9, last = null, since = 1e9;
    steps.forEach(function (x) {
      var off = (sec - x.st + 86400) % 86400;
      if (x.d && (off < x.d || x.d >= 86400) && off < bestOff) { best = x; bestOff = off; }
      var e = (sec - (x.st + x.d) % 86400 + 86400) % 86400;
      if (e < since) { since = e; last = x; }
    });
    if (!best) return last ? last.t : { Amber: 0, Blue: 0, White: 0 };
    var k = bestOff / Math.min(best.d, 86400), c = {};
    ['Amber', 'Blue', 'White'].forEach(function (n) { c[n] = best.f[n] + (best.t[n] - best.f[n]) * k; });
    return c;
  }
  function rgb(c) { return 'rgb(' + Math.round(c.Amber * 2 + c.White * 1.6) + ',' + Math.round(c.Amber * .7 + c.White * 1.9 + c.Blue * .3) + ',' + Math.round(c.Blue * 2.4 + c.White * 1.5) + ')'; }
  // Ora della lampada (da /api/home) che avanza col clock locale; senza, quella del browser.
  var lampClock = null;
  function lampSec() {
    if (lampClock) return (lampClock.sec + (Date.now() - lampClock.at) / 1000) % 86400;
    var n = new Date(); return n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds();
  }
  var hoverX = null;
  function drawCurve() {
    if (!curve || !window.XA || !el.getValue) return;
    var list;
    try { list = window.XA.composeSchedule(toSelection()).ColorTransitionList; } catch (e) { return; }
    // al posto della striscia colori di dayrhythm (.dr-spectrum, nello shadow DOM)
    var sp = el.shadowRoot && el.shadowRoot.querySelector('.dr-spectrum');
    if (sp) {
      sp.style.display = 'none';
      if (curve.previousSibling !== sp) sp.parentNode.insertBefore(curve, sp.nextSibling);
      curve.style.cssText = 'display:block;width:100%;height:130px;border-radius:14px;background:#0a1f20;margin:.25rem 0 .75rem';
    }
    curve.hidden = false;
    var dpr = window.devicePixelRatio || 1, w = curve.width = curve.clientWidth * dpr, h = curve.height = 130 * dpr, g = curve.getContext('2d');
    g.clearRect(0, 0, w, h);
    var cols = [];
    for (var x = 0; x < w; x++) { cols[x] = colorAt(list, x / w * 86400); g.fillStyle = rgb(cols[x]); g.fillRect(x, 0, 1, h * .32); }
    [['Amber', '#efc775'], ['Blue', '#73bdeb'], ['White', '#e8f4f0']].forEach(function (ch) {
      g.strokeStyle = ch[1]; g.lineWidth = 2 * dpr; g.beginPath();
      for (var x = 0; x < w; x += 2) { var c = cols[x], y = h - 4 - c[ch[0]] / 100 * h * .6; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    });
    var nx = lampSec() / 86400 * w;
    g.fillStyle = '#fff'; g.fillRect(nx, 0, 2 * dpr, h);
    g.font = (11 * dpr) + 'px system-ui,sans-serif'; g.textAlign = nx > w - 30 * dpr ? 'right' : 'left';
    g.fillText('ora', nx + (g.textAlign === 'left' ? 5 : -3) * dpr, 11 * dpr); g.textAlign = 'left';
    if (hoverX != null) {
      var hx = Math.max(0, Math.min(w - 1, Math.round(hoverX * dpr))), hc = cols[hx], min = Math.floor(hx / w * 1440);
      var label = String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0') +
        '  A ' + Math.round(hc.Amber) + '  B ' + Math.round(hc.Blue) + '  W ' + Math.round(hc.White);
      g.fillStyle = '#ffffffaa'; g.fillRect(hx, 0, 1 * dpr, h);
      g.font = (12 * dpr) + 'px system-ui,sans-serif';
      var tw = g.measureText(label).width + 12 * dpr, tx = Math.min(Math.max(hx - tw / 2, 0), w - tw), ty = h * .36;
      g.fillStyle = '#0c2324ee'; g.fillRect(tx, ty, tw, 20 * dpr);
      g.fillStyle = '#eef8f4'; g.fillText(label, tx + 6 * dpr, ty + 14 * dpr);
    }
  }
  var onHover = function (e) { var r = curve.getBoundingClientRect(); hoverX = e.clientX - r.left; drawCurve(); };
  if (curve) {
    curve.addEventListener('pointermove', onHover);
    curve.addEventListener('pointerdown', onHover);
    curve.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { hoverX = null; drawCurve(); } });
  }
  var curveT = null;
  var redrawCurve = function () { clearTimeout(curveT); curveT = setTimeout(drawCurve, 120); };
  el.addEventListener('change', redrawCurve);
  window.addEventListener('resize', redrawCurve);
  setInterval(drawCurve, 60000);
  setTimeout(drawCurve, 800);

  el.addEventListener('error', function (e) { $('sm-status').textContent = '✕ ' + ((e.detail.error && e.detail.error.message) || e.detail.source); });

  // ---- apply bar ----
  var hhmmss = function (iso) { var d = new Date(iso); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (n) { return (n < 10 ? '0' : '') + n; }).join(':'); };
  function updateApplyStatus() {
    var b = $('sm-apply-status'), la = state.lastApply, text = '';
    $('sm-dirty').classList.toggle('hidden', !state.dirty);
    if (la) {
      text = la.ok ? '✓ Ultimo invio: ' + hhmmss(la.at) + ' · ' + la.steps + ' step' : '✕ Ultimo invio FALLITO: ' + hhmmss(la.at);
      if (state.dirty) text += ' · modifiche non applicate';
      b.className = 'text-xs ' + (la.ok ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400');
    }
    b.textContent = text;
  }
  function setDirty(v) { state.dirty = v; updateApplyStatus(); }
  $('sm-apply').onclick = function () {
    var btn = $('sm-apply'), st = $('sm-status'); btn.disabled = true; st.textContent = 'Invio...';
    post('/api/schedule/compose', { selection: toSelection() }).then(function (d) {
      btn.disabled = false;
      if (!d.ok) { st.textContent = '✕ ' + (d.error || 'errore'); return; }
      st.textContent = '✓ Applicato — ' + d.steps + ' step';
      state.lastApply = { at: new Date().toISOString(), source: 'compose', steps: d.steps, ok: true };
      setDirty(false);
    }).catch(function (e) { btn.disabled = false; st.textContent = '✕ ' + e.message; });
  };

  // ---- avvio ----
  var init = function () { return SM.presets && SM.presets[0] ? presetSlots(SM.presets[0])() : []; };
  el.value = init();
  json('/api/schedule/reels').then(function (d) {
    if (d && Array.isArray(d.selection) && d.selection.length) {
      el.setValue(selToSlots(d.selection));
    }
    redrawCurve();
    state.lastApply = (d && d.lastApply) || null; updateApplyStatus();
  }).catch(function () {});
  // Orologio dalla cache del server (/api/home): ora dell'ESP, nessuna chiamata all'apertura.
  json('/api/home').then(function (d) {
    if (!d || !d.time) return;
    el.syncClock(d.time);
    var m = /(\d{2}):(\d{2}):(\d{2})/.exec(d.time);
    if (m) { lampClock = { sec: +m[1] * 3600 + +m[2] * 60 + +m[3], at: Date.now() }; redrawCurve(); }
  }).catch(function () {});
})();
