'use strict';
// Livello dati dell'interfaccia xaqua-web quando gira sulla pagina dell'ESP (nessun server Node):
// intercetta fetch('/api/...') e lo traduce in chiamate all'API dell'ESP (stessa origine) o in calcoli locali.
// Le pagine e i loro JS restano quelli di xaqua-web.
(function (root) {
  const DAYS_MAX = 3800;           // limite di /api/days sull'ESP
  const HIST_EVERY_MS = 10 * 60 * 1000, HIST_MAX = 432;
  const EFFECTS = ['clouds', 'rain', 'lightning', 'storm', 'ripple', 'fog'];
  const num = (v) => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
  const toColor = (c) => ({ Amber: Math.round(c.A || 0), Blue: Math.round(c.B || 0), White: Math.round(c.W || 0) });
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

  // Spenta = colore manuale senza luce (come fa POST /api/power con on=false).
  const lampOffOf = (st) => { const o = st.out || {}; return st.mode === 'MANUAL' && !(o.A > 0 || o.B > 0 || o.W > 0); };

  function statusOf(st) {
    const fan = st.fan || {};
    return {
      Temperature: num(st.temp), FanSpeed: fan.rpm >= 0 ? fan.rpm : null, FanPct: fan.pct >= 0 ? fan.pct : null,
      thermal: st.thermal || null, effect: st.effect || null, cooling: st.cooling || null, fan: st.fan || null,
      fw: st.fw, mode: st.mode, uptime: st.uptime, rssi: st.rssi, resetReason: st.reset_reason,
      manualLeftS: st.manual_left_s, schedule: st.schedule || null, time: st.time || null, timeOk: !!st.time_ok
    };
  }

  const LEVEL_RANK = { debug: 0, info: 1, warn: 2, error: 3 };
  const levelOf = (t) => /errore|fallit|guasto|panic|brownout|watchdog|perso/i.test(t) ? 'error'
    : /failsafe|sicurezza|troppo|rollback|scartat|termic/i.test(t) ? 'warn' : 'info';
  function stamp(m, now) {
    const d = new Date(new Date(now).getFullYear(), +m[2] - 1, +m[1], +m[3], +m[4], +m[5]);
    if (d.getTime() > now + 864e5) d.setFullYear(d.getFullYear() - 1);
    return d.getTime();
  }
  // Le righe dell'ESP portano "GG/MM HH:MM:SS " davanti; senza, ereditano l'ora della riga prima.
  function mapLogs(lines, level, now) {
    const first = lines.map((l) => /^(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) /.exec(l.t)).find(Boolean);
    let ts = now, out = [];
    if (first) ts = stamp(first, now);
    for (const l of lines) {
      const m = /^(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) (.*)$/.exec(l.t);
      let msg = l.t;
      if (m) {
        ts = stamp(m, now); msg = m[6];
      }
      out.push({ ts, level: levelOf(msg), tag: 'esp', msg });
    }
    const min = LEVEL_RANK[level] || 0;
    return out.filter((e) => LEVEL_RANK[e.level] >= min);
  }

  function createShim(env) {
    const { XA, store, host } = env;
    const now = env.now || (() => Date.now());
    let chain = Promise.resolve(), cache = null, schedCache = null;
    // L'ESP ha un solo thread HTTP: una richiesta alla volta.
    const call = (method, path, body) => {
      const task = () => env.esp(method, path, body);
      const next = chain.then(task, task);
      chain = next.catch(() => {});
      return next;
    };
    const send = (method, path, body) => { cache = null; schedCache = null; return call(method, path, body); };
    // Più pagine/poll chiedono lo stato insieme: una lettura vale per 4 s.
    const getState = (fresh) => {
      if (!fresh && cache && now() - cache.at < 4000) return cache.p;
      const p = call('GET', '/api/state').then((st) => { noteSample(st); return st; });
      cache = { at: now(), p };
      p.catch(() => { if (cache && cache.p === p) cache = null; });
      return p;
    };

    // Storico temperatura/ventola/luci: l'ESP non ne tiene, lo accumula questo browser.
    function noteSample(st) {
      const h = store.get('hist', []), last = h[h.length - 1];
      if (last && now() - last.at < HIST_EVERY_MS) return;
      h.push({ at: now(), tempC: num(st.temp), fan: st.fan && st.fan.rpm >= 0 ? st.fan.rpm : null, color: toColor(st.out || {}), mode: st.mode, effect: st.effect || null });
      store.set('hist', h.slice(-HIST_MAX));
    }
    function history() {
      const samples = store.get('hist', []);
      const range = (k) => { const v = samples.map((s) => s[k]).filter(Number.isFinite); return v.length ? { min: Math.min(...v), max: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length } : null; };
      const th = { alertThreshold: 55, protection: { active: false, lockout: false, since: null, cycles24h: 0 } };
      if (!samples.length) return { samples, ...th };
      return { samples, ...th, stats: { temperature: range('tempC'), fan: range('fan'), sampleCount: samples.length, spanMinutes: Math.round((now() - samples[0].at) / 60000) } };
    }

    // Giornate salvate + ultima selezione dell'editor stanno nello stesso documento di /api/days.
    const loadDays = async () => { const d = await call('GET', '/api/days'); return { days: Array.isArray(d && d.days) ? d.days : [], reel: d && d.reel }; };
    async function saveDays(doc) {
      const body = JSON.stringify({ days: doc.days, ...(doc.reel && { reel: doc.reel }) });
      if (body.length > DAYS_MAX) throw new HttpError(400, 'Spazio esaurito sull\'ESP (max ~3,8 KB tra giornate salvate e ultima selezione): elimina una giornata');
      await send('POST', '/api/days', JSON.parse(body));
    }

    const weatherCfg = () => ({ weather: { city: store.get('city', 'Roma'), apiKey: store.get('apiKey', '') } });

    const home = async (fresh) => {
      try {
        const st = await getState(fresh);
        return { status: statusOf(st), color: toColor(st.out || {}), time: st.time || null, at: now(), ip: host, lampOff: lampOffOf(st) };
      } catch (e) {
        return { status: null, color: null, time: null, at: now(), ip: host, lampOff: false };
      }
    };

    async function compose(body) {
      const selection = XA.normalizeSelection(body.selection);
      if (!selection.length) return { ok: false, error: 'Selezione vuota' };
      const live = await XA.liveConditions(selection, weatherCfg());
      const schedule = XA.composeSchedule(selection, live);
      if (!schedule.ColorTransitionList.length) return { ok: false, error: 'Composizione vuota' };
      const st = await getState(true);
      await send('POST', '/api/schedule', { ColorTransitionList: schedule.ColorTransitionList });
      // Applicare una giornata annulla il colore manuale.
      if (st.mode === 'MANUAL') await send('POST', '/api/auto', {});
      const out = { ok: true, steps: schedule.Steps, selection };
      try { const doc = await loadDays(); doc.reel = { selection }; await saveDays(doc); }
      catch (e) { out.warning = 'Giornata applicata, ma la selezione non e\' stata salvata: ' + e.message; }
      return out;
    }

    async function postDayPreset({ name, fasce }) {
      if (!name || typeof name !== 'string') return { ok: false, error: 'Nome mancante' };
      if (!Array.isArray(fasce) || fasce.length < 2) return { ok: false, error: 'Minimo 2 fasce' };
      const reTime = /^([01]\d|2[0-3]):([0-5]\d)$/, clean = [];
      for (const f of fasce) {
        if (!f || !reTime.test(f.time) || !f.modelId) return { ok: false, error: 'Fascia non valida' };
        const [norm] = XA.normalizeSelection([{ modelId: String(f.modelId), time: f.time, color: f.color }]);
        const fascia = { label: String(f.label || '').slice(0, 24), time: f.time, modelId: norm.modelId };
        if (norm.color) fascia.color = norm.color;
        clean.push(fascia);
      }
      if (new Set(clean.map((f) => f.time)).size !== clean.length) return { ok: false, error: 'Orari duplicati' };
      const id = 'dp-' + now().toString(36), doc = await loadDays();
      doc.days.push({ id, name: name.slice(0, 40), fasce: clean });
      await saveDays(doc);
      return { ok: true, id };
    }

    async function oscSample(tol) {
      const st = await getState(), m = /(\d{2}):(\d{2}):(\d{2})/.exec(st.time || '');
      if (!m) throw new HttpError(500, 'Impossibile leggere l\'ora della lampada');
      if (!schedCache || now() - schedCache.at > 60000) schedCache = { at: now(), list: (await call('GET', '/api/schedule')).ColorTransitionList || [] };
      const e = XA.expectedAt(schedCache.list, +m[1] * 3600 + +m[2] * 60 + +m[3]);
      const cur = toColor(st.out || {});
      const expected = e && { Amber: Math.round(e.Amber), Blue: Math.round(e.Blue), White: Math.round(e.White) };
      const deviation = expected ? Math.max(...['Amber', 'Blue', 'White'].map((k) => Math.abs(cur[k] - expected[k]))) : 0;
      const L = (c) => ({ A: c.Amber, B: c.Blue, W: c.White });
      return { lampTime: st.time, current: L(cur), expected: expected && L(expected), deviation, ok: !expected || deviation <= tol };
    }

    async function weatherTest() {
      const { city, apiKey } = weatherCfg().weather;
      if (!apiKey) return { ok: false, error: 'API key non impostata (Impostazioni)' };
      try {
        const ow = await XA.fetchCurrentWeather(city, apiKey), code = ow.weather && ow.weather[0] && ow.weather[0].id;
        return {
          ok: true, query: city, resolved: ow.name + (ow.sys && ow.sys.country ? ', ' + ow.sys.country : ''),
          condition: XA.weatherCodeToCondition(code), desc: ow.weather && ow.weather[0] && ow.weather[0].description,
          tempC: ow.main && typeof ow.main.temp === 'number' ? Math.round(ow.main.temp - 273.15) : null
        };
      } catch (e) { return { ok: false, error: e.message }; }
    }

    // Ritorna il JSON della risposta; lancia HttpError per gli stati d'errore.
    async function handle(method, url, body) {
      const u = new URL(url, 'http://x'), p = u.pathname, q = u.searchParams;
      body = body || {};
      const is = (m, path) => method === m && p === path;

      if (is('GET', '/api/ping')) {
        try { await getState(); return { online: true, at: now(), error: null }; }
        catch (e) { return { online: false, at: null, error: e.message }; }
      }
      if (is('GET', '/api/home')) return home(q.has('fresh'));
      if (is('GET', '/api/lampinfo') || is('GET', '/api/status')) return home(true);
      if (is('GET', '/api/color')) return toColor((await getState()).out || {});
      if (is('POST', '/api/color')) {
        await send('POST', '/api/color', { A: clampInt(body.Amber, 0, 100), B: clampInt(body.Blue, 0, 100), W: clampInt(body.White, 0, 100) });
        return { ok: true };
      }
      if (is('POST', '/api/color/auto')) { await send('POST', '/api/auto', {}); return { ok: true }; }
      if (is('POST', '/api/effect')) {
        if (!EFFECTS.includes(body.name)) throw new HttpError(400, 'effetto sconosciuto');
        const pct = (v) => Number.isFinite(Number(v)) ? clampInt(v, 0, 100) : 50;
        return send('POST', '/api/effect', { name: body.name, intensity: pct(body.intensity), speed: pct(body.speed), duration_s: clampInt(body.durationMin, 0, 10080) * 60 });
      }
      if (is('POST', '/api/effect/stop')) { await send('POST', '/api/effect/stop', {}); return { ok: true }; }
      if (is('POST', '/api/fan')) {
        const out = {};
        if (body.mode !== undefined) {
          if (body.mode !== 'auto' && body.mode !== 'margin') throw new HttpError(400, 'modo ventola non valido (auto|margin)');
          out.mode = body.mode;
        }
        if (body.margin !== undefined) {
          const m = Number(body.margin);
          if (!Number.isInteger(m) || m < 0 || m > 60) throw new HttpError(400, 'margine ventola non valido (0-60)');
          out.margin = m;
        }
        if (!Object.keys(out).length) throw new HttpError(400, 'serve mode e/o margin');
        return send('POST', '/api/fan', out);
      }
      if (is('POST', '/api/thermal/unlock')) return send('POST', '/api/thermal/unlock', {});
      if (is('GET', '/api/power')) return { lampOff: lampOffOf(await getState()) };
      if (is('POST', '/api/power')) {
        if (body.on) await send('POST', '/api/auto', {});
        else await send('POST', '/api/color', { A: 0, B: 0, W: 0, hold_min: 0 });
        return { ok: true, lampOff: !body.on };
      }
      if (is('GET', '/api/lampstatus/history')) return history();

      if (is('GET', '/api/schedule/reels')) {
        const { reel } = await loadDays();
        let sel = reel && Array.isArray(reel.selection) && reel.selection.length ? reel.selection : null;
        // Prima di salvare una selezione: giornata inviata dalla vecchia interfaccia semplificata ({slots:[{t,id}]}).
        if (!sel) { try { const src = await call('GET', '/api/schedule?src=1'); if (Array.isArray(src.slots)) sel = src.slots.map((x) => ({ modelId: x.id, time: x.t })); } catch (e) { /* default */ } }
        return { selection: XA.normalizeSelection(sel && sel.length ? sel : XA.defaultSelection()), lastApply: null };
      }
      if (is('POST', '/api/schedule/compose')) return compose(body);
      if (method === 'GET' && p.startsWith('/api/schedule/tropical/')) {
        const gen = XA.generateTropicalDay(p.endsWith('/atoll') ? 'atoll' : 'reef');
        return { ok: true, selection: gen.selection, label: gen.label };
      }
      if (is('GET', '/api/schedule/daypresets')) {
        const { days } = await loadDays();
        return { presets: days.map((d) => ({ ...d, fasce: XA.normalizeSelection(d.fasce) })) };
      }
      if (is('POST', '/api/schedule/daypresets')) return postDayPreset(body);
      if (method === 'DELETE' && p.startsWith('/api/schedule/daypresets/')) {
        const id = decodeURIComponent(p.slice('/api/schedule/daypresets/'.length)), doc = await loadDays();
        doc.days = doc.days.filter((d) => d.id !== id);
        await saveDays(doc);
        return { ok: true };
      }

      if (is('GET', '/api/settings')) {
        let powerScale = 100, uiUrl = '', fanTarget;
        try { const cfg = await call('GET', '/api/config'); powerScale = Math.round(cfg.masterPower); uiUrl = cfg.ui_url || ''; } catch (e) { /* ESP giu': mostra 100 */ }
        try { const t = (await getState(true)).cooling; if (t && Number.isFinite(t.target)) fanTarget = Math.round(t.target); } catch (e) { /* senza valore la pagina nasconde il campo */ }
        return { device: { ip: host, uiUrl, timezone: store.get('tz', 'Europe/Rome') }, weather: { city: store.get('city', 'Roma'), apiKeySet: !!store.get('apiKey', '') }, powerScale, fanTarget };
      }
      if (is('POST', '/api/settings')) {
        if (body.device && body.device.timezone) store.set('tz', body.device.timezone);
        if (body.weather && body.weather.apiKey) store.set('apiKey', body.weather.apiKey);
        // L'ESP valida (http(s)://.../) e rifiuta con 400: l'errore arriva alla pagina.
        if (body.device && body.device.uiUrl) await send('POST', '/api/config', { ui_url: body.device.uiUrl });
        if (body.powerScale !== undefined) {
          const ps = Number(body.powerScale);
          await send('POST', '/api/config', { masterPower: Number.isFinite(ps) ? clampInt(ps, 0, 100) : 100 });
        }
        if (body.fanTarget !== undefined) {
          const t = Number(body.fanTarget);
          if (!Number.isInteger(t) || t < 30 || t > 45) throw new HttpError(400, 'temperatura obiettivo non valida (30-45)');
          await send('POST', '/api/fan', { target: t });
        }
        return { ok: true };
      }
      if (is('POST', '/api/settings/test-connection')) {
        try { await getState(true); return { ok: true, connected: true }; }
        catch (e) { return { ok: false, connected: false, error: e.message }; }
      }
      if (is('GET', '/api/weather/test')) return weatherTest();

      if (is('GET', '/api/logs')) {
        const since = store.get('logSince', 0), r = await call('GET', '/api/log?since=' + since);
        return { logs: mapLogs(r.lines || [], q.get('level') || '', now()) };
      }
      if (is('POST', '/api/logs/clear')) { store.set('logSince', (await call('GET', '/api/log?since=999999999')).seq); return { ok: true }; }
      if (is('GET', '/api/oscilloscope/sample')) return oscSample(Math.max(0, Math.min(100, parseInt(q.get('tol'), 10) || 8)));
      if (is('GET', '/api/wled/devices')) return { devices: [] };

      throw new HttpError(404, 'non disponibile sull\'ESP: ' + method + ' ' + p);
    }

    return { handle };
  }

  const api = { createShim, statusOf, lampOffOf, mapLogs, HttpError };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---- browser: installa il wrapper di fetch ----
  const nativeFetch = root.fetch.bind(root);
  const store = {
    get: (k, d) => { try { const v = root.localStorage.getItem('xaqua.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { root.localStorage.setItem('xaqua.' + k, JSON.stringify(v)); } catch (e) { /* quota */ } }
  };
  async function esp(method, path, body) {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await nativeFetch(path, { method, signal: ctrl.signal, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
      const text = await r.text();
      let j = null;
      try { j = text.trim() ? JSON.parse(text) : null; } catch (e) { throw new HttpError(502, 'risposta non JSON dall\'ESP'); }
      if (!r.ok) throw new HttpError(r.status, (j && j.error) || 'HTTP ' + r.status);
      return j;
    } catch (e) {
      throw e instanceof HttpError ? e : new HttpError(502, e.name === 'AbortError' ? 'timeout' : (e.message || 'ESP non raggiungibile'));
    } finally { clearTimeout(timer); }
  }
  const shim = createShim({ esp, XA: root.XA, store, host: root.location.host });
  root.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    if (typeof url !== 'string' || !url.startsWith('/api')) return nativeFetch(input, init);
    const method = ((init && init.method) || 'GET').toUpperCase();
    let body; try { body = init && typeof init.body === 'string' ? JSON.parse(init.body) : undefined; } catch (e) { body = undefined; }
    const reply = (status, j) => new Response(JSON.stringify(j), { status, headers: { 'Content-Type': 'application/json' } });
    return shim.handle(method, url, body).then((j) => reply(200, j), (e) => reply(e.status || 500, { error: e.message }));
  };
  root.addEventListener('hashchange', () => root.location.reload());
})(typeof window !== 'undefined' ? window : globalThis);
