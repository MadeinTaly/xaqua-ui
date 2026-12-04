'use strict';
// Barra 0..100 a interi con tastino "0,1": acceso, la barra diventa v-1..v+1 a decimi con il valore al centro
// (si ricentra al rilascio). Sotto: tacchette e numeri agli estremi. Spegnerlo arrotonda il valore all'intero.
// v0 = valore iniziale (con il passo 1 la barra lo arrotonderebbe). Ritorna set(v); set.box = contenitore della barra.
window.fineRange = function (inp, btn, v0) {
  var r1 = function (v) { return Math.round(v * 10) / 10; };
  var fmt = function (v) { return String(v).replace('.', ','); };
  var box = document.createElement('div'), ticks = document.createElement('div'), scale = document.createElement('div');
  var lo = document.createElement('span'), hi = document.createElement('span');
  box.className = 'fr'; ticks.className = 'fr-ticks'; scale.className = 'fr-scale';
  if (inp.parentNode) inp.parentNode.replaceChild(box, inp);
  scale.append(lo, hi); box.append(inp, ticks, scale);

  var isOn = function () { return btn.getAttribute('aria-pressed') === 'true'; };
  function frame(v) {
    var on = isOn(), min = on ? Math.max(0, r1(v - 1)) : 0, max = on ? Math.min(100, r1(v + 1)) : 100;
    inp.step = on ? 0.1 : 1; inp.min = min; inp.max = max; inp.value = v;
    ticks.style.setProperty('--n', on ? Math.round((max - min) * 10) : 10);
    lo.textContent = fmt(min); hi.textContent = fmt(max);
  }
  function setOn(on) { btn.setAttribute('aria-pressed', on); }
  var emit = function () { inp.dispatchEvent(new Event('input')); inp.dispatchEvent(new Event('change')); };

  btn.type = 'button'; btn.textContent = '0,1'; btn.title = 'Zoom sui decimali';
  btn.addEventListener('click', function (e) {
    e.preventDefault();
    var v = +inp.value, on = !isOn();
    setOn(on);
    frame(on ? v : Math.round(v));
    if (!on && v % 1) emit();
  });
  inp.addEventListener('change', function () { frame(+inp.value); });

  var set = function (v) { v = r1(+v || 0); if (v % 1) setOn(true); frame(v); };
  setOn(false);
  set(v0 == null ? inp.value : v0);
  set.box = box;
  return set;
};
