'use strict';
// Tastino "0,1" accanto a una barra 0..100: acceso, la barra diventa v-1..v+1 a decimi
// con il valore al centro e si ricentra al rilascio. v0 = valore iniziale (prima del passo 0.1 la barra
// lo arrotonderebbe all'intero). Ritorna set(v) per cambiare il valore da codice.
window.fineRange = function (inp, btn, v0) {
  var r1 = function (v) { return Math.round(v * 10) / 10; };
  function frame(v) {
    var on = btn.getAttribute('aria-pressed') === 'true';
    inp.step = 0.1;
    inp.min = on ? Math.max(0, r1(v - 1)) : 0;
    inp.max = on ? Math.min(100, r1(v + 1)) : 100;
    inp.value = v;
  }
  btn.type = 'button'; btn.textContent = '0,1'; btn.title = 'Zoom sui decimali';
  btn.setAttribute('aria-pressed', 'false');
  btn.addEventListener('click', function (e) {
    e.preventDefault();
    btn.setAttribute('aria-pressed', btn.getAttribute('aria-pressed') !== 'true');
    frame(+inp.value);
  });
  inp.addEventListener('change', function () { frame(+inp.value); });
  frame(r1(+(v0 == null ? inp.value : v0) || 0));
  return function (v) { frame(r1(+v || 0)); };
};
