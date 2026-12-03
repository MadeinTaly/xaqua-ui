(function () {
const defs = {
"presets": function (module, exports, require) {
'use strict';

// Tabella colori dal CSV embedded nell'app originale (profilo "Barriera corallina intermedia")
// Formato: { orario: { condizione: { A, B, W } (intensita' gia' inclusa nei canali) } }
// Condizioni diurne: clear, cloudy, rainy
// Condizioni notturne: moonless, crescent, half, full

const SCHEDULE = {
  sunrise:   { clear: {A:0,B:100,W:0},   cloudy: {A:0,B:80,W:0},    rainy: {A:0,B:60,W:0} },
  morning:   { clear: {A:0,B:100,W:20},  cloudy: {A:0,B:80,W:16},   rainy: {A:0,B:60,W:12} },
  day:       { clear: {A:100,B:100,W:80}, cloudy: {A:80,B:80,W:64}, rainy: {A:60,B:60,W:48} },
  afternoon: { clear: {A:50,B:100,W:20},  cloudy: {A:40,B:80,W:16},  rainy: {A:30,B:60,W:12} },
  sunset:    { clear: {A:10,B:50,W:5},    cloudy: {A:8,B:40,W:4},    rainy: {A:6,B:30,W:3} },
  evening:   { clear: {A:5,B:25,W:0},     cloudy: {A:4,B:20,W:0},    rainy: {A:3,B:15,W:0} },
  night:     { moonless: {A:0,B:0,W:0},  crescent: {A:0,B:2,W:0},  half: {A:0,B:3,W:0},  full: {A:0,B:6,W:0} },
  latenight: { moonless: {A:0,B:0,W:0},  crescent: {A:0,B:4,W:0}, half: {A:0,B:3,W:3}, full: {A:0,B:4,W:4} }
};

module.exports = { SCHEDULE };

},
"scheduleUtils": function (module, exports, require) {
'use strict';

/**
 * Converte un orario HH:MM nella banda canonica.
 * Banda = fascia di durata variabile che raggruppa orari simili.
 */
function bandForTime(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return null;
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  const mins = h * 60 + m;

  // Intervalli bandie: [start_mins, end_mins) → banda
  // Allineati ai preset dell'app originale: alba 09:00 = sunrise, 10:00 = morning, 11:00 = day.
  if (mins >= 5 * 60 && mins < 10 * 60) return 'sunrise';
  if (mins >= 10 * 60 && mins < 11 * 60) return 'morning';
  if (mins >= 11 * 60 && mins < 16 * 60) return 'day';
  if (mins >= 16 * 60 && mins < 19 * 60) return 'afternoon';
  if (mins >= 19 * 60 && mins < 20 * 60) return 'sunset';
  if (mins >= 20 * 60 && mins < 22 * 60) return 'evening';
  if (mins >= 22 * 60 || mins < 2 * 60) return 'night';
  if (mins >= 2 * 60 && mins < 5 * 60) return 'latenight';
  return null;
}

/**
 * Converte slot [{key, time, Amber, Blue, White}] → ColorTransitionList (formato legacy dell'ESP)
 * Gli slot vengono ordinati cronologicamente. L'ultimo slot ciclicamente punta al primo.
 */
function slotsToSchedule(slots) {
  if (!slots || !slots.length) return { Period: 86400, Steps: 0, ColorTransitionList: [] };
  const sorted = [...slots].sort((a, b) => {
    const [ah, am] = a.time.split(':').map(Number);
    const [bh, bm] = b.time.split(':').map(Number);
    return (ah * 60 + am) - (bh * 60 + bm);
  });
  const list = [];
  for (let i = 0; i < sorted.length; i++) {
    const s    = sorted[i];
    const next = sorted[(i + 1) % sorted.length];
    const [sh, sm] = s.time.split(':').map(Number);
    const [nh, nm] = next.time.split(':').map(Number);
    let deltaSec = ((nh * 60 + nm) - (sh * 60 + sm)) * 60;
    if (deltaSec <= 0) deltaSec += 86400;
    list.push({
      From: { Amber: s.Amber, Blue: s.Blue, White: s.White },
      To:   { Amber: next.Amber, Blue: next.Blue, White: next.White },
      DeltaSeconds: deltaSec,
      Time: '2015/12/01 - ' + s.time + ':01'
    });
  }
  return { Period: 86400, Steps: list.length, ColorTransitionList: list };
}

/** Offset in minuti da UTC del fuso IANA a quell'istante (ora legale inclusa). Lancia RangeError se il fuso non esiste. */
function tzOffsetMinutes(timeZone, date = new Date()) {
  const p = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(date).forEach(x => { p[x.type] = x.value; });
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUTC - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

module.exports = { slotsToSchedule, bandForTime, tzOffsetMinutes };

},
"moonHelper": function (module, exports, require) {
'use strict';

// Luna nuova di riferimento (Apr 10, 2026 12:00 UTC — confermata astronomica)
const REF_NEW_MOON = new Date('2026-04-10T12:00:00Z');
const SYNODIC_PERIOD = 29.53059; // giorni — ciclo sinodico medio

function calculateMoonAge(date) {
  const daysSinceRef = (date.getTime() - REF_NEW_MOON.getTime()) / (1000 * 60 * 60 * 24);
  const age = ((daysSinceRef % SYNODIC_PERIOD) + SYNODIC_PERIOD) % SYNODIC_PERIOD;
  return age;
}

function calculateMoonPhase(date) {
  const age = calculateMoonAge(date);

  if (age <= 1 || age >= 29) return 'novilunio';
  if (age <= 7) return 'lunaCrescente';
  if (age <= 14) return 'primoQuarto';
  if (age <= 16) return 'plenilunio';
  if (age <= 22) return 'ultimoQuarto';
  return 'lunaCalante';
}

// Mappa simmetrica: fasi crescenti e calanti usano gli stessi livelli di luce
// (novilunio→half→full→half→novilunio). Prima il ramo calante mappava tutto a 'half'
// rendendo asimmetrico il ciclo lunare di 29 giorni.
function moonPhaseToWeatherColumn(phase) {
  switch (phase) {
    case 'novilunio':     return 'moonless';
    case 'lunaCrescente': return 'crescent';
    case 'primoQuarto':   return 'half';
    case 'plenilunio':    return 'full';
    case 'ultimoQuarto':  return 'half';
    case 'lunaCalante':   return 'crescent';
    default:              return 'moonless';
  }
}

module.exports = { calculateMoonPhase, calculateMoonAge, moonPhaseToWeatherColumn };
},
"oscilloscopeHelper": function (module, exports, require) {
'use strict';

/**
 * Calcola il valore interpolato di un colore all'interno di una lista di transizioni.
 * Usa interpolazione lineare tra From e To su DeltaSeconds.
 *
 * @param {Array} colorTransitionList - array di {From, To, DeltaSeconds, Time}
 * @param {number} daySec - secondi dalla mezzanotte (0–86399)
 * @returns {object|null} - {Amber, Blue, White} interpolati, o null se lista vuota
 */
function expectedAt(colorTransitionList, daySec) {
  if (!colorTransitionList || !colorTransitionList.length) {
    return null;
  }

  // Normalizza daySec nel range [0, 86400)
  daySec = ((daySec % 86400) + 86400) % 86400;

  // Time "HH:MM:SS" o "date - HH:MM:SS"
  const steps = [];
  for (const ct of colorTransitionList) {
    const m = ct.Time && String(ct.Time).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/);
    if (!m) continue;
    steps.push({
      st: +m[1] * 3600 + +m[2] * 60 + +(m[3] || 0),
      d: ct.DeltaSeconds,
      f: ct.From,
      t: ct.To
    });
  }
  if (!steps.length) return null;

  // Come scheduleAt del firmware: step attivo piu' recente; altrimenti To dell'ultimo step finito
  let best = null, bestOff = Infinity, last = null, since = Infinity;
  for (const x of steps) {
    const off = (daySec - x.st + 86400) % 86400;
    if (x.d && (off < x.d || x.d >= 86400) && off < bestOff) { best = x; bestOff = off; }
    const e = (daySec - (x.st + x.d) % 86400 + 86400) % 86400;
    if (e < since) { since = e; last = x; }
  }

  const round = (c) => ({ Amber: Math.round(c.Amber), Blue: Math.round(c.Blue), White: Math.round(c.White) });
  if (!best) return round(last.t);

  const k = bestOff / Math.min(best.d, 86400);
  const lerp = (n) => best.f[n] + (best.t[n] - best.f[n]) * k;
  return round({ Amber: lerp('Amber'), Blue: lerp('Blue'), White: lerp('White') });
}

module.exports = { expectedAt };

},
"weatherService": function (module, exports, require) {
'use strict';

const axios = require('axios');

// Mappatura codici OpenWeatherMap → condizione
function weatherCodeToCondition(code) {
  if (code === 800) return 'clear';
  if (code >= 801 && code <= 804) return 'cloudy';
  if (code >= 500 && code <= 531) return 'rainy';
  if (code >= 300 && code <= 321) return 'rainy';
  if (code >= 200 && code <= 232) return 'rainy';
  if (code >= 600 && code <= 622) return 'rainy';
  if (code >= 700 && code <= 781) return 'cloudy';
  return 'clear';
}

// Meteo corrente (non forecast) — per Nature mode
async function fetchCurrentWeather(city, apiKey) {
  const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)}&appid=${apiKey}`;
  const response = await axios.get(url, { timeout: 10000 });
  return response.data;
}

module.exports = { fetchCurrentWeather, weatherCodeToCondition };

},
"slotModels": function (module, exports, require) {
'use strict';

// Schedule a slot: una giornata = lista di slot { ora, asset }. L'ASSET e' un colore FISSO
// (le tabelle dell'app originale, presets.js): assegnato a qualunque ora da' sempre lo
// stesso punto. Tra uno slot e il successivo l'ESP rampa; da notte/spento verso il
// giorno si tiene il buio e si salta (vedi pointsToSchedule), come nell'app.
// Serializzato in ColorTransitionList (formato legacy accettato dall'ESP, una sola POST).

const { SCHEDULE } = require('./presets');
const { bandForTime } = require('./scheduleUtils');

// --- Fasce di default: le 7 dei preset dell'app originale (ScheduleViewModel) ---
const FASCE = [
  { key: 'alba',       label: 'Alba',       defTime: '09:00' },
  { key: 'mattina',    label: 'Mattina',    defTime: '10:00' },
  { key: 'picco',      label: 'Picco',      defTime: '11:00' },
  { key: 'pomeriggio', label: 'Pomeriggio', defTime: '18:00' },
  { key: 'tramonto',   label: 'Tramonto',   defTime: '19:00' },
  { key: 'sera',       label: 'Sera',       defTime: '20:00' },
  { key: 'notturna',   label: 'Notte',      defTime: '22:00' },
  { key: 'notte',      label: 'Notte fonda', defTime: '00:00' }
];

// --- Asset: id -> cella FISSA della tabella { band, condition } (righe/colonne del CSV dell'app) ---
// hold: notte/spento non rampa verso il giorno (buio tenuto fino allo slot successivo).
const DAY_ASSETS = [
  ['alba', 'sunrise', 'Alba', '🌅'], ['mattina', 'morning', 'Mattina', '🌤️'], ['picco', 'day', 'Picco', '☀️'],
  ['pomeriggio', 'afternoon', 'Pomeriggio', '🌞'], ['tramonto', 'sunset', 'Tramonto', '🌇'], ['sera', 'evening', 'Sera', '🌆']
];
const WEATHER = [['', 'clear', '', ''], ['-nuvoloso', 'cloudy', ' nuvoloso', '⛅'], ['-piovoso', 'rainy', ' piovoso', '🌧️']];
const ASSETS = [];
DAY_ASSETS.forEach(([id, band, label, emoji]) => WEATHER.forEach(([sfx, condition, lsfx, esfx]) =>
  ASSETS.push({ id: id + sfx, label: label + lsfx, emoji: emoji + esfx, band, condition })));
// Asset DINAMICI: stessa riga della tabella, colonna decisa al momento dell'invio (meteo
// corrente / fase lunare di oggi). `condition` = fallback e anteprima. Una giornata che li
// contiene viene ricomposta e reinviata UNA volta al giorno (scheduler.runMaintenanceTick).
DAY_ASSETS.forEach(([id, band, label, emoji]) =>
  ASSETS.push({ id: id + '-meteo', label: label + ' meteo reale', emoji: emoji + '📡', band, condition: 'clear', dynamic: 'weather' }));
ASSETS.push(
  { id: 'luna', label: 'Luna reale', emoji: '🌙', band: 'night', condition: 'moonless', hold: true, dynamic: 'moon' },
  { id: 'novilunio',  label: 'Novilunio',  emoji: '🌑', band: 'night', condition: 'moonless', hold: true },
  { id: 'crescente',  label: 'Crescente',  emoji: '🌒', band: 'night', condition: 'crescent', hold: true },
  { id: 'mezzaluna',  label: 'Mezzaluna',  emoji: '🌓', band: 'night', condition: 'half',     hold: true },
  { id: 'plenilunio', label: 'Plenilunio', emoji: '🌕', band: 'night', condition: 'full',     hold: true },
  // riga LateNight del CSV: luce lunare tenue
  { id: 'fonda-crescente',  label: 'Notte fonda crescente',  emoji: '🌒✨', band: 'latenight', condition: 'crescent', hold: true },
  { id: 'fonda-mezzaluna',  label: 'Notte fonda mezzaluna',  emoji: '🌓✨', band: 'latenight', condition: 'half',     hold: true },
  { id: 'fonda-plenilunio', label: 'Notte fonda plenilunio', emoji: '🌕✨', band: 'latenight', condition: 'full',     hold: true },
  { id: 'spento',     label: 'Spento',     emoji: '⚫', off: true, hold: true }
);

// Asset EXTRA: colore fisso [A,B,W], raggruppati per categoria (divisore nel picker). `band` serve solo a experimental.adjustPhotoperiod (alba/notte).
const EXTRA = [
  ['Alba e aurora', 'sunrise', [
    ['aurora-rosa', 'Aurora rosa', '🌸', 9, 18, 2], ['alba-attinica', 'Alba attinica', '💙', 0, 40, 0],
    ['prima-luce', 'Prima luce', '🕯️', 1, 8, 0], ['alba-dorata', 'Alba dorata', '🌄', 36, 42, 6],
    ['alba-nebbiosa', 'Alba nebbiosa', '🌫️', 4, 28, 7], ['alba-tropicale', 'Alba tropicale', '🏝️', 14, 70, 11]]],
  ['Pieno giorno', 'day', [
    ['zenit', 'Zenit tropicale', '🔆', 70, 100, 100], ['laguna', 'Laguna turchese', '🏖️', 13, 85, 60],
    ['mezzogiorno-reef', 'Mezzogiorno reef', '🪸', 45, 90, 72], ['cielo-terso', 'Cielo terso', '🩵', 29, 95, 86],
    ['giorno-velato', 'Giorno velato', '🌥️', 26, 65, 39], ['luce-filtrata', 'Luce tra le mangrovie', '🌿', 33, 44, 22],
    ['acqua-profonda', 'Acqua profonda', '🐋', 3, 60, 18], ['banco-sabbia', 'Banco di sabbia', '🐚', 40, 72, 80]]],
  ['Meteo', 'day', [
    ['temporale-lontano', 'Temporale lontano', '⛈️', 4, 35, 11], ['acquazzone', 'Acquazzone', '🌦️', 9, 45, 23],
    ['foschia', 'Foschia', '🌁', 12, 36, 24], ['nubi-sparse', 'Nubi sparse', '🌤️', 48, 80, 56],
    ['cielo-plumbeo', 'Cielo plumbeo', '☁️', 6, 30, 12], ['dopo-pioggia', 'Dopo la pioggia', '🌈', 45, 90, 81]]],
  ['Tramonto e sera', 'sunset', [
    ['ora-dorata', 'Ora dorata', '🟠', 65, 26, 13], ['tramonto-fuoco', 'Tramonto di fuoco', '🔥', 55, 17, 3],
    ['crepuscolo-viola', 'Crepuscolo viola', '🟣', 14, 35, 0], ['ora-blu', 'Ora blu', '🔷', 0, 24, 3],
    ['fluorescenza', 'Fluorescenza coralli', '🧬', 0, 20, 0], ['sera-attinica', 'Sera attinica', '🌊', 0, 15, 1],
    ['ultimo-chiarore', 'Ultimo chiarore', '🌆', 1, 7, 0], ['crepuscolo-marino', 'Crepuscolo marino', '⚓', 1, 14, 1]]],
  ['Notte', 'night', [
    ['luna-blu', 'Chiaro di luna blu', '🌌', 0, 8, 2], ['bioluminescenza', 'Bioluminescenza', '✨', 0, 3, 0],
    ['luna-argento', "Luna d'argento", '🌖', 0, 6, 5], ['notte-stellata', 'Notte stellata', '⭐', 0, 2, 1],
    ['luna-calante', 'Luna calante', '🌘', 0, 4, 1], ['notte-tropicale', 'Notte tropicale', '🌴', 0, 5, 0],
    ['luce-cortesia', 'Luce di cortesia', '🔦', 0, 6, 1], ['notte-fluo', 'Notte fluorescente', '🔮', 0, 5, 0],
    ['moonlight', 'Moonlight', '🌙', 0, 3, 0]]],
  ['Speciali', 'day', [
    ['solo-attinico', 'Solo attinico', '💠', 0, 100, 0], ['sps-boost', 'Boost SPS', '💎', 30, 100, 100],
    ['lps-soft', 'LPS morbido', '🪼', 12, 60, 30], ['vetrina', 'Vetrina', '🖼️', 54, 81, 90],
    ['luce-foto', 'Luce foto', '📷', 50, 70, 100], ['manutenzione', 'Manutenzione', '🧽', 28, 28, 70]]],
  // Colore base fisso + effetto luminoso (ESP) ripetuto per tutta la durata dello slot: [.., {name, intensity, speed}].
  ['Effetti', 'day', [
    ['fx-nuvole-lente', 'Nuvole lente', '☁️', 48, 80, 56, { name: 'clouds', intensity: 45, speed: 20 }],
    ['fx-nuvole-veloci', 'Nuvole veloci', '🌬️', 48, 80, 56, { name: 'clouds', intensity: 50, speed: 85 }],
    ['fx-pioggia', 'Pioggia', '🌧️', 9, 45, 23, { name: 'rain', intensity: 50, speed: 50 }],
    ['fx-fulmini', 'Fulmini', '⚡', 4, 35, 11, { name: 'lightning', intensity: 50, speed: 50 }],
    ['fx-temporale', 'Temporale', '⛈️', 3, 30, 6, { name: 'storm', intensity: 60, speed: 50 }],
    ['fx-riflessi', 'Riflessi', '〰️', 36, 90, 81, { name: 'ripple', intensity: 35, speed: 50 }],
    ['fx-nebbia', 'Nebbia', '🌫️', 12, 36, 24, { name: 'fog', intensity: 40, speed: 30 }]]]
];
EXTRA.forEach(([group, band, rows]) => rows.forEach(([id, label, emoji, A, B, W, fx]) =>
  ASSETS.push({ id, label, emoji, band, group, color: { A, B, W }, hold: band === 'night', ...(fx && { fx }) })));

// Notte standard dei preset: Moonlight con fade temporizzato (entrata 30', uscita 30' = rampa d'alba).
ASSETS.push({ id: 'moonlight-sfumata', label: 'Moonlight (sfumata)', emoji: '🌙', band: 'night', group: 'Notte',
  color: { A: 0, B: 3, W: 0 }, fade: { I: 30, O: 30 } });

// Slot ritoccato a mano: il colore sta nello slot (selection[i].color), non nell'asset.
ASSETS.push({ id: 'custom', label: 'Custom', emoji: '🎨', band: 'day', custom: true });

// Colore fisso di ogni asset di tabella (per i dinamici e' il fallback: la colonna live si risolve all'invio).
ASSETS.forEach((a) => { if (!a.color && !a.off && !a.custom) a.color = { ...SCHEDULE[a.band][a.condition] }; });


// --- Preset: orari e asset di ogni fascia ---
function defTimes() {
  const t = {}; FASCE.forEach(f => { t[f.key] = f.defTime; }); return t;
}
function presetSel(sfx) {
  const s = {}; FASCE.filter(f => f.key !== 'notturna').forEach(f => { s[f.key] = f.key === 'notte' ? 'spento' : f.key + sfx; }); return s;
}
const PRESETS = [
  { id: 'intermedia',   name: 'Barriera intermedia',   emoji: '🪸', sel: presetSel(''),          times: defTimes() },
  { id: 'profonda',     name: 'Barriera profonda',     emoji: '🐚', sel: presetSel('-nuvoloso'), times: defTimes() },
  // Preset storici di xaqua-web, riespressi in asset fissi (6 fasce, niente "sera").
  { id: 'soleggiata', name: 'Giornata soleggiata', emoji: '☀️',
    sel: { alba: 'alba', mattina: 'mattina', picco: 'picco', pomeriggio: 'pomeriggio', tramonto: 'tramonto', notte: 'novilunio' },
    times: { alba: '07:30', mattina: '09:00', picco: '12:30', pomeriggio: '16:30', tramonto: '19:00', notte: '22:00' } },
  { id: 'nuvolosa', name: 'Giornata nuvolosa', emoji: '⛅',
    sel: { alba: 'alba-nuvoloso', mattina: 'mattina-nuvoloso', picco: 'picco-nuvoloso', pomeriggio: 'pomeriggio-nuvoloso', tramonto: 'tramonto-nuvoloso', notte: 'novilunio' },
    times: { alba: '08:00', mattina: '09:30', picco: '12:00', pomeriggio: '16:00', tramonto: '18:30', notte: '21:30' } },
  { id: 'plenilunio', name: 'Notte di plenilunio', emoji: '🌕',
    sel: { alba: 'alba', mattina: 'mattina', picco: 'picco', pomeriggio: 'pomeriggio-nuvoloso', tramonto: 'tramonto', notte: 'plenilunio' },
    times: { alba: '07:30', mattina: '09:00', picco: '12:30', pomeriggio: '16:30', tramonto: '19:30', notte: '22:30' } },
  { id: 'molli', name: 'Coralli molli (bio)', emoji: '🐠',
    sel: { alba: 'alba', mattina: 'mattina', picco: 'picco', pomeriggio: 'pomeriggio', tramonto: 'tramonto', notte: 'spento' },
    times: { alba: '07:30', mattina: '09:00', picco: '11:30', pomeriggio: '16:00', tramonto: '19:00', notte: '20:00' } }
];

// Preset EXTRA (sotto categoria): 8 fasce, Notte = luce lunare, Notte fonda = buio.
const FASCIA_KEYS = ['alba', 'mattina', 'picco', 'pomeriggio', 'tramonto', 'sera', 'notturna', 'notte'];
const EXTRA_PRESETS = [
  ['Barriera', [
    ['reef-sps', 'Reef SPS intenso', '💎', 'aurora-rosa 08:00 alba-tropicale 09:00 sps-boost 11:00 mezzogiorno-reef 15:00 ora-dorata 18:30 fluorescenza 19:30 luna-blu 20:30 spento 23:00'],
    ['reef-lps', 'Reef LPS morbido', '🪼', 'prima-luce 09:00 alba-attinica 10:00 lps-soft 12:00 giorno-velato 16:00 crepuscolo-viola 19:00 sera-attinica 20:00 bioluminescenza 21:00 spento 23:30'],
    ['reef-misto', 'Reef misto', '🐠', 'alba-dorata 08:30 mattina 09:30 mezzogiorno-reef 11:30 pomeriggio 16:00 tramonto 19:00 ora-blu 20:00 luna-argento 21:30 spento 00:00']]],
  ['Laguna e mangrovie', [
    ['laguna', 'Laguna turchese', '🏖️', 'alba-tropicale 07:30 cielo-terso 09:00 laguna 11:30 banco-sabbia 15:00 tramonto-fuoco 18:30 crepuscolo-marino 19:30 notte-tropicale 21:00 spento 23:30'],
    ['mangrovie', 'Mangrovie', '🌿', 'alba-nebbiosa 08:00 luce-filtrata 09:30 giorno-velato 12:00 luce-filtrata 15:30 ora-dorata 18:00 ultimo-chiarore 19:00 luna-calante 20:30 spento 23:00'],
    ['parete-profonda', 'Parete profonda', '🐋', 'prima-luce 09:30 alba-attinica 10:30 acqua-profonda 11:30 crepuscolo-marino 16:00 ora-blu 18:00 sera-attinica 19:00 bioluminescenza 20:00 spento 22:00']]],
  ['Meteo', [
    ['temporale', 'Giornata di temporale', '⛈️', 'alba-nebbiosa 08:30 nubi-sparse 10:00 cielo-plumbeo 12:30 temporale-lontano 15:00 dopo-pioggia 17:30 crepuscolo-viola 19:00 notte-stellata 20:30 spento 23:00'],
    ['nebbia', 'Mattina di nebbia', '🌫️', 'alba-nebbiosa 08:00 foschia 09:30 nubi-sparse 12:00 cielo-terso 15:00 ora-dorata 18:30 ora-blu 19:30 luna-argento 21:00 spento 23:30']]],
  ['Notte e vista', [
    ['serata-fluo', 'Serata fluorescente', '🧬', 'alba-attinica 10:00 alba-tropicale 11:00 mezzogiorno-reef 13:00 pomeriggio 17:00 crepuscolo-viola 19:00 fluorescenza 20:00 notte-fluo 22:00 spento 00:30'],
    ['luna-piena', 'Notte di luna piena', '🌕', 'aurora-rosa 08:00 mattina 09:30 picco 12:00 pomeriggio 16:30 tramonto-fuoco 19:00 ultimo-chiarore 20:00 luna-argento 21:00 fonda-plenilunio 01:00'],
    ['vetrina', 'Vetrina ospiti', '🖼️', 'alba-dorata 09:00 cielo-terso 10:00 mezzogiorno-reef 12:00 vetrina 17:00 ora-dorata 20:00 crepuscolo-viola 21:00 luce-cortesia 22:00 spento 00:00']]]
];
EXTRA_PRESETS.forEach(([group, rows]) => rows.forEach(([id, name, emoji, spec]) => {
  const t = spec.split(' '), sel = {}, times = {};
  FASCIA_KEYS.forEach((k, i) => { sel[k] = t[i * 2]; times[k] = t[i * 2 + 1]; });
  PRESETS.push({ id, name, emoji, group, sel, times });
}));

// Tutti i preset: dopo il tramonto una sola notte, Moonlight sfumata alle 22:00 (o un'ora dopo il tramonto se tardi).
PRESETS.forEach((p) => {
  if (!p.times.tramonto) return;
  ['sera', 'notturna', 'notte'].forEach((k) => { delete p.sel[k]; delete p.times[k]; });
  const [h, m] = p.times.tramonto.split(':').map(Number), t = Math.max(22 * 60, h * 60 + m + 60) % 1440;
  p.sel.notte = 'moonlight-sfumata';
  p.times.notte = String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
});

// Giornata tropicale casuale (ciclo convettivo): il dado gira QUI, alla generazione; il
// risultato è una normale lista di asset fissi. La notte prende la fase lunare di oggi.
// Reef: 55% acquazzone pomeridiano. Atoll: 40% rovescio all'alba. Jitter ±20', snap 5'.
const MOON_ASSET = { moonless: 'novilunio', crescent: 'crescente', half: 'mezzaluna', full: 'plenilunio' };
function generateTropicalDay(variant = 'reef', now = new Date()) {
  const { calculateMoonPhase, moonPhaseToWeatherColumn } = require('./moonHelper');
  const snap = (h, m, fwdOnly) => {
    const off = fwdOnly ? Math.floor(Math.random() * 20) : Math.floor((Math.random() - 0.5) * 40);
    const t = Math.round((h * 60 + m + off) / 5) * 5;
    return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };
  const atoll = variant === 'atoll';
  const rainy = Math.random() < (atoll ? 0.40 : 0.55);
  const sel = { alba: 'alba', mattina: 'mattina', picco: 'picco', pomeriggio: 'pomeriggio', tramonto: 'tramonto',
    notte: MOON_ASSET[moonPhaseToWeatherColumn(calculateMoonPhase(now))] || 'novilunio' };
  if (rainy && atoll) Object.assign(sel, { alba: 'alba-piovoso', mattina: 'mattina-nuvoloso' });
  if (rainy && !atoll) Object.assign(sel, { picco: 'picco-nuvoloso', pomeriggio: 'pomeriggio-piovoso' });
  const times = { alba: snap(7, 30), mattina: snap(9, 0), picco: snap(12, 30), pomeriggio: snap(16, 30), tramonto: snap(19, 0), notte: snap(22, 0, true) };
  return {
    selection: Object.keys(sel).map(k => ({ fascia: k, modelId: sel[k], time: times[k] })),
    label: `${rainy ? 'Piovosa' : 'Soleggiata'} ${atoll ? '(Atollo)' : '(Barriera)'}`
  };
}

const ZERO = { Amber: 0, Blue: 0, White: 0 };

function assetById(id) { return ASSETS.find(a => a.id === id) || null; }
function clamp100(v) { return Math.max(0, Math.min(100, Math.round(v))); }

// Selezioni salvate col vecchio modello (sereno/nuvoloso/off/auto/effetti, colore dedotto
// dall'ORA): convertite nell'asset che davano a quell'ora, cosi' nulla cambia colore.
const LEGACY_COND = { nuvoloso: '-nuvoloso', piovoso: '-piovoso', acquazzone: '-piovoso' };
const LEGACY_NIGHT = { mezzaluna: 'mezzaluna', plenilunio: 'plenilunio', stellata: 'mezzaluna' };
const BAND_ASSET = { sunrise: 'alba', morning: 'mattina', day: 'picco', afternoon: 'pomeriggio', sunset: 'tramonto', evening: 'sera' };
function normalizeModelId(modelId, time) {
  if (assetById(modelId)) return modelId;
  if (modelId === 'off') return 'spento';
  const band = bandForTime(time);
  if (band === 'night') return LEGACY_NIGHT[modelId] || 'novilunio';
  if (band === 'latenight') return LEGACY_NIGHT[modelId] ? 'fonda-' + LEGACY_NIGHT[modelId] : 'spento';
  return (BAND_ASSET[band] || 'picco') + (LEGACY_COND[modelId] || '');
}
const pct = v => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const FX_NAMES = ['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog'];
function cleanColor(c) {
  c = c && typeof c === 'object' ? c : {};
  // Vecchi salvataggi con Power (P): intensita' fusa nei canali.
  const k = c.P == null ? 1 : pct(c.P) / 100;
  const out = { A: pct(c.A * k), B: pct(c.B * k), W: pct(c.W * k) };
  // F fade si/no (assente = tiene solo a fine giornata); T temporizzata: I/O minuti di rampa in entrata/uscita.
  if (typeof c.F === 'boolean') out.F = c.F;
  if (typeof c.T === 'boolean') out.T = c.T;
  for (const k of ['I', 'O']) if (c[k] != null) out[k] = Math.max(0, Math.min(1440, Math.round(Number(c[k]) || 0)));
  // X effetto (nome noto, altrimenti nessuno) con XI intensità e XS velocità 0..100.
  if (FX_NAMES.includes(c.X)) Object.assign(out, { X: c.X, XI: pct(c.XI ?? 50), XS: pct(c.XS ?? 50) });
  return out;
}
function normalizeSelection(selection) {
  return (Array.isArray(selection) ? selection : []).filter(s => s && typeof s === 'object')
    .map(s => {
      const out = { ...s, modelId: normalizeModelId(s.modelId, s.time) };
      if (out.modelId === 'custom') out.color = cleanColor(s.color); else delete out.color;
      return out;
    });
}

function timeToSec(hhmm) { const [h, m] = String(hhmm).split(':').map(Number); return (h * 3600) + (m * 60); }
function secToTime(sec) {
  sec = ((Math.round(sec) % 86400) + 86400) % 86400;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}`;
}

/** Colore fisso di un asset (i dinamici prendono la colonna live). NON dipende dall'ora. */
function resolveColor(asset, live = {}) {
  if (!asset || asset.off) return { ...ZERO };
  const cond = asset.dynamic && live[asset.dynamic];
  const c = cond ? SCHEDULE[asset.band][cond] : asset.color;
  return c ? { Amber: c.A, Blue: c.B, White: c.W } : { ...ZERO };
}

/**
 * Compone gli slot in una ColorTransitionList.
 * @param {Array} selection [{ fascia, modelId (id asset), time:'HH:MM' }]
 * @param {object} live { weather, moon } per gli asset dinamici (vedi liveConditions)
 */
function composeSchedule(selection, live = {}) {
  if (!Array.isArray(selection) || !selection.length) return { Period: 86400, Steps: 0, ColorTransitionList: [] };
  const points = normalizeSelection(selection).map(s => {
    const asset = assetById(s.modelId);
    const color = asset.custom ? resolveColor({ color: s.color }) : resolveColor(asset, live);
    // hold: true = tiene, false = sfuma, null = sfuma salvo l'ultimo slot (che tiene fino al mattino).
    const c = s.color || {};
    // asset.fade = fade temporizzato fisso dell'asset (come un custom con F e T accesi)
    const custom = !!asset.custom, af = !custom && asset.fade, timed = (custom && c.F === true && c.T === true) || !!af;
    const hold = custom ? (typeof c.F === 'boolean' ? !c.F : null) : af ? false : (asset.hold ? true : null);
    const fin = af ? af.I : c.I, fout = af ? af.O : c.O;
    const fx = custom ? (c.X ? { name: c.X, intensity: c.XI, speed: c.XS } : null) : asset.fx || null;
    return { sec: timeToSec(s.time || '12:00'), color, hold, fx, explicit: (custom && typeof c.F === 'boolean') || !!af,
      inSec: timed ? (fin || 0) * 60 : 0, outSec: timed ? (fout || 0) * 60 : null };
  });
  return pointsToSchedule(points);
}

// Ogni slot = [rampa in entrata] + colore fermo + [rampa in uscita]. Tra due slot c'e' UNA rampa
// A->B da (fine A - uscita A) a (inizio B + entrata B); senza rampa il firmware salta di colpo.
const DAWN_SEC = 30 * 60;  // rampa d'alba di default (uscita dello slot notturno)
function pointsToSchedule(points) {
  const sorted = [...points].sort((a, b) => a.sec - b.sec);
  const n = sorted.length;
  const dur = sorted.map((p, i) => { const d = sorted[(i + 1) % n].sec - p.sec; return d <= 0 ? d + 86400 : d; });
  const inS = sorted.map((p, i) => Math.min(p.inSec || 0, dur[i]));
  const outS = sorted.map((p, i) => {
    const nxt = sorted[(i + 1) % n], room = dur[i] - inS[i];
    if (p.outSec != null) return Math.min(p.outSec, room);
    // Notte -> giorno: tieni il colore notturno e sali verso l'alba negli ultimi DAWN_SEC prima dello slot
    // del mattino (niente salto). Fade spento esplicito = salto netto. Notte -> notte: rampa su tutto lo slot.
    const holds = p.hold === true || (i === n - 1 && p.hold !== false);
    if (!holds) return room;
    if (p.explicit) return 0;
    return nxt.hold ? room : Math.min(DAWN_SEC, room);
  });
  const c100 = (c) => ({ Amber: clamp100(c.Amber), Blue: clamp100(c.Blue), White: clamp100(c.White) });
  const list = [];
  const push = (start, len, from, to, fx) => {
    if (len <= 0) return;
    const ct = { From: c100(from), To: c100(to), DeltaSeconds: len, Time: secToTime(start) };
    if (fx) ct.Effect = { ...fx };
    list.push(ct);
  };
  for (let i = 0; i < n; i++) {
    const p = sorted[i], nxt = sorted[(i + 1) % n], end = p.sec + dur[i];
    push(p.sec + inS[i], dur[i] - inS[i] - outS[i], p.color, p.color, p.fx);
    // Effetto dello slot in cui la rampa parte: senza uscita parte all'inizio dello slot dopo.
    push(end - outS[i], outS[i] + inS[(i + 1) % n], p.color, nxt.color, outS[i] > 0 ? p.fx : nxt.fx);
  }
  return { Period: 86400, Steps: list.length, ColorTransitionList: list };
}

// Tipi dinamici presenti nella selection (es. ['weather', 'moon']); [] = giornata statica.
function dynamicKinds(selection) {
  const kinds = normalizeSelection(selection).map(s => (assetById(s.modelId) || {}).dynamic).filter(Boolean);
  return [...new Set(kinds)];
}

// Condizioni reali per gli asset dinamici della selection. Meteo solo se serve e se città +
// apiKey sono configurate; su errore resta il fallback dell'asset (sereno), con un warn in /logs.
async function liveConditions(selection, cfg, now = new Date()) {
  const kinds = dynamicKinds(selection);
  const live = {};
  if (kinds.includes('moon')) {
    const { calculateMoonPhase, moonPhaseToWeatherColumn } = require('./moonHelper');
    live.moon = moonPhaseToWeatherColumn(calculateMoonPhase(now));
  }
  const w = cfg && cfg.weather;
  if (kinds.includes('weather') && w && w.city && w.apiKey) {
    const { fetchCurrentWeather, weatherCodeToCondition } = require('./weatherService');
    try {
      live.weather = weatherCodeToCondition((await fetchCurrentWeather(w.city, w.apiKey)).weather[0].id);
    } catch (e) {
      require('./logger').warn('slotModels', 'meteo reale non disponibile, uso sereno', { error: e.message });
    }
  }
  return live;
}

function defaultSelection() {
  const p = PRESETS.find(x => x.id === 'intermedia');
  return FASCE.filter(f => p.sel[f.key]).map(f => ({ fascia: f.key, modelId: p.sel[f.key], time: p.times[f.key] || f.defTime }));
}

module.exports = {
  FASCE, ASSETS, PRESETS,
  resolveColor, composeSchedule, defaultSelection, normalizeSelection, generateTropicalDay,
  assetById, dynamicKinds, liveConditions
};

},
"axios": function (module, exports, require) {
module.exports = { get: (url) => fetch(url).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((data) => ({ data })) };
},
"logger": function (module, exports, require) {
module.exports = { info() {}, warn: (...a) => console.warn(...a), error: (...a) => console.error(...a) };
}
}, cache = {};
function req(name) {
  const k = name.replace(/^\.\//, '').replace(/\.js$/, '');
  if (!cache[k]) { if (!defs[k]) throw new Error('modulo non incluso: ' + name); const m = cache[k] = { exports: {} }; defs[k](m, m.exports, req); }
  return cache[k].exports;
}
const sm = req('slotModels'), ws = req('weatherService');
window.XA = {
  composeSchedule: sm.composeSchedule, normalizeSelection: sm.normalizeSelection, generateTropicalDay: sm.generateTropicalDay,
  defaultSelection: sm.defaultSelection, liveConditions: sm.liveConditions,
  expectedAt: req('oscilloscopeHelper').expectedAt, fetchCurrentWeather: ws.fetchCurrentWeather, weatherCodeToCondition: ws.weatherCodeToCondition
};
})();
