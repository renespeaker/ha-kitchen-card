/* ha-kitchen-card – erzeugt aus src/, nicht von Hand ändern */
(() => {
// Reine Logik ohne DOM: Geräte und Entitäten der Home-Connect-Integration finden, Zustände deuten, Texte bauen.

/** Rolle → [Domäne, translation_key …] der Home-Connect-Entitäten. */
const ROLES = {
  power: ['switch', 'power'],
  child_lock: ['switch', 'child_lock'],
  silence: ['switch', 'silence_on_demand'],
  state: ['sensor', 'operation_state'],
  door: ['sensor', 'door'],
  progress: ['sensor', 'program_progress'],
  finish: ['sensor', 'program_finish_time'],
  cavity: ['sensor', 'oven_current_cavity_temperature'],
  finished: ['sensor', 'program_finished', 'drying_process_finished'],
  salt: ['sensor', 'salt_nearly_empty', 'salt_lack', 'program_blocked_salt_lack'],
  rinse: ['sensor', 'rinse_aid_nearly_empty', 'rinse_aid_lack'],
  idos1: ['sensor', 'poor_i_dos_1_fill_level'],
  idos2: ['sensor', 'poor_i_dos_2_fill_level'],
  active_program: ['select', 'active_program'],
  selected_program: ['select', 'selected_program'],
  temperature: ['select', 'washer_temperature'],
  spin: ['select', 'spin_speed'],
  vario: ['select', 'vario_perfect'],
  drying_target: ['select', 'drying_target'],
  venting: ['select', 'venting_level'],
  pause: ['button', 'pause_program'],
  resume: ['button', 'resume_program'],
  stop: ['button', 'stop_program'],
  open_door: ['button', 'open_door'],
  alarm: ['number', 'alarm_clock'],
  finish_in: ['number', 'finish_in_relative'],
  light: ['light', 'internal_light'],
  remote_start: ['binary_sensor', 'remote_start'],
  remote_control: ['binary_sensor', 'remote_control'],
};

const KINDS = ['oven', 'dishwasher', 'cooktop', 'washer', 'dryer'];
const KIND_NAMES = { oven: 'Backofen', dishwasher: 'Geschirrspüler', cooktop: 'Kochfeld', washer: 'Waschmaschine', dryer: 'Trockner' };
const PROGRAM_PREFIX = { oven: 'cooking_oven_', dishwasher: 'dishcare_dishwasher_', washer: 'laundry_care_washer_program', dryer: 'laundry_care_dryer_program' };

/** Entitäten eines Geräts nach Rolle ordnen (über den translation_key aus der Entitäts-Registry). */
function mapRoles(entries) {
  const out = {};
  for (const [role, [domain, ...keys]] of Object.entries(ROLES)) {
    for (const key of keys) {
      const hit = entries.find((e) => e.entity_id.startsWith(`${domain}.`) && e.translation_key === key);
      if (hit) { out[role] = hit.entity_id; break; }
    }
  }
  return out;
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

/** Gerätetyp erraten: aus den Programmnamen, sonst aus Namen bzw. Modell. */
function guessKind(roles, states, device) {
  for (const sel of [roles.active_program, roles.selected_program]) {
    const opts = (states[sel] && states[sel].attributes && states[sel].attributes.options) || [];
    for (const [kind, pre] of Object.entries(PROGRAM_PREFIX)) if (opts.some((o) => String(o).startsWith(pre))) return kind;
  }
  if (roles.cavity) return 'oven';
  if (roles.salt || roles.rinse) return 'dishwasher';
  if (roles.idos1 || roles.spin || roles.temperature) return 'washer';
  if (roles.drying_target) return 'dryer';
  const n = norm(device && (device.name_by_user || device.name));
  if (/backofen|oven|herd/.test(n)) return 'oven';
  if (/spul|dishwasher/.test(n)) return 'dishwasher';
  if (/kochfeld|cooktop|hob/.test(n)) return 'cooktop';
  if (/wasch|washer/.test(n)) return 'washer';
  if (/trock|dryer/.test(n)) return 'dryer';
  return null;
}

/**
 * Geräte finden. config.devices darf je Typ einen Gerätenamen, eine device_id oder
 * { device, entities: { rolle: entity_id } } enthalten; sonst wird automatisch gesucht.
 */
function findDevices(hass, config = {}) {
  const reg = Object.values(hass.entities || {});
  const devices = hass.devices || {};
  const byDev = {};
  for (const e of reg) {
    if (e.platform !== 'home_connect' || !e.device_id) continue;
    (byDev[e.device_id] = byDev[e.device_id] || []).push(e);
  }
  const wanted = config.devices || {};
  const found = {};
  const used = new Set();
  const make = (kind, id, extra) => {
    const dev = devices[id] || {};
    const roles = { ...mapRoles(byDev[id] || []), ...((extra && extra.entities) || {}) };
    found[kind] = { kind, device_id: id, name: (extra && extra.name) || dev.name_by_user || dev.name || KIND_NAMES[kind], roles };
    used.add(id);
  };
  for (const kind of KINDS) {
    const w = wanted[kind];
    if (w === false) { found[kind] = false; continue; }
    if (!w) continue;
    const spec = typeof w === 'string' ? { device: w } : w;
    const ref = spec.device;
    const id = ref && (devices[ref] ? ref : Object.keys(devices).find((d) => norm(devices[d].name_by_user || devices[d].name) === norm(ref)));
    if (id) make(kind, id, spec);
    else if (spec.entities) found[kind] = { kind, device_id: null, name: spec.name || KIND_NAMES[kind], roles: { ...spec.entities } };
  }
  for (const id of Object.keys(byDev)) {
    if (used.has(id)) continue;
    const kind = guessKind(mapRoles(byDev[id]), hass.states || {}, devices[id]);
    if (kind && found[kind] === undefined) make(kind, id);
  }
  for (const k of KINDS) if (found[k] === false) delete found[k];
  return found;
}

// ---------- Zustände ----------

const RUN = ['run', 'pause', 'delayedstart', 'actionrequired', 'aborting'];
const st = (states, id) => (id && states[id]) || null;
const val = (states, id) => { const s = st(states, id); return s ? s.state : null; };
const live = (v) => v !== null && v !== 'unavailable' && v !== 'unknown';

/** Betriebszustand in Kurzform: aus, bereit, laeuft, pause, start (verzögert), fertig, fehler, offline. */
function phase(states, roles) {
  const op = val(states, roles.state);
  const pw = val(states, roles.power);
  if (op === 'unavailable' || (op === null && pw === 'unavailable')) return 'offline';
  if (op === 'run' || op === 'aborting') return 'laeuft';
  if (op === 'pause') return 'pause';
  if (op === 'delayedstart') return 'start';
  if (op === 'actionrequired') return 'aktion';
  if (op === 'finished') return 'fertig';
  if (op === 'error') return 'fehler';
  if (pw === 'off' || op === 'inactive') return 'aus';
  return 'bereit';
}
const PHASE_WORD = { offline: 'Offline', laeuft: 'Läuft', pause: 'Pause', start: 'Startet später', aktion: 'Bitte ansehen', fertig: 'Fertig', fehler: 'Fehler', aus: 'Aus', bereit: 'Bereit' };
const isActive = (p) => ['laeuft', 'pause', 'start', 'aktion'].includes(p);

function progress(states, roles) {
  const v = Number(val(states, roles.progress));
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
}

function finishTime(states, roles) {
  const v = val(states, roles.finish);
  if (!live(v)) return null;
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? null : t;
}

function minutesLeft(finish, now) {
  if (!finish) return null;
  return Math.max(0, Math.round((finish - now) / 60000));
}

const pad = (n) => String(n).padStart(2, '0');
function hhmm(d) {
  if (!d) return '';
  const t = d instanceof Date ? d : new Date(d);
  return `${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

/** „18 Min.“, „1 Std. 05 Min.“ */
function duration(min) {
  if (min === null || min === undefined) return '';
  if (min < 60) return `${min} Min.`;
  return `${Math.floor(min / 60)} Std. ${pad(min % 60)} Min.`;
}

/** Ereignis-Sensor (confirmed/off/present): ist der Hinweis gerade aktiv? */
const alertOn = (states, id) => ['present', 'confirmed'].includes(val(states, id));

/** Nachfüll- und Pflegehinweise eines Geräts. */
function refills(kind, states, roles) {
  const out = [];
  if (kind === 'dishwasher') {
    if (roles.salt) out.push({ key: 'salt', name: 'Salz', low: alertOn(states, roles.salt) });
    if (roles.rinse) out.push({ key: 'rinse', name: 'Klarspüler', low: alertOn(states, roles.rinse) });
  }
  if (kind === 'washer') {
    if (roles.idos1) out.push({ key: 'idos1', name: 'i-Dos 1', low: alertOn(states, roles.idos1) });
    if (roles.idos2) out.push({ key: 'idos2', name: 'i-Dos 2', low: alertOn(states, roles.idos2) });
  }
  return out;
}

/** Text, Zahl und Grundzustand für die Kopfzeile. */
function overview(devs, states, now) {
  const order = ['oven', 'cooktop', 'dishwasher', 'washer', 'dryer'];
  const list = order.filter((k) => devs[k]).map((k) => {
    const d = devs[k];
    const p = phase(states, d.roles);
    const fin = finishTime(states, d.roles);
    return { kind: k, name: d.name, phase: p, finish: isActive(p) ? fin : null, left: isActive(p) ? minutesLeft(fin, now) : null };
  });
  const runs = list.filter((x) => isActive(x.phase));
  const done = list.filter((x) => x.phase === 'fertig');
  const lows = order.filter((k) => devs[k]).flatMap((k) => refills(k, states, devs[k].roles).filter((r) => r.low).map((r) => r.name));
  let title;
  let level = 'calm';
  const lead = runs[0];
  if (lead) {
    level = lead.kind;
    const verb = lead.kind === 'oven' ? (lead.phase === 'pause' ? 'pausiert' : 'heizt') : lead.kind === 'cooktop' ? 'ist an' : PHASE_WORD[lead.phase].toLowerCase();
    title = `${lead.name} ${verb}${lead.left !== null && lead.kind !== 'cooktop' && lead.phase !== 'start' ? ` · noch ${duration(lead.left)}` : ''}`;
  } else if (done.length) {
    level = 'done';
    title = `${done.map((x) => x.name).join(' und ')} fertig`;
  } else {
    title = 'Alles aus';
  }
  const sub = [];
  for (const x of runs.slice(1)) sub.push(x.finish ? `${x.name} bis ${hhmm(x.finish)}` : `${x.name} ${PHASE_WORD[x.phase].toLowerCase()}`);
  if (lead) for (const x of done) sub.push(`${x.name} fertig`);
  const off = list.filter((x) => !isActive(x.phase) && x.phase !== 'fertig' && x.kind !== 'washer' && x.kind !== 'dryer');
  if (lead && off.length) sub.push(`${off.map((x) => x.name).join(', ')} aus`);
  if (lows.length) sub.push(`${lows.join(' und ')} nachfüllen`);
  const finishes = runs.filter((x) => x.finish).map((x) => ({ kind: x.kind, name: x.name, time: hhmm(x.finish) }));
  return { title, sub: sub.join(' · '), level, finishes, lows };
}

/** Programmschlüssel lesbar machen, falls Home Assistant keine Übersetzung liefert. */
function humanize(key) {
  let s = String(key || '');
  if (s.includes('_program_')) s = s.slice(s.lastIndexOf('_program_') + 9);
  else if (s.includes('_enum_type_')) s = s.slice(s.indexOf('_enum_type_') + 11).replace(/^(temperature|spin_speed|vario_perfect|drying_target|venting_level)_/, '');
  s = s.replace(/^(g_c_|r_p_m_)/, '').replace(/_/g, ' ');
  return s.replace(/^\w/, (c) => c.toUpperCase());
}

/** Sekunden bis zu einer Wunsch-Endzeit (heute oder morgen). */
function finishInSeconds(target, now) {
  if (!target) return 0;
  const [h, m] = String(target).split(':').map(Number);
  const t = new Date(now);
  t.setHours(h, m, 0, 0);
  if (t <= now) t.setDate(t.getDate() + 1);
  return Math.round((t - now) / 1000);
}

/** Endzeit um Schritte von 30 Minuten verschieben; null = so schnell wie möglich. */
function stepFinish(current, dir, now) {
  const base = current ? (() => { const [h, m] = current.split(':').map(Number); return h * 60 + m; })() : Math.ceil((now.getHours() * 60 + now.getMinutes() + 60) / 30) * 30 - (dir > 0 ? 30 : 0);
  if (!current && dir < 0) return null;
  let v = base + dir * 30;
  v = ((v % 1440) + 1440) % 1440;
  return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`;
}

/** Wecker: Sekunden als „m:ss“ bzw. „h:mm:ss“. */
function alarmText(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/**
 * Restzeit eines Weckers in Sekunden. Home Connect meldet den Wert nicht jede
 * Sekunde neu, darum ab dem letzten Stand selbst herunterzählen.
 */
function alarmLeft(stateObj, nowMs = Date.now()) {
  if (!stateObj) return 0;
  const v = Number(stateObj.state);
  if (!Number.isFinite(v) || v <= 0) return 0;
  const t = Date.parse(stateObj.last_updated || stateObj.last_changed || '');
  if (!Number.isFinite(t)) return v;
  return Math.max(0, Math.round(v - Math.max(0, nowMs - t) / 1000));
}

/** Daten für den Dienst home_connect.set_program_and_options beim Start aus dem Fenster. */
function startData(kind, deviceId, choice, now) {
  const d = { device_id: deviceId, affects_to: 'active_program', program: choice.program };
  if (kind === 'washer') {
    if (choice.temperature) d.laundry_care_washer_option_temperature = choice.temperature;
    if (choice.spin) d.laundry_care_washer_option_spin_speed = choice.spin;
    if (choice.vario) d.laundry_care_common_option_vario_perfect = choice.vario;
  }
  if (kind === 'dryer' && choice.drying_target) d.laundry_care_dryer_option_drying_target = choice.drying_target;
  const sec = finishInSeconds(choice.finish, now);
  if (sec) d.b_s_h_common_option_finish_in_relative = sec;
  return d;
}

/** Auswahl-Optionen fürs Fenster: US-Varianten (ul_…) weglassen, sie doppeln die europäischen. */
function cleanOptions(opts) {
  const list = (opts || []).filter((o) => !/_ul_/.test(String(o)));
  return list.length ? list : opts || [];
}

/** Anzeige kürzen: „40 °C Kleidung“ → „40 °C“. */
const shortLabel = (t) => String(t || '').replace(/\s*Kleidung$/i, '').replace(/ perfect$/i, '');


const VERSION = '0.1.4';
const DESIGN_W = 1280;
const DESIGN_H = 1024;

// ---------- Symbole (Linien, wie im Entwurf) ----------

const P = {
  oven: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 8h18"/><rect x="7" y="11" width="10" height="7" rx="1"/><path d="M7 5.5h.01M10 5.5h.01"/>',
  dish: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M4 7h16"/><circle cx="12" cy="14" r="4"/><path d="M7 4.5h.01M10 4.5h.01"/>',
  washer: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="13" r="5"/><path d="M7 5h.01M10 5h.01"/>',
  hob: '<rect x="2" y="4" width="20" height="16" rx="2"/><circle cx="8" cy="10" r="2.5"/><circle cx="16" cy="10" r="2.5"/><circle cx="8" cy="16" r="1.5"/><circle cx="16" cy="16" r="1.5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  power: '<path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  door: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16"/>',
  clock: '<circle cx="12" cy="13" r="7"/><path d="M12 10v3l2 2M9 3h6"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4M12 16h.01"/>',
  air: '<path d="M4 8c4-3 8 3 16 0M4 13c4-3 8 3 16 0M4 18c4-3 8 3 16 0"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 5l12 7-12 7z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  salt: '<path d="M8 10h8l-1 11H9z"/><path d="M9 10V7h6v3M10 4h4"/>',
  drop: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const ic = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TONE = { oven: 'heat', cooktop: 'heat', dishwasher: 'good', washer: 'ink', dryer: 'good' };

// ---------- Aussehen: dieselben Farben, Schrift und Abstände wie die anderen Wall-Panel-Karten ----------

const STYLE = `
:host{display:block;position:relative;overflow:hidden;box-sizing:border-box;font-family:Inter,Roboto,system-ui,sans-serif;background:var(--bg);
  --bg:#F2F4F6;--card:#FFFFFF;--inner:#EEF1F4;--line:#D9DFE5;--text:#16202A;--muted:#55626E;--border:#B5C0CA;
  --accent:#F2B544;--good:#1E9E7A;--warn:#C98A00;--bad:#D64545;--heat:#E07B39}
:host([data-theme="dark"]){--bg:#0F1418;--card:#182028;--inner:#1F2933;--line:#26313B;--text:#E8EEF2;--muted:#9AA8B4;--border:#33414D;
  --good:#5FD4B1;--warn:#F2B544;--bad:#FF6B6B;--heat:#FF9F5A}
*{box-sizing:border-box;margin:0}
.stage{position:absolute;left:0;top:0;width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;padding:16px;display:grid;gap:12px;
  grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:112px minmax(0,1fr) 136px;background:var(--bg);color:var(--text);font-size:13px;line-height:1.3}
.stage.nolaundry{grid-template-rows:112px minmax(0,1fr)}
.c{background:var(--card);border-radius:12px;padding:16px;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;position:relative}
h3{font-size:11.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:8px;min-height:22px;white-space:nowrap}
h3 .r{margin-left:auto;letter-spacing:0;text-transform:none}
h4{font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);margin:14px 0 8px}
.num{font-variant-numeric:tabular-nums}
.mu{color:var(--muted)}
svg.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;border:0;background:none;padding:0}
.pill{font-size:12px;font-weight:600;padding:3px 10px;border-radius:20px;background:var(--inner);color:var(--muted);display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.pill .dot{width:8px;height:8px;border-radius:50%;background:currentColor}
.pill.heat{background:color-mix(in srgb,var(--heat) 18%,transparent);color:var(--heat)}
.pill.good{background:color-mix(in srgb,var(--good) 16%,transparent);color:var(--good)}
.pill.warn{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}
.pill.bad{background:color-mix(in srgb,var(--bad) 16%,transparent);color:var(--bad)}
.pill.ink{color:var(--text)}
.btn{height:46px;border:1.5px solid var(--border);border-radius:10px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:14px;font-weight:600;color:var(--text);background:var(--card);flex:1;white-space:nowrap}
.btn.dark{background:var(--text);color:var(--card);border-color:var(--text)}
.btn[disabled]{opacity:.4;cursor:default}
.btn.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 55%,transparent)}
.row{display:flex;gap:8px}
.chips{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.chip{height:38px;border-radius:9px;background:var(--inner);display:flex;align-items:center;padding:0 12px;font-size:13.5px;font-weight:600;color:var(--text);gap:8px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip span{overflow:hidden;text-overflow:ellipsis}
.chip.c{justify-content:center}
.chip.on{background:var(--text);color:var(--card)}
.chip.on.heat{background:var(--heat);color:#fff}
.chip.on.good{background:var(--good);color:#fff}
.chip[disabled]{opacity:.55;cursor:default}
.note{font-size:12px;color:var(--muted);margin-top:8px}
.list{margin-top:auto}
.top{margin:6px 0 2px;border-bottom:1px solid var(--line)}
.it{display:flex;align-items:center;gap:12px;height:44px;border-top:1px solid var(--line)}
.it:first-child{border-top:0}
.it .ic{width:34px;height:34px;border-radius:9px;background:var(--inner);display:grid;place-items:center;color:var(--muted);flex:none}
.it .ic.heat{background:color-mix(in srgb,var(--heat) 18%,transparent);color:var(--heat)}
.it .ic.good{background:color-mix(in srgb,var(--good) 16%,transparent);color:var(--good)}
.it .ic.bad{background:color-mix(in srgb,var(--bad) 16%,transparent);color:var(--bad)}
.it .n{font-size:15px;font-weight:600;white-space:nowrap}
.it .s{font-size:12px;color:var(--muted);white-space:nowrap}
.it .v{margin-left:auto;font-size:14px;font-weight:700;text-align:right;white-space:nowrap}
.tg{margin-left:auto;width:48px;height:28px;border-radius:14px;background:var(--line);position:relative;flex:none}
.tg::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:left .15s}
.tg.on{background:var(--good)}.tg.on::after{left:23px}
.tg.on.heat{background:var(--heat)}
.tg[disabled]{opacity:.45}
.tg.wait{animation:wait 1s ease-in-out infinite}
@keyframes wait{50%{opacity:.5}}
.step{margin-left:auto;display:flex;align-items:center;gap:6px}
.step button{width:36px;height:36px;border:1.5px solid var(--border);border-radius:9px;display:grid;place-items:center;font-size:18px;font-weight:600;color:var(--text)}
.step span{min-width:64px;text-align:center;font-size:16px;font-weight:700}
.bar{flex:none;height:14px;border-radius:7px;background:var(--inner);overflow:hidden}
.bar i{display:block;height:100%;border-radius:7px;background:var(--text)}
.bar.good i{background:var(--good)}

/* Kopf */
.head{grid-column:1 / -1;flex-direction:row;align-items:center;gap:22px;padding:0 24px}
.badge{width:64px;height:64px;border-radius:14px;display:grid;place-items:center;flex:none;background:color-mix(in srgb,var(--good) 15%,transparent);color:var(--good)}
.badge svg.i{width:34px;height:34px}
.head[data-level="oven"] .badge,.head[data-level="cooktop"] .badge{background:color-mix(in srgb,var(--heat) 18%,transparent);color:var(--heat)}
.head[data-level="washer"] .badge,.head[data-level="calm"] .badge{background:var(--inner);color:var(--text)}
.ttl{font-size:30px;font-weight:800;letter-spacing:-.3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub{font-size:14px;color:var(--muted);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.htxt{min-width:0;flex:1}
.fin{flex:none;max-width:600px;height:80px;background:var(--inner);border-radius:10px;padding:10px 14px}
.fin h3{min-height:16px;font-size:11px}
.fin .fl{display:flex;gap:10px;margin-top:8px}
.fin .f{background:var(--card);border-radius:8px;padding:6px 10px;display:flex;align-items:center;gap:10px;min-width:170px}
.fin .f b{margin-left:auto;font-size:17px}

/* Backofen */
.ringrow{display:flex;align-items:center;gap:20px;margin-top:14px}
.ringrow .k{font-size:13px;color:var(--muted)}
.ringrow .big{font-size:22px;font-weight:800;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ringrow .hot{color:var(--heat)}
/* Spüler */
.pct{display:flex;align-items:flex-end;gap:12px;margin-top:22px}
.pct .p{font-size:56px;font-weight:800;line-height:1;letter-spacing:-1px}
.pct .p small{font-size:28px}
.pct .r{margin-left:auto;text-align:right}
.pct .r b{font-size:22px;font-weight:800}
.ends{display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-top:6px}
.fill{display:flex;gap:8px}
.fill > div{flex:1;border-radius:10px;padding:12px;background:var(--inner);display:flex;align-items:center;gap:10px}
.fill > div.low{background:color-mix(in srgb,var(--warn) 14%,transparent)}
.fill b{font-size:15px;display:block}
.fill small{font-size:12px;font-weight:600;color:var(--good)}
.fill .low small{color:var(--warn)}
.fill svg.i{width:26px;height:26px;color:var(--good)}
.fill .low svg.i{color:var(--warn)}
/* Kochfeld */
.hob{margin-top:12px;height:290px;border-radius:12px;background:var(--inner);position:relative;flex:none}
.hob svg{position:absolute;inset:0;width:100%;height:250px}
.hob .z{fill:none;stroke:var(--border);stroke-width:2.5}
.hob.on{box-shadow:inset 0 0 0 2px var(--heat);background:color-mix(in srgb,var(--heat) 6%,var(--inner))}
.hob.on .cap b{color:var(--heat)}
.hob .cap small{display:block;font-size:11.5px;margin-top:2px}
.hob .vent{fill:none;stroke:var(--border);stroke-width:2.5;stroke-dasharray:2 5}
.hob .vl{stroke:var(--border);stroke-width:2;stroke-linecap:round}
.hob.air .vl{stroke:var(--good)}
.hob text{font-size:11px;fill:var(--muted)}
.hob .cap{position:absolute;left:0;right:0;bottom:12px;text-align:center;font-size:13px;color:var(--muted)}
.alarm{display:flex;align-items:center;gap:12px}
.alarm .t{font-size:44px;font-weight:800;letter-spacing:-1px}
.alarm .t.idle{color:var(--muted)}
.alarmrow{margin-top:8px;border-top:none}
.alarmrow .t{margin-left:auto;font-size:24px;font-weight:800}
.alarmrow .t.idle{color:var(--muted)}
.alarmrow .step{margin-left:12px}
.presets.one{margin:2px 0 10px}
.presets.one .chip{height:34px}

/* Wäsche */
.laundry{grid-column:1 / -1;flex-direction:row;gap:28px;padding:12px 20px}
.laundry .sep{width:1px;background:var(--line);flex:none}
.lw{flex:1;display:flex;flex-direction:column;min-width:0;cursor:pointer}
.lw .l1{display:flex;align-items:baseline;gap:12px;margin-top:8px;min-width:0}
.lw .l1 .pn{font-size:20px;font-weight:800;white-space:nowrap}
.lw .l1 .d{font-size:13px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.lw .l1 .t{margin-left:auto;font-size:13px;color:var(--muted);white-space:nowrap}
.lw .l1 .t b{font-size:20px;color:var(--text)}
.lw .bar{margin-top:10px}
.lw .l3{display:flex;gap:8px;margin-top:10px;align-items:center}
.lw .l3 .go{margin-left:auto;font-size:13px;color:var(--muted);white-space:nowrap}

/* Fenster */
.over{position:absolute;inset:0;background:rgba(10,14,18,.55);z-index:5;display:flex;align-items:center;justify-content:center}
.over[hidden]{display:none}
.pop{width:720px;max-height:960px;padding:22px 24px}
.pop h3{font-size:13px}
.pop .x{width:36px;height:36px;border-radius:9px;display:grid;place-items:center;color:var(--muted)}
.pop .progs{max-height:300px;overflow:auto;grid-template-columns:1fr 1fr 1fr}
.pop .opts{display:flex;gap:8px;flex-wrap:wrap}
.pop .opts .chip{flex:1 1 auto;min-width:84px;justify-content:center;overflow:visible;padding:0 14px}
.presets{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:10px}
.pop .foot{display:flex;gap:8px;margin-top:22px}
.pop .foot .btn:first-child{flex:none;width:160px}
.pop .warnline{margin-top:14px;font-size:13px;color:var(--warn);font-weight:600}
.toast{position:absolute;left:50%;bottom:28px;transform:translateX(-50%);background:var(--text);color:var(--card);padding:12px 18px;border-radius:10px;font-size:14px;font-weight:600;z-index:9;max-width:900px}
.toast[hidden]{display:none}
.toast.bad{background:var(--bad);color:#fff}
.missing{flex:1;display:grid;place-items:center;text-align:center;color:var(--muted);font-size:14px;padding:20px}
`;

class HaKitchenCard extends HTMLElement {
  setConfig(config) {
    if (config && config.devices !== undefined && (typeof config.devices !== 'object' || Array.isArray(config.devices))) {
      throw new Error('ha-kitchen-card: "devices" muss eine Zuordnung sein, z. B. oven: Backofen');
    }
    this._config = { theme: 'light', ...(config || {}) };
    this._devs = null;
    this._queue();
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (!this._config) return;
    if (!old || old.entities !== hass.entities || old.devices !== hass.devices || !this._devs) this._devs = null;
    if (this.isConnected && !this._root) this._build();
    this._queue();
  }

  getCardSize() {
    return 12;
  }

  connectedCallback() {
    if (this._hass && this._config && !this._root) this._build();
    this._timer = setInterval(() => this._queue(), 30000);
    this._tick = setInterval(() => this._tickAlarms(), 1000);
    if (typeof ResizeObserver !== 'undefined' && this._root && !this._ro) {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    clearInterval(this._tick);
    if (this._ro) this._ro.disconnect();
    this._ro = null;
  }

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.style.height = String(this._config.height || 'calc(100vh - var(--header-height, 56px))');
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="stage" id="stage"></div><div class="over" id="over" hidden></div><div class="toast" id="toast" hidden></div>`;
    this._root = this.shadowRoot;
    this._stage = this._root.getElementById('stage');
    this._over = this._root.getElementById('over');
    this._toastEl = this._root.getElementById('toast');
    this._root.addEventListener('click', (ev) => this._onClick(ev));
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
  }

  /** Die Entwurfsfläche 1280 × 1024 als Ganzes auf die verfügbare Größe skalieren und mittig setzen. */
  _fit() {
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (!w || !h || !this._stage) return;
    const k = Math.min(w / DESIGN_W, h / DESIGN_H);
    const t = `translate(${Math.max(0, (w - DESIGN_W * k) / 2)}px, ${Math.max(0, (h - DESIGN_H * k) / 2)}px) scale(${k})`;
    this._stage.style.transform = t;
    this._over.style.cssText = `width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;transform:${t};inset:auto;left:0;top:0`;
    this._toastEl.style.transform = `translateX(-50%) scale(${Math.min(1.2, Math.max(0.8, k))})`;
  }

  _queue() {
    if (this._raf || !this._root) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      try {
        this._render();
      } catch (e) {
        console.error('ha-kitchen-card:', e);
      }
    });
  }

  // ---------- Hilfen ----------

  _label(id, option) {
    const s = st(this._hass.states, id);
    const v = option === undefined ? (s && s.state) : option;
    if (v === null || v === undefined || v === '' || v === 'unknown' || v === 'unavailable') return '';
    try {
      if (s && this._hass.formatEntityState) {
        const t = this._hass.formatEntityState(s, v);
        if (t && t !== v) return t;
      }
    } catch (e) { /* ältere Home-Assistant-Versionen */ }
    return humanize(v);
  }

  _since(id) {
    const s = st(this._hass.states, id);
    return s ? hhmm(new Date(s.last_changed)) : '';
  }

  _on(id) {
    return val(this._hass.states, id) === 'on';
  }

  /** Wartet ein Schalter noch auf die Rückmeldung des Geräts? */
  _waiting(id) {
    const p = this._pending && this._pending[id];
    if (!p) return false;
    if (Date.now() > p.until || this._on(id) === p.want) { delete this._pending[id]; return false; }
    return true;
  }

  /** Angezeigter Zustand: der gewünschte, solange das Gerät noch nicht geantwortet hat. */
  _shown(id) {
    return this._waiting(id) ? this._pending[id].want : this._on(id);
  }

  _toast(text, bad = false) {
    const t = this._toastEl;
    t.textContent = text;
    t.className = `toast${bad ? ' bad' : ''}`;
    t.hidden = false;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.hidden = true; }, 5000);
  }

  async _call(domain, service, data, okText) {
    try {
      await this._hass.callService(domain, service, data);
      if (okText) this._toast(okText);
      return true;
    } catch (e) {
      this._toast(`Hat nicht geklappt: ${(e && e.message) || e}`, true);
      return false;
    }
  }

  _remoteOk(d) {
    const v = val(this._hass.states, d.roles.remote_start);
    return v === null || v === 'on';
  }

  _programs(kind, d) {
    const id = d.roles.active_program || d.roles.selected_program;
    const opts = ((st(this._hass.states, id) || {}).attributes || {}).options || [];
    const want = (this._config.programs || {})[kind];
    if (Array.isArray(want) && want.length) {
      const pick = want.map((w) => opts.find((o) => o === w || this._label(id, o).toLowerCase() === String(w).toLowerCase())).filter(Boolean);
      if (pick.length) return pick;
    }
    return opts.slice(0, kind === 'dishwasher' ? 8 : 6);
  }

  // ---------- Zeichnen ----------

  _render() {
    const h = this._hass;
    const c = this._config;
    if (!h || !this._stage) return;
    const dark = c.theme === 'dark' || (c.theme === 'auto' && h.themes && h.themes.darkMode);
    this.setAttribute('data-theme', dark ? 'dark' : 'light');
    if (!this._devs) this._devs = findDevices(h, c);
    const devs = this._devs;
    const now = new Date();
    const laundry = devs.washer || devs.dryer;
    this._stage.classList.toggle('nolaundry', !laundry);
    const ov = overview(devs, h.states, now);
    const badge = { oven: 'oven', cooktop: 'hob', dishwasher: 'dish', washer: 'washer', dryer: 'washer', done: 'check', calm: 'check' }[ov.level];
    this._stage.innerHTML = `
      <div class="c head" data-level="${ov.level}"><div class="badge">${ic(badge)}</div>
        <div class="htxt"><div class="ttl">${esc(ov.title)}</div><div class="sub">${esc(ov.sub)}</div></div>
        ${ov.finishes.length ? `<div class="fin"><h3>Fertig um</h3><div class="fl">${ov.finishes.slice(0, 3).map((f) => `<div class="f"><span class="pill ${TONE[f.kind]}"><span class="dot"></span>${esc(this._short(f))}</span><b class="num">${f.time}</b></div>`).join('')}</div></div>` : ''}
      </div>
      ${this._oven(devs.oven, now)}
      ${this._dish(devs.dishwasher, now)}
      ${this._hob(devs.cooktop, now)}
      ${laundry ? `<div class="c laundry">${devs.washer ? this._laundry('washer', devs.washer, now) : ''}${devs.washer && devs.dryer ? '<div class="sep"></div>' : ''}${devs.dryer ? this._laundry('dryer', devs.dryer, now) : ''}</div>` : ''}`;
    if (this._pop) this._renderPop();
    this._fit();
  }

  _short(f) {
    return { washer: 'Wäsche', dryer: 'Trockner', dishwasher: 'Spüler' }[f.kind] || f.name;
  }

  _missing(title) {
    return `<div class="c"><h3>${esc(title)}</h3><div class="missing">Kein passendes Gerät der Home-Connect-Integration gefunden.<br>In der Karte unter „devices“ den Gerätenamen eintragen.</div></div>`;
  }

  _pill(p, tone) {
    const cls = p === 'laeuft' || p === 'start' ? tone : p === 'fertig' ? 'good' : p === 'pause' || p === 'aktion' ? 'warn' : p === 'fehler' ? 'bad' : '';
    return `<span class="pill ${cls}">${cls ? '<span class="dot"></span>' : ''}${PHASE_WORD[p]}</span>`;
  }

  _toggleRow(id, name, icon, tone, sub, readOnly = false) {
    if (!id) return '';
    const on = readOnly ? this._on(id) : this._shown(id);
    const wait = !readOnly && this._waiting(id);
    if (wait) sub = on ? 'schaltet ein …' : 'schaltet aus …';
    const off = ['unavailable', 'unknown', null].includes(val(this._hass.states, id));
    if (readOnly) {
      return `<div class="it"><div class="ic ${on ? tone : ''}">${ic(icon)}</div><div><div class="n">${esc(name)}</div><div class="s">${esc(sub)}</div></div><div class="v" style="color:var(--${on ? tone : 'muted'})">${on ? 'an' : off ? '–' : 'aus'}</div></div>`;
    }
    return `<div class="it"><div class="ic ${on ? tone : ''}">${ic(icon)}</div><div><div class="n">${esc(name)}</div><div class="s">${esc(sub !== undefined ? sub : `${on ? 'an' : 'aus'}${this._since(id) ? ` seit ${this._since(id)}` : ''}`)}</div></div>
      <button class="tg ${on ? `on ${tone}` : ''} ${wait ? 'wait' : ''}" data-act="toggle" data-id="${id}" ${off ? 'disabled' : ''} aria-label="${esc(name)}"></button></div>`;
  }

  _doorRow(id) {
    if (!id) return '';
    const v = val(this._hass.states, id);
    const word = v === 'open' ? 'offen' : v === 'locked' ? 'verriegelt' : v === 'closed' ? 'zu' : 'unbekannt';
    const tone = v === 'open' ? 'bad' : v === 'closed' || v === 'locked' ? 'good' : '';
    return `<div class="it"><div class="ic ${tone}">${ic('door')}</div><div><div class="n">Tür</div><div class="s">seit ${this._since(id)}</div></div><div class="v" style="color:var(--${tone || 'muted'})">${word}</div></div>`;
  }

  /** Wecker = Kurzzeitwecker am Gerät: zählt herunter und piept dort, wenn er abläuft. */
  _alarmBlock(id, presets, compact = false) {
    if (!id) return '';
    const left = alarmLeft(st(this._hass.states, id));
    const btns = `${left ? `<button data-act="alarmset" data-id="${id}" data-v="0" title="Wecker aus">${ic('stop')}</button>` : ''}<button data-act="alarm" data-id="${id}" data-d="-60">−</button><button data-act="alarm" data-id="${id}" data-d="60">+</button>`;
    const chips = presets.map((m) => `<button class="chip c" data-act="alarmset" data-id="${id}" data-v="${m * 60}">${m} Min.</button>`).join('');
    if (compact) {
      return `<div class="it alarmrow"><div class="ic ${left ? 'heat' : ''}">${ic('clock')}</div><div><div class="n">Wecker</div><div class="s" data-alarm-s="${id}">${left ? 'läuft' : 'nicht gestellt'}</div></div>
        <div class="t num ${left ? '' : 'idle'}" data-alarm="${id}">${alarmText(left)}</div><div class="step">${btns}</div></div>
      <div class="presets one">${chips}</div>`;
    }
    return `<h4>Wecker</h4>
      <div class="alarm"><div class="t num ${left ? '' : 'idle'}" data-alarm="${id}">${alarmText(left)}</div><div class="mu" data-alarm-s="${id}">${left ? 'läuft' : 'nicht gestellt'}</div>
        <div class="step">${btns}</div></div>
      <div class="presets">${chips}</div>`;
  }

  _tickAlarms() {
    if (!this._root || !this._hass) return;
    this._root.querySelectorAll('[data-alarm]').forEach((el) => {
      const id = el.dataset.alarm;
      const left = alarmLeft(st(this._hass.states, id));
      el.textContent = alarmText(left);
      el.classList.toggle('idle', !left);
      const sub = this._root.querySelector(`[data-alarm-s="${id}"]`);
      if (sub) sub.textContent = left ? 'läuft' : 'nicht gestellt';
    });
  }

  _chipList(kind, d, tone, note = true) {
    const id = d.roles.active_program;
    if (!id && !d.roles.selected_program) return '';
    const cur = val(this._hass.states, id);
    const sel = val(this._hass.states, d.roles.selected_program);
    const ok = this._remoteOk(d);
    const progs = this._programs(kind, d);
    if (!progs.length) return '';
    return `<h4>Programm wählen</h4><div class="chips">${progs.map((o) => `<button class="chip ${o === cur || (!cur && o === sel) ? `on ${tone}` : ''}" data-act="program" data-kind="${kind}" data-opt="${esc(o)}"><span>${esc(this._label(id || d.roles.selected_program, o))}</span></button>`).join('')}</div>
      ${ok || !note ? '' : `<div class="note">Starten vom Panel nur mit „Fernstart“ am ${esc(d.name)} freigegeben.</div>`}`;
  }

  _controls(d, p) {
    const r = d.roles;
    if (!r.pause && !r.resume && !r.stop) return '';
    const run = p === 'laeuft';
    const pause = p === 'pause';
    return `<div class="row" style="margin-top:16px">
      ${r.pause ? `<button class="btn ${run ? 'dark' : ''}" data-act="press" data-id="${r.pause}" ${run ? '' : 'disabled'}>${ic('pause')}Pause</button>` : ''}
      ${r.resume ? `<button class="btn ${pause ? 'dark' : ''}" data-act="press" data-id="${r.resume}" ${pause ? '' : 'disabled'}>${ic('play')}Weiter</button>` : ''}
      ${r.stop ? `<button class="btn bad" data-act="press" data-id="${r.stop}" data-confirm="1" ${isActive(p) ? '' : 'disabled'}>${ic('stop')}${this._armed && this._armed.id === r.stop && Date.now() < this._armed.until ? 'Wirklich stoppen?' : 'Stopp'}</button>` : ''}
    </div>`;
  }

  _oven(d, now) {
    if (!d) return this._missing('Backofen');
    const s = this._hass.states;
    const r = d.roles;
    const p = phase(s, r);
    const act = isActive(p);
    const pr = progress(s, r);
    const fin = finishTime(s, r);
    const left = minutesLeft(fin, now);
    const temp = Number(val(s, r.cavity));
    const tempTxt = Number.isFinite(temp) ? `${Math.round(temp)} °C` : '–';
    const C = 465;
    const off = act && pr !== null ? C * (1 - pr / 100) : C;
    const center = act && left !== null ? (left < 60 ? `${left}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`) : act ? '…' : PHASE_WORD[p];
    const unit = act && left !== null ? (left < 60 ? 'Min. übrig' : 'Std. übrig') : '';
    return `<div class="c">
      <h3>${esc(d.name)}<span class="r">${this._pill(p, 'heat')}</span></h3>
      <div class="top">${this._toggleRow(r.power, 'Strom', 'power', 'heat')}</div>
      <div class="ringrow">
        <svg width="150" height="150" viewBox="-10 -10 190 190">
          <circle cx="85" cy="85" r="74" fill="none" stroke="var(--inner)" stroke-width="14"/>
          <circle cx="85" cy="85" r="74" fill="none" stroke="var(--heat)" stroke-width="14" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 85 85)"/>
          <text x="85" y="90" text-anchor="middle" font-size="40" font-weight="800" fill="var(--text)" font-family="Inter,Roboto,sans-serif" class="num">${esc(center)}</text>
          <text x="85" y="116" text-anchor="middle" font-size="14" fill="var(--muted)" font-family="Inter,Roboto,sans-serif">${esc(unit)}</text>
        </svg>
        <div style="flex:1;min-width:0">
          <div class="k">Programm</div><div class="big">${esc(this._label(r.active_program) || (act ? '–' : 'keins'))}</div>
          <div class="k" style="margin-top:14px">Garraum</div><div class="big hot num">${tempTxt}</div>
          ${act && fin ? `<div class="k" style="margin-top:6px">fertig um <b class="num" style="color:var(--text)">${hhmm(fin)}</b></div>` : ''}
        </div>
      </div>
      ${this._controls(d, p)}
      ${this._chipList('oven', d, 'heat', false)}
      <div class="list">
        ${this._alarmBlock(r.alarm, this._config.oven_alarm_presets || [5, 10, 15, 30], true)}
        ${this._toggleRow(r.child_lock, 'Kindersicherung', 'lock', 'good')}
        ${this._toggleRow(r.light, 'Innenlicht', 'bulb', 'heat')}
        ${this._doorRow(r.door)}
      </div></div>`;
  }

  _dish(d, now) {
    if (!d) return this._missing('Geschirrspüler');
    const s = this._hass.states;
    const r = d.roles;
    const p = phase(s, r);
    const act = isActive(p);
    const pr = progress(s, r);
    const fin = finishTime(s, r);
    const left = minutesLeft(fin, now);
    const fills = refills('dishwasher', s, r);
    const prog = this._label(r.active_program);
    const big = act ? `${pr !== null ? Math.round(pr) : 0}<small>%</small>` : esc(PHASE_WORD[p]);
    return `<div class="c">
      <h3>${esc(d.name)}<span class="r">${this._pill(p, 'good')}</span></h3>
      <div class="top">${this._toggleRow(r.power, 'Strom', 'power', 'good')}</div>
      <div class="pct"><div class="p num" ${act ? '' : 'style="font-size:40px"'}>${big}</div>
        <div class="r">${act && left !== null ? `<div class="mu">noch ${duration(left)}</div><b class="num">fertig ${hhmm(fin)}</b>` : p === 'fertig' ? `<div class="mu">fertig seit</div><b class="num">${this._since(r.state)}</b>` : ''}</div></div>
      <div class="bar good" style="margin-top:16px;height:18px;border-radius:9px"><i style="width:${act ? pr || 0 : p === 'fertig' ? 100 : 0}%"></i></div>
      <div class="ends"><span>${act ? `seit ${this._since(r.state)}` : ''}</span><span>${esc(prog)}</span></div>
      ${this._chipList('dishwasher', d, 'good')}
      ${fills.length ? `<h4 style="margin-top:18px">Nachfüllen</h4><div class="fill">${fills.map((f) => `<div class="${f.low ? 'low' : ''}">${ic(f.key === 'salt' ? 'salt' : 'drop')}<div><b>${esc(f.name)}</b><small>${f.low ? 'fast leer' : 'ok'}</small></div></div>`).join('')}</div>` : ''}
      <div class="list">
        ${this._toggleRow(r.silence, 'Leiser (Stille auf Abruf)', 'mute', 'good')}
        ${this._doorRow(r.door)}
      </div></div>`;
  }

  _hob(d) {
    if (!d) return this._missing('Kochfeld');
    const s = this._hass.states;
    const r = d.roles;
    const p = phase(s, r);
    const on = p === 'laeuft' || p === 'pause';
    const vent = r.venting ? val(s, r.venting) : null;
    const air = vent && !/off$/.test(vent) && vent !== 'unavailable' && vent !== 'unknown';
    const presets = this._config.alarm_presets || [1, 3, 5, 10, 15, 20, 30, 60];
    const since = this._since(r.state);
    const cap = on ? `<b>an</b>${since ? ` seit ${since}` : ''}<small>welche Zone heizt, meldet das Kochfeld nicht</small>` : `aus${since ? ` · seit ${since}` : ''}`;
    return `<div class="c">
      <h3>${esc(d.name)}<span class="r">${this._pill(on ? 'laeuft' : p === 'laeuft' ? 'laeuft' : p === 'offline' ? 'offline' : 'aus', 'heat')}</span></h3>
      <div class="top">${this._toggleRow(r.power, 'Strom', 'power', 'heat', `nur am Kochfeld schaltbar${this._since(r.power) ? ` · seit ${this._since(r.power)}` : ''}`, this._config.cooktop_power !== true)}</div>
      <div class="hob ${on ? 'on' : ''} ${air ? 'air' : ''}">
        <svg viewBox="0 14 376 190" preserveAspectRatio="xMidYMid meet">
          <rect class="z" x="30" y="26" width="96" height="78" rx="10"/><rect class="z" x="30" y="112" width="96" height="78" rx="10"/>
          <rect class="z" x="250" y="26" width="96" height="78" rx="10"/><rect class="z" x="250" y="112" width="96" height="78" rx="10"/>
          ${r.venting || this._config.hob_vent !== false ? `<rect class="vent" x="156" y="26" width="64" height="164" rx="10"/><path class="vl" d="M172 60h32M172 76h32M172 92h32M172 108h32M172 124h32M172 140h32M172 156h32"/><text x="188" y="45" text-anchor="middle">Abzug</text>` : ''}
        </svg>
        <div class="cap">${cap}</div>
      </div>
      ${this._alarmBlock(r.alarm, presets)}
      <div class="list">
        ${this._toggleRow(r.child_lock, 'Kindersicherung', 'lock', 'good')}
        ${r.venting ? `<div class="it"><div class="ic ${air ? 'good' : ''}">${ic('air')}</div><div><div class="n">Dunstabzug</div><div class="s">Lüftung</div></div><div class="v" style="color:var(--${air ? 'good' : 'muted'})">${esc(this._label(r.venting) || 'aus')}</div></div>` : ''}
        ${r.state ? `<div class="it"><div class="ic">${ic('info')}</div><div><div class="n">Status</div><div class="s">Betriebszustand</div></div><div class="v mu">${esc(this._label(r.state) || PHASE_WORD[p])}</div></div>` : ''}
      </div></div>`;
  }

  _laundry(kind, d, now) {
    const s = this._hass.states;
    const r = d.roles;
    const p = phase(s, r);
    const act = isActive(p);
    const pr = progress(s, r);
    const fin = finishTime(s, r);
    const offline = p === 'offline';
    const prog = offline ? 'Nicht verbunden' : this._label(r.active_program) || this._label(r.selected_program) || (kind === 'dryer' ? this._label(r.drying_target) : '') || PHASE_WORD[p];
    const vario = this._label(r.vario);
    const target = this._label(r.drying_target);
    const det = offline ? 'Gerät einschalten, dann meldet es sich wieder'
      : kind === 'washer'
        ? [shortLabel(this._label(r.temperature)), shortLabel(this._label(r.spin)), vario && !/off$/.test(val(s, r.vario)) ? `VarioPerfect ${shortLabel(vario)}` : ''].filter(Boolean).join(' · ')
        : (target && target !== prog ? `Trocknungsziel ${target}` : '');
    const time = act && fin ? `fertig <b class="num">${hhmm(fin)}</b>` : p === 'fertig' ? `fertig seit <b class="num">${this._since(r.state)}</b>` : '';
    const pills = [];
    if (p === 'fertig') pills.push(`<span class="pill warn">Wäsche rausnehmen</span>`);
    if (!offline) for (const f of refills(kind, s, r)) pills.push(`<span class="pill ${f.low ? 'warn' : 'good'}">${esc(f.name)} ${f.low ? 'niedrig' : 'ok'}</span>`);
    const door = val(s, r.door);
    if (door === 'open' || door === 'closed' || door === 'locked') pills.push(`<span class="pill ${door === 'open' ? 'bad' : 'good'}">Tür ${door === 'open' ? 'offen' : 'zu'}</span>`);
    const tone = kind === 'washer' ? 'ink' : 'good';
    return `<div class="lw" data-act="pop" data-kind="${kind}">
      <h3>${esc(d.name)}${this._config.laundry_room === false ? '' : ` · ${esc(this._config.laundry_room || 'Bad')}`}<span class="r">${this._pill(p, tone === 'ink' ? 'ink' : 'good')}</span></h3>
      <div class="l1"><div class="pn">${esc(prog)}</div><div class="d">${esc(det)}</div><div class="t">${time}</div></div>
      <div class="bar ${kind === 'dryer' || p === 'fertig' ? 'good' : ''}"><i style="width:${act ? pr || 0 : p === 'fertig' ? 100 : 0}%"></i></div>
      <div class="l3">${pills.join('')}<span class="go">${offline ? 'Antippen: Programm vorbereiten ›' : 'Antippen: einstellen und starten ›'}</span></div>
    </div>`;
  }

  // ---------- Fenster für Waschmaschine und Trockner ----------

  _openPop(kind) {
    const d = this._devs[kind];
    if (!d) return;
    const s = this._hass.states;
    const r = d.roles;
    const progId = r.selected_program || r.active_program;
    this._pop = {
      kind,
      program: val(s, r.active_program) || val(s, progId),
      temperature: val(s, r.temperature),
      spin: val(s, r.spin),
      vario: val(s, r.vario),
      drying_target: val(s, r.drying_target),
      finish: null,
    };
    this._renderPop();
  }

  _optRow(title, id, key) {
    const opts = cleanOptions(((st(this._hass.states, id) || {}).attributes || {}).options);
    if (!id || !opts.length) return '';
    return `<h4>${esc(title)}</h4><div class="opts">${opts.map((o) => `<button class="chip ${this._pop[key] === o ? 'on' : ''}" data-act="popset" data-key="${key}" data-opt="${esc(o)}">${esc(shortLabel(this._label(id, o)))}</button>`).join('')}</div>`;
  }

  _renderPop() {
    const pop = this._pop;
    const d = this._devs[pop.kind];
    if (!d) { this._pop = null; this._over.hidden = true; return; }
    const r = d.roles;
    const s = this._hass.states;
    const p = phase(s, r);
    const progId = r.selected_program || r.active_program;
    const progs = ((st(s, progId) || {}).attributes || {}).options || [];
    const ok = this._remoteOk(d);
    const busy = isActive(p);
    const offline = p === 'offline';
    const status = busy ? `${PHASE_WORD[p]}` : `${PHASE_WORD[p]}${r.remote_start ? ` · Fernstart ${ok ? 'an' : 'aus'}` : ''}`;
    this._over.hidden = false;
    this._over.innerHTML = `<div class="c pop">
      <h3>${esc(d.name)}<span class="r" style="display:flex;gap:10px;align-items:center"><span class="pill ${ok && !busy ? 'good' : 'warn'}"><span class="dot"></span>${esc(status)}</span><button class="x" data-act="popclose" aria-label="Schließen">${ic('close')}</button></span></h3>
      ${progs.length ? `<h4>Programm</h4><div class="chips progs">${progs.map((o) => `<button class="chip ${pop.program === o ? 'on' : ''}" data-act="popset" data-key="program" data-opt="${esc(o)}"><span>${esc(this._label(progId, o))}</span></button>`).join('')}</div>` : ''}
      ${pop.kind === 'washer' ? this._optRow('Temperatur', r.temperature, 'temperature') + this._optRow('Schleudern', r.spin, 'spin') + this._optRow('VarioPerfect', r.vario, 'vario') : this._optRow('Trocknungsziel', r.drying_target, 'drying_target')}
      <h4>Fertig um</h4>
      <div class="alarm"><div class="step" style="margin:0"><button data-act="popfin" data-d="-1">−</button><span class="num" style="font-size:26px;min-width:120px">${pop.finish || 'sofort'}</span><button data-act="popfin" data-d="1">+</button></div>
        <div class="mu">${pop.finish ? 'Gerät startet so, dass es dann fertig ist' : 'so schnell wie möglich'}</div></div>
      ${offline ? `<div class="warnline">${esc(d.name)} ist nicht verbunden. Am Gerät einschalten, dann kann es hier starten.</div>` : busy ? `<div class="warnline">Läuft gerade. Ein neues Programm geht erst, wenn dieses fertig oder gestoppt ist.</div>` : !ok ? `<div class="warnline">Fernstart ist aus: am Gerät „Fernstart“ einschalten, dann hier starten.</div>` : ''}
      <div class="foot"><button class="btn" data-act="popclose">Abbrechen</button>
        ${busy && r.pause && p === 'laeuft' ? `<button class="btn" data-act="press" data-id="${r.pause}">${ic('pause')}Pause</button>` : ''}
        ${busy && r.resume && p === 'pause' ? `<button class="btn dark" data-act="press" data-id="${r.resume}">${ic('play')}Weiter</button>` : ''}
        ${busy && r.stop ? `<button class="btn bad" data-act="press" data-id="${r.stop}" data-confirm="1">${ic('stop')}${this._armed && this._armed.id === r.stop && Date.now() < this._armed.until ? 'Wirklich stoppen?' : 'Stopp'}</button>` : ''}
        ${busy ? '' : `<button class="btn dark" data-act="popstart" ${offline || !ok || !pop.program ? 'disabled' : ''}>${ic('play')}Starten${pop.finish ? ` · fertig ${pop.finish}` : ''}</button>`}</div>
    </div>`;
  }

  async _popStart() {
    const pop = this._pop;
    const d = this._devs[pop.kind];
    if (!d || !d.device_id) { this._toast('Gerät nicht gefunden', true); return; }
    if (d.roles.power && val(this._hass.states, d.roles.power) === 'off') {
      if (!(await this._call('switch', 'turn_on', { entity_id: d.roles.power }))) return;
      await new Promise((res) => setTimeout(res, 3000));
    }
    const ok = await this._call('home_connect', 'set_program_and_options', startData(pop.kind, d.device_id, pop, new Date()), `${d.name} gestartet`);
    if (ok) { this._pop = null; this._over.hidden = true; }
  }

  // ---------- Bedienung ----------

  _onClick(ev) {
    const el = ev.composedPath().find((n) => n.dataset && n.dataset.act);
    if (!el || el.disabled) return;
    const a = el.dataset.act;
    const id = el.dataset.id;
    const s = this._hass.states;
    if (a === 'toggle') {
      const dom = id.split('.')[0];
      const want = !this._shown(id);
      // Home Connect antwortet über die Cloud oft erst nach einigen Sekunden: Schalter sofort umlegen und „schaltet …“ zeigen.
      this._pending = { ...(this._pending || {}), [id]: { want, until: Date.now() + 20000 } };
      this._queue();
      setTimeout(() => this._queue(), 20100);
      this._call(dom, want ? 'turn_on' : 'turn_off', { entity_id: id }).then((ok) => { if (!ok) { delete this._pending[id]; this._queue(); } });
    } else if (a === 'press') {
      if (el.dataset.confirm && !(this._armed && this._armed.id === id && Date.now() < this._armed.until)) {
        this._armed = { id, until: Date.now() + 4000 };
        this._queue();
        if (this._pop) this._renderPop();
        setTimeout(() => { this._queue(); }, 4100);
        return;
      }
      this._armed = null;
      this._call('button', 'press', { entity_id: id }, 'Gesendet, das Gerät reagiert in ein paar Sekunden');
    } else if (a === 'program') {
      const d = this._devs[el.dataset.kind];
      if (!this._remoteOk(d)) { this._toast(`Fernstart am ${d.name} ist aus. Am Gerät einschalten, dann geht Starten vom Panel.`, true); return; }
      if (isActive(phase(s, d.roles))) { this._toast(`${d.name} läuft schon. Erst stoppen, dann anderes Programm wählen.`, true); return; }
      const target = d.roles.active_program || d.roles.selected_program;
      this._call('select', 'select_option', { entity_id: target, option: el.dataset.opt }, d.roles.active_program ? `${d.name}: ${this._label(target, el.dataset.opt)} gestartet` : null);
    } else if (a === 'alarm') {
      const cur = alarmLeft(st(s, id));
      const at = (st(s, id) || {}).attributes || {};
      const v = Math.max(Number(at.min) || 0, Math.min(Number(at.max) || 86400, cur + Number(el.dataset.d)));
      this._call('number', 'set_value', { entity_id: id, value: v });
    } else if (a === 'alarmset') {
      this._call('number', 'set_value', { entity_id: id, value: Number(el.dataset.v) });
    } else if (a === 'pop') {
      this._openPop(el.dataset.kind);
    } else if (a === 'popclose') {
      this._pop = null;
      this._over.hidden = true;
    } else if (a === 'popset') {
      this._pop[el.dataset.key] = el.dataset.opt;
      this._renderPop();
    } else if (a === 'popfin') {
      this._pop.finish = stepFinish(this._pop.finish, Number(el.dataset.d), new Date());
      this._renderPop();
    } else if (a === 'popstart') {
      this._popStart();
    }
  }

  static getStubConfig() {
    return { theme: 'auto' };
  }
}

if (!customElements.get('ha-kitchen-card')) {
  customElements.define('ha-kitchen-card', HaKitchenCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'ha-kitchen-card',
    name: 'Küchenkarte fürs Wall Panel',
    description: 'Backofen, Geschirrspüler, Kochfeld, Waschmaschine und Trockner (Home Connect) auf einer Seite.',
  });
  console.info(`%c ha-kitchen-card ${VERSION} `, 'background:#E07B39;color:#fff;border-radius:3px');
}

})();
