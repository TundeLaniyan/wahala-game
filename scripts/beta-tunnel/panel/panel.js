// WAHALA! Control Centre panel (founder-only, loopback).
// Plain ES module, no dependencies. Every piece of server data is written with textContent / text nodes only
// (never innerHTML). Nothing sensitive (emails, invitation links, room codes) is logged, put in the title,
// the URL or any browser storage; localStorage holds only which sections are collapsed.

// ---------------------------------------------------------------------------------------------
// Documented thresholds (one place to change them). A value is coloured only when it crosses one.
// ---------------------------------------------------------------------------------------------
const THRESHOLDS = {
  stepP99: { warn: 12, crit: 16, budget: 16.7 }, // ms, one 60 Hz simulation step must fit 16.7 ms
  cpu: { warn: 70, crit: 90 }, // % of ONE core
  latenessP99: { warn: 20 }, // ms, timer lateness
  loopP99: { warn: 40, crit: 100 }, // ms, event-loop delay
  tickHz: { warnBelow: 58, target: 60 }, // Hz
};
const WINDOW_SECONDS = 180;
const POLL_VISIBLE_MS = 1000;
const POLL_HIDDEN_MS = 5000;
const REQUEST_TIMEOUT_MS = 4000;
const FAILURES_BEFORE_BANNER = 3;
const TESTERS_EVERY_N_POLLS = 3;
const UI_STORE_KEY = 'wahala-control-centre-ui';

const STEPS = ['invited', 'entered', 'signed_in', 'joined', 'connected'];
const STEP_LABELS = ['invited', 'entered', 'signed in', 'joined', 'connected'];

const PRESET_PURPOSE = {
  connectivity: 'Connectivity',
  gameplay: 'Gameplay',
  stability: 'Network Stability',
  performance: 'Performance',
  capacity: 'Full Capacity',
};

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';

/** A phase of the test room as a plain sentence start ("A match is playing"). */
function phaseWords(phase) {
  if (phase === 'countdown') return 'A match is about to start';
  if (phase === 'playing') return 'A match is playing';
  if (phase === 'results') return 'The results are showing';
  return `The test is in its ${phase} phase`;
}

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
  return el;
}

const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const isObj = (v) => v !== null && typeof v === 'object';
const arr = (v) => (Array.isArray(v) ? v : []);
const pick = (o, ...keys) => {
  for (const k of keys) if (o && o[k] !== undefined && o[k] !== null) return o[k];
  return null;
};

function fmt(v, digits = 0) {
  const n = numOrNull(v);
  return n === null ? null : n.toFixed(digits);
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'not available';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const hr = Math.floor((s % 86400) / 3600);
  const mn = Math.floor((s % 3600) / 60);
  const sc = s % 60;
  if (d > 0) return `${d} d ${hr} h ${String(mn).padStart(2, '0')} min`;
  if (hr > 0) return `${hr} h ${String(mn).padStart(2, '0')} min ${String(sc).padStart(2, '0')} s`;
  return `${mn} min ${String(sc).padStart(2, '0')} s`;
}

function fmtDate(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'n/a';
  try {
    return new Date(t).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return new Date(t).toISOString().slice(0, 16).replace('T', ' ');
  }
}

let clockSkew = 0; // server time minus browser time, from the last /api/state
const serverNow = () => Date.now() + clockSkew;

function ago(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'never';
  const s = Math.max(0, Math.round((serverNow() - t) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function titleCase(s) {
  const t = String(s || '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function setSig(el, sig) {
  if (el.__sig === sig) return false;
  el.__sig = sig;
  return true;
}

// UI conveniences only (collapsed sections). Wrapped: storage can be blocked or throw.
const uiStore = {
  read() {
    try {
      const raw = localStorage.getItem(UI_STORE_KEY);
      const v = raw ? JSON.parse(raw) : {};
      return isObj(v) ? v : {};
    } catch {
      return {};
    }
  },
  write(v) {
    try {
      localStorage.setItem(UI_STORE_KEY, JSON.stringify(v));
    } catch {
      /* storage unavailable: the page works without it */
    }
  },
};

// ---------------------------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------------------------
const net = { failures: 0, unauthorized: false, ctl: null, timer: null, polls: 0 };

async function api(path, { method = 'GET', body, signal, as = 'json' } = {}) {
  const headers = {};
  const init = { method, headers, signal, cache: 'no-store', credentials: 'same-origin' };
  if (method !== 'GET') {
    headers['x-wahala-panel'] = '1';
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body || {});
  }
  const res = await fetch(path, init);
  if (res.status === 401) setUnauthorized(true);
  let data;
  try {
    data = as === 'text' ? await res.text() : await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

function errorText(r) {
  const d = r && r.data;
  if (isObj(d)) {
    if (typeof d.error === 'string') return d.error;
    if (isObj(d.decision) && typeof d.decision.message === 'string') return d.decision.message;
  }
  if (r && r.status === 401)
    return 'Not signed in. Open the Control Centre from the address printed by the launcher.';
  return `The request failed (HTTP ${r ? r.status : '?'}).`;
}

function setUnauthorized(on) {
  net.unauthorized = on;
  $('auth-banner').hidden = !on;
}

// ---------------------------------------------------------------------------------------------
// Messages: toast, confirm dialog, copy
// ---------------------------------------------------------------------------------------------
let toastTimer = null;
function say(message, kind) {
  const el = $('toast');
  el.textContent = message;
  el.className = kind === 'bad' ? 'toast bad' : 'toast';
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    () => {
      el.hidden = true;
      el.textContent = '';
    },
    kind === 'bad' ? 9000 : 4500,
  );
}

function confirmDialog({ title, body, confirm = 'Confirm', danger = false }) {
  const dlg = $('confirm-dialog');
  if (dlg.open) return Promise.resolve(false);
  $('confirm-title').textContent = title;
  $('confirm-body').replaceChildren(...arr(body).map((p) => h('p', { text: p })));
  const ok = $('confirm-ok');
  ok.textContent = confirm;
  ok.classList.toggle('confirm-danger', danger);
  ok.classList.toggle('primary', !danger);
  dlg.returnValue = '';
  return new Promise((resolve) => {
    const done = () => {
      dlg.removeEventListener('close', done);
      resolve(dlg.returnValue === 'ok');
    };
    dlg.addEventListener('close', done);
    dlg.showModal();
    $('confirm-cancel').focus();
  });
}

async function copyText(text, button) {
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (copied) {
    if (button) {
      const old = button.textContent;
      button.textContent = 'Copied ✓';
      setTimeout(() => {
        button.textContent = old;
      }, 1800);
    }
    say('Copied to the clipboard.');
    return;
  }
  // Fallback: show the text selected, so Ctrl/Cmd+C works.
  const dlg = $('copy-dialog');
  const ta = $('copy-text');
  ta.value = text;
  dlg.addEventListener(
    'close',
    () => {
      ta.value = '';
    },
    { once: true },
  );
  dlg.showModal();
  ta.focus();
  ta.select();
}

let acting = false;
async function act(fn, okMessage) {
  if (acting) return null;
  acting = true;
  try {
    const r = await fn();
    if (!r.ok) say(errorText(r), 'bad');
    else if (okMessage) say(okMessage);
    return r;
  } catch {
    say('Control Centre not reachable. Is npm run beta:tunnel still running?', 'bad');
    return null;
  } finally {
    acting = false;
    refreshNow();
  }
}

const post = (path, body) => api(path, { method: 'POST', body });

// ---------------------------------------------------------------------------------------------
// Global state
// ---------------------------------------------------------------------------------------------
let state = null;
let presetsInfo = null; // { presets, arenas, difficulties, durations }
let testers = { list: [], stale: false };
let history = [];
let selectedReport = null;
let roomRevealed = false;
let roomRevealedFor = null;

// ---------------------------------------------------------------------------------------------
// 1. Header
// ---------------------------------------------------------------------------------------------
const PILL_ICON = { ok: '✓', bad: '✕', warn: '!', off: '–', unknown: '?' };

function setPill(id, status, text) {
  const el = $(id);
  el.dataset.s = status;
  el.querySelector('.pill-icon').textContent = PILL_ICON[status] || '?';
  el.querySelector('.pill-text').textContent = text;
}

function renderHeader(s) {
  const infra = isObj(s.infra) ? s.infra : {};
  const running = infra.running !== false;
  const tunnelUp = infra.tunnelUp === true;
  const hosted = infra.mode === 'hosted';
  if (!running) setPill('pill-tunnel', 'bad', 'Not running');
  else if (hosted)
    setPill('pill-tunnel', tunnelUp ? 'ok' : 'bad', tunnelUp ? 'Hosted server up' : 'Hosted server down');
  else setPill('pill-tunnel', tunnelUp ? 'ok' : 'bad', tunnelUp ? 'Tunnel up' : 'Tunnel down');

  const be = isObj(infra.backend) ? infra.backend : {};
  const backendPill = (id, label, v) => {
    if (v === 'ok') setPill(id, 'ok', `${label} ok`);
    else if (v === 'down') setPill(id, 'bad', `${label} down`);
    else setPill(id, 'unknown', `${label} unknown`);
  };
  backendPill('pill-match', 'Match server', be.matchServer);
  backendPill('pill-platform', 'Accounts', be.platform);
  backendPill('pill-db', 'Database', be.database);

  if (hosted) setPill('pill-email', 'ok', 'Admin over SSH only');
  else if (infra.emailCheck === 'cloudflare') setPill('pill-email', 'ok', 'Cloudflare email check on');
  else if (infra.emailCheck === 'off') setPill('pill-email', 'warn', 'Cloudflare email check off');
  else setPill('pill-email', 'unknown', 'Cloudflare email check unknown');

  const url = typeof infra.tunnelUrl === 'string' && infra.tunnelUrl ? infra.tunnelUrl : null;
  $('tunnel-url').textContent = url || 'not available';
  $('copy-url').disabled = !url;
  $('copy-url').dataset.url = url || '';

  const b = isObj(infra.build) ? infra.build : {};
  $('build-commit').textContent = b.commit || 'not available';
  $('build-branch').textContent = b.branch ? `on ${b.branch}` : '';
  $('build-dirty').hidden = b.dirty !== true;

  renderUptime();

  const stop = $('stop-btn');
  stop.disabled = !running;
}

function renderUptime() {
  const el = $('uptime');
  const started = state && state.infra ? Date.parse(state.infra.startedAt) : NaN;
  if (!Number.isFinite(started) || state.infra.running === false) {
    el.textContent = 'not available';
    return;
  }
  el.textContent = fmtDuration(serverNow() - started);
}

async function safeStop() {
  if (acting) return;
  acting = true;
  try {
    let r = await post('/api/infra/stop', { confirm: false });
    if (r.status === 409 && isObj(r.data) && r.data.needsConfirm) {
      const sure = await confirmDialog({
        title: 'Stop anyway?',
        body: [r.data.warning || r.data.error || 'People are connected or a match is running.'],
        confirm: 'Stop now',
        danger: true,
      });
      if (!sure) return;
      r = await post('/api/infra/stop', { confirm: true });
    }
    if (r.ok) say('Stopping: the tunnel closes and this page will lose contact in a moment.');
    else say(errorText(r), 'bad');
  } catch {
    say('Control Centre not reachable. Is npm run beta:tunnel still running?', 'bad');
  } finally {
    acting = false;
    refreshNow();
  }
}

// ---------------------------------------------------------------------------------------------
// 2. Warnings
// ---------------------------------------------------------------------------------------------
function renderWarnings(s) {
  const list = arr(s.warnings).filter((w) => typeof w === 'string' && w);
  const box = $('warnings');
  box.hidden = list.length === 0;
  if (!setSig($('warnings-list'), JSON.stringify(list))) return;
  $('warnings-list').replaceChildren(...list.map((w) => h('li', { text: w })));
}

// ---------------------------------------------------------------------------------------------
// 3. Pick the test + configuration
// ---------------------------------------------------------------------------------------------
function presetTitle(p) {
  return `${p.humans}-Player Test`;
}

function buildPresetButtons() {
  const box = $('presets');
  const list = presetsInfo ? presetsInfo.presets : [];
  box.replaceChildren(
    ...list.map((p) =>
      h(
        'button',
        {
          type: 'button',
          class: 'preset',
          dataset: { preset: p.id },
          'aria-pressed': 'false',
          onclick: () => pickPreset(p.id),
        },
        h('span', { class: 'preset-title', text: presetTitle(p) }),
        h('span', { class: 'preset-purpose', text: `(${PRESET_PURPOSE[p.id] || p.label})` }),
        h('span', { class: 'preset-mix num', text: `${p.humans} humans + ${p.bots} bots` }),
        h('span', { class: 'preset-result', text: 'Real people: NOT TESTED' }),
        h('span', { class: 'preset-sel' }),
      ),
    ),
  );

  const arena = $('arena');
  const keep = arena.value;
  arena.replaceChildren(
    h('option', { value: 'random', text: 'Random' }),
    ...presetsInfo.arenas.map((a) => h('option', { value: a.id, text: a.label || a.id })),
  );
  arena.value = [...arena.options].some((o) => o.value === keep) ? keep : 'random';

  const diff = $('difficulty');
  const keepD = diff.value || 'standard';
  diff.replaceChildren(
    ...presetsInfo.difficulties.map((d) =>
      h('option', { value: d, text: d === 'standard' ? 'Standard (normal)' : titleCase(d) }),
    ),
  );
  diff.value = presetsInfo.difficulties.includes(keepD) ? keepD : 'standard';

  const hp = $('harness-preset');
  hp.replaceChildren(
    ...list.map((p) =>
      h('option', { value: p.id, text: `${presetTitle(p)} (${p.humans} + ${p.bots} bots)` }),
    ),
  );
  hp.value = list.some((p) => p.id === 'gameplay') ? 'gameplay' : (list[0] && list[0].id) || '';
}

async function loadPresets() {
  try {
    const r = await api('/api/presets');
    if (!r.ok || !isObj(r.data)) return;
    const d = r.data;
    const diffs = arr(d.difficulties).filter((x) => typeof x === 'string');
    presetsInfo = {
      presets: arr(d.presets).filter((p) => isObj(p) && typeof p.id === 'string'),
      arenas: arr(d.arenas).filter((a) => isObj(a) && typeof a.id === 'string'),
      difficulties: diffs.length ? diffs : ['standard'],
      durations: arr(d.durations).length ? d.durations : [180, 300],
    };
    buildPresetButtons();
    if (state) renderPick(state);
  } catch {
    /* retried by the poll loop */
  }
}

function readOptions() {
  const mode = document.querySelector('input[name="mode"]:checked')?.value || 'deathmatch';
  const durationSec = Number(document.querySelector('input[name="duration"]:checked')?.value || 180);
  const evidence = document.querySelector('input[name="evidence"]:checked')?.value || 'real';
  return {
    mode,
    arena: $('arena').value || 'random',
    durationSec,
    difficulty: $('difficulty').value || 'standard',
    friendlyFire: mode === 'team' && $('friendly-fire').checked,
    evidence,
  };
}

function pickPreset(id) {
  const s = state && state.session;
  const body = { preset: id, ...readOptions() };
  return act(() => post('/api/session', body), s ? 'Test updated.' : 'Test room opened.');
}

function customValidity() {
  const humans = Number($('custom-humans').value);
  const bots = Number($('custom-bots').value);
  const intHum = Number.isInteger(humans) && $('custom-humans').value !== '';
  const intBot = Number.isInteger(bots) && $('custom-bots').value !== '';
  if (!intHum || humans < 1 || humans > 32)
    return { ok: false, message: 'Humans must be a whole number from 1 to 32.' };
  if (!intBot || bots < 0 || bots > 31)
    return { ok: false, message: 'Bots must be a whole number from 0 to 31.' };
  if (humans + bots > 32) return { ok: false, message: `Humans + bots is ${humans + bots}; the most is 32.` };
  if (humans + bots < 2) return { ok: false, message: 'A match needs at least 2 fighters (humans + bots).' };
  return { ok: true, message: `${humans} humans + ${bots} bots = ${humans + bots} fighters.`, humans, bots };
}

function updateCustomMessage() {
  const v = customValidity();
  const el = $('custom-msg');
  el.textContent = v.message;
  el.classList.toggle('invalid', !v.ok);
  $('custom-apply').disabled = !v.ok || formLocked();
  $('custom-humans').setAttribute('aria-invalid', String(!v.ok));
  $('custom-bots').setAttribute('aria-invalid', String(!v.ok));
}

function applyCustom() {
  const v = customValidity();
  if (!v.ok) return;
  return act(
    () => post('/api/session', { preset: 'custom', humans: v.humans, bots: v.bots, ...readOptions() }),
    'Custom test applied.',
  );
}

const formLocked = () => !!(state && state.session && state.session.phase !== 'lobby');

let lastSyncedConfig = null;
function syncForm(cfg) {
  const sig = JSON.stringify(cfg);
  if (sig === lastSyncedConfig) return;
  lastSyncedConfig = sig;
  const setRadio = (name, value) => {
    const r = document.querySelector(`input[name="${name}"][value="${String(value)}"]`);
    if (r) r.checked = true;
  };
  if (cfg.mode) setRadio('mode', cfg.mode);
  if (cfg.durationSec) setRadio('duration', cfg.durationSec);
  if (cfg.evidence) setRadio('evidence', cfg.evidence);
  if (cfg.arena && [...$('arena').options].some((o) => o.value === cfg.arena)) $('arena').value = cfg.arena;
  if (cfg.difficulty && [...$('difficulty').options].some((o) => o.value === cfg.difficulty))
    $('difficulty').value = cfg.difficulty;
  $('friendly-fire').checked = cfg.friendlyFire === true;
  if (cfg.preset === 'custom') {
    if (numOrNull(cfg.humans) !== null) $('custom-humans').value = String(cfg.humans);
    if (numOrNull(cfg.bots) !== null) $('custom-bots').value = String(cfg.bots);
  }
}

function onFormChange(e) {
  if (e.target.closest && e.target.closest('#advanced')) return;
  const mode = readOptions().mode;
  $('friendly-fire').disabled = formLocked() || mode !== 'team';
  if (mode !== 'team') $('friendly-fire').checked = false;
  const s = state && state.session;
  if (!s || s.phase !== 'lobby') return; // before a session exists the values are simply kept for the first click
  const cfg = isObj(s.config) ? s.config : {};
  const base =
    cfg.preset === 'custom'
      ? { preset: 'custom', humans: cfg.humans, bots: cfg.bots }
      : { preset: cfg.preset };
  act(() => post('/api/session', { ...base, ...readOptions() }), 'Settings updated.').then((r) => {
    if (!r || !r.ok) lastSyncedConfig = null; // put the controls back to what the server has
  });
}

function renderPick(s) {
  const sess = s.session;
  const cfg = sess && isObj(sess.config) ? sess.config : null;
  const locked = !!sess && sess.phase !== 'lobby';

  for (const btn of $('presets').querySelectorAll('.preset')) {
    const selected = !!cfg && cfg.preset === btn.dataset.preset;
    btn.setAttribute('aria-pressed', String(selected));
    btn.querySelector('.preset-sel').textContent = selected ? '✓ Selected' : '';
    btn.disabled = locked;
    // the latest capacity result of this size with real people, as the reports filed it
    const result = String((isObj(s.capacity) && s.capacity[btn.dataset.preset]) || 'NOT TESTED');
    const badge = btn.querySelector('.preset-result');
    badge.textContent = `Real people: ${result}`;
    badge.dataset.r = result;
  }

  if (!presetsInfo) $('pick-note').textContent = 'Loading the list of tests…';
  else if (locked)
    $('pick-note').textContent =
      `${phaseWords(sess.phase)}. Choose another capacity after it ends and you return to the lobby.`;
  else if (sess)
    $('pick-note').textContent = 'Click another capacity to change this test while it is still in the lobby.';
  else
    $('pick-note').textContent =
      'No test room is open yet. Click a capacity to open it with the match settings below.';

  if (cfg) syncForm(cfg);

  const note = $('config-note');
  if (locked)
    note.textContent = `Settings are locked while ${phaseWords(sess.phase).toLowerCase()}. Return to the lobby to change them.`;
  else if (sess) note.textContent = 'Changing a field updates the open test room straight away.';
  else note.textContent = 'These values are used when you click a capacity above to open the test room.';

  for (const el of $('config-form').querySelectorAll('input, select')) {
    if (el.closest('#advanced')) continue;
    el.disabled = locked;
  }
  $('friendly-fire').disabled = locked || readOptions().mode !== 'team';
  if (readOptions().mode !== 'team') $('friendly-fire').checked = false;
  $('custom-humans').disabled = locked;
  $('custom-bots').disabled = locked;
  updateCustomMessage();
}

// ---------------------------------------------------------------------------------------------
// 4. Test lobby
// ---------------------------------------------------------------------------------------------
function tagEl(kind, text) {
  return h('span', { class: `tag ${kind}`, text });
}

function memberRow(m, lobby) {
  const name = typeof m.name === 'string' && m.name ? m.name : m.id || 'player';
  const tel = isObj(m.telemetry) ? m.telemetry : null;
  const connected = m.connected !== false;
  const cells = [
    h(
      'td',
      { 'data-label': 'Player' },
      h('span', { text: name }),
      ' ',
      m.verified ? tagEl('ok', '✓ VERIFIED') : tagEl('', 'not verified'),
    ),
    h('td', { 'data-label': 'Ready' }, m.ready ? '✓ Ready' : 'Not ready'),
    h(
      'td',
      { 'data-label': 'Connection' },
      connected ? '● Connected' : tagEl('warn', '○ Disconnected'),
      m.botControlled ? ' ' : null,
      m.botControlled ? tagEl('warn', 'bot plays') : null,
    ),
    h('td', { 'data-label': 'Drops / reconnects', class: 'num' }, `${m.drops ?? 0} / ${m.reconnects ?? 0}`),
  ];
  if (tel) {
    const dev = [tel.device, tel.browser].filter(Boolean).join(' · ');
    const fps = fmt(tel.fps, 0);
    cells.push(
      h('td', { 'data-label': 'Device' }, dev || 'not available'),
      h(
        'td',
        { 'data-label': 'FPS', class: 'num' },
        fps === null
          ? 'not available'
          : `${fps}${numOrNull(tel.fpsMin) !== null ? ` (min ${fmt(tel.fpsMin, 0)})` : ''}`,
      ),
      h(
        'td',
        { 'data-label': 'Ping (RTT)', class: 'num' },
        numOrNull(tel.rttP95Ms) === null
          ? 'not available'
          : `p50 ${fmt(tel.rttP50Ms, 0) ?? '?'} · p95 ${fmt(tel.rttP95Ms, 0)} ms`,
      ),
    );
  } else {
    cells.push(
      h('td', { colspan: '3', class: 'full muted', 'data-label': 'Telemetry' }, 'no telemetry (not shared)'),
    );
  }
  cells.push(
    h(
      'td',
      { class: 'r' },
      h('button', {
        type: 'button',
        class: 'btn small danger',
        text: 'Remove',
        'aria-label': `Remove ${name} from the test`,
        disabled: !lobby,
        title: lobby ? null : 'Players can be removed only in the lobby',
        onclick: () => act(() => post('/api/session/kick', { member: m.id }), `${name} removed.`),
      }),
    ),
  );
  return h('tr', null, cells);
}

function renderMatches(s) {
  const done = arr(s.matches).filter(isObj);
  const running = isObj(s.running) ? s.running : null;
  const rows = [...done];
  if (running && !done.some((m) => m.n === running.n)) rows.push({ ...running, __running: true });
  $('matches-wrap').hidden = rows.length === 0;
  if (!setSig($('matches-body'), JSON.stringify(rows))) return;
  $('matches-body').replaceChildren(
    ...rows.map((m) => {
      const human = numOrNull(m.humansAtStart);
      const target = numOrNull(m.targetHumans);
      const peak = pick(m, 'peakConnectedHumans', 'peakHumans');
      return h(
        'tr',
        null,
        h('td', { 'data-label': 'Match', class: 'num' }, `#${m.n ?? '?'}`),
        h(
          'td',
          { 'data-label': 'Humans (start / target)', class: 'num' },
          `${human ?? '?'} / ${target ?? '?'}`,
        ),
        h('td', { 'data-label': 'Bots', class: 'num' }, String(m.botsAtStart ?? '?')),
        h(
          'td',
          { 'data-label': 'Target' },
          m.belowTarget ? tagEl('warn', '○ below target (incomplete)') : tagEl('ok', '✓ on target'),
        ),
        h(
          'td',
          { 'data-label': 'Completed' },
          m.__running ? 'in progress' : m.completed ? '✓ yes' : tagEl('bad', '✕ no, cut short'),
        ),
        h('td', { 'data-label': 'Drops', class: 'num' }, String(m.drops ?? 0)),
        h('td', { 'data-label': 'Peak humans', class: 'num' }, String(peak ?? 'n/a')),
      );
    }),
  );
}

function renderLobby(s) {
  const sess = isObj(s.session) ? s.session : null;
  $('lobby-empty').hidden = !!sess;
  $('lobby-live').hidden = !sess;
  if (!sess) {
    hideRoomCode();
    return;
  }
  const counts = isObj(sess.counts) ? sess.counts : {};
  const target = numOrNull(counts.target) ?? numOrNull(sess.config && sess.config.humans) ?? 0;
  const connected = numOrNull(counts.connected) ?? 0;
  const ready = numOrNull(counts.ready) ?? 0;
  $('stat-connected').textContent = `${connected} / ${target}`;
  $('stat-ready').textContent = `${ready} / ${target}`;
  const bots = numOrNull(counts.botsExpected) ?? numOrNull(sess.config && sess.config.bots);
  $('stat-bots').textContent = bots === null ? 'not available' : String(bots);
  const botsNow = numOrNull(counts.botsIfStartedNow);
  $('stat-bots-now').textContent =
    botsNow !== null && sess.phase === 'lobby' ? `${botsNow} if you start now` : '';

  // phase badge
  const badge = $('phase-badge');
  badge.dataset.k = sess.phase;
  if (sess.phase === 'countdown') {
    const ms = numOrNull(sess.countdownMs);
    badge.textContent = ms === null ? 'Starting…' : `Starting in ${(ms / 1000).toFixed(1)} s`;
  } else
    badge.textContent =
      { lobby: 'Lobby', playing: 'Playing', results: 'Results' }[sess.phase] || String(sess.phase);
  const sub = [];
  if (sess.waitingForSlot) sub.push('Waiting for a free match slot on the server.');
  if (sess.announced === false) sub.push('Invited players cannot get a ticket yet.');
  if ((counts.extra || 0) > 0) sub.push(`${counts.extra} more than the target.`);
  if ((counts.disconnected || 0) > 0) sub.push(`${counts.disconnected} disconnected.`);
  $('phase-sub').textContent = sub.join(' ');

  // meter
  const meter = $('meter');
  const denom = Math.max(target, 1);
  meter.setAttribute('aria-valuemax', String(target));
  meter.setAttribute('aria-valuenow', String(ready));
  meter.setAttribute('aria-valuetext', `${ready} ready, ${connected} connected, of ${target} humans`);
  $('meter-conn').style.width = `${Math.min(100, (connected / denom) * 100)}%`;
  $('meter-ready').style.width = `${Math.min(100, (ready / denom) * 100)}%`;

  // room code
  if (roomRevealedFor !== sess.id) hideRoomCode();
  if (roomRevealed) $('room-code').textContent = sess.roomCode || 'not available';

  // actions
  const start = isObj(sess.start) ? sess.start : {};
  const strict = isObj(start.strict) ? start.strict : {};
  const fewer = isObj(start.fewer) ? start.fewer : {};
  const inLobby = sess.phase === 'lobby';
  const unready = $('allow-unready').checked;
  const enabled = (d) => inLobby && (d.ok === true || (unready && d.refusal === 'not_ready'));
  const canStrict = enabled(strict);
  const canFewer = enabled(fewer);
  $('start-btn').disabled = !canStrict;
  $('start-msg').textContent = canStrict || !inLobby ? '' : strict.message || 'Not ready to start yet.';
  $('fewer-btn').disabled = !canFewer;
  $('fewer-msg').textContent =
    canFewer || !inLobby || (fewer.message && fewer.message === strict.message) ? '' : fewer.message || '';
  $('cancel-btn').hidden = sess.phase !== 'countdown';
  $('back-btn').hidden = sess.phase !== 'results';
  $('rematch-btn').hidden = sess.phase !== 'results';

  // members
  const members = arr(sess.members).filter(isObj);
  $('members-empty').hidden = members.length > 0;
  $('members-table').hidden = members.length === 0;
  if (setSig($('members-body'), JSON.stringify([members, inLobby])))
    $('members-body').replaceChildren(...members.map((m) => memberRow(m, inLobby)));

  renderMatches(sess);
}

function hideRoomCode() {
  roomRevealed = false;
  roomRevealedFor = null;
  $('room-code').textContent = '';
  $('room-code-wrap').hidden = true;
  const b = $('room-reveal');
  b.textContent = 'Reveal room code';
  b.setAttribute('aria-expanded', 'false');
}

function toggleRoomCode() {
  const sess = state && state.session;
  if (!sess) return;
  if (roomRevealed) {
    hideRoomCode();
    return;
  }
  roomRevealed = true;
  roomRevealedFor = sess.id;
  $('room-code').textContent = sess.roomCode || 'not available';
  $('room-code-wrap').hidden = false;
  const b = $('room-reveal');
  b.textContent = 'Hide room code';
  b.setAttribute('aria-expanded', 'true');
}

async function startMatch(allowFewer) {
  const sess = state && state.session;
  if (!sess) return;
  const allowUnready = $('allow-unready').checked;
  if (allowFewer) {
    const fewer = (sess.start && sess.start.fewer) || {};
    const target =
      numOrNull(sess.counts && sess.counts.target) ?? numOrNull(sess.config && sess.config.humans) ?? '?';
    const sure = await confirmDialog({
      title: 'Start with fewer humans?',
      body: [
        `This will be recorded as INCOMPLETE for a ${target}-player test.`,
        numOrNull(fewer.humans) !== null
          ? `${fewer.humans} humans and ${fewer.bots ?? '?'} bots will play. The report cannot count as a full ${target}-player acceptance.`
          : 'The report cannot count as a full acceptance for this capacity.',
      ],
      confirm: 'Start, record as incomplete',
      danger: true,
    });
    if (!sure) return;
  }
  const r = await act(() => post('/api/session/start', { allowFewer, allowUnready }));
  if (r && r.ok) say('Starting the match.');
}

async function closeTest() {
  const sess = state && state.session;
  if (!sess) return;
  if (sess.phase === 'countdown' || sess.phase === 'playing') {
    const sure = await confirmDialog({
      title: 'Close the test?',
      body: [
        sess.phase === 'playing'
          ? 'A match is being played right now. Closing ends it and sends everybody out of the room.'
          : 'A countdown is running. Closing cancels it and sends everybody out of the room.',
      ],
      confirm: 'Close test',
      danger: true,
    });
    if (!sure) return;
  }
  await act(() => post('/api/session/close', {}), 'Test closed.');
}

// ---------------------------------------------------------------------------------------------
// 5. Live monitoring
// ---------------------------------------------------------------------------------------------
const T = THRESHOLDS;
const above = (warn, crit) => (v) => (crit !== undefined && v >= crit ? 'crit' : v >= warn ? 'warn' : 'ok');
const METRICS = [
  {
    key: 'cpu',
    title: 'Server CPU (% of one core)',
    unit: '%',
    digits: 0,
    level: above(T.cpu.warn, T.cpu.crit),
    text: { warn: `Over ${T.cpu.warn} % (warning)`, crit: `Over ${T.cpu.crit} % (critical)` },
    lines: [
      { v: T.cpu.warn, kind: 'warn' },
      { v: T.cpu.crit, kind: 'crit' },
    ],
    range: (lo, hi) => [0, Math.max(hi, 10)],
    refText: `Dashed: ${T.cpu.warn} % warn, ${T.cpu.crit} % critical`,
  },
  {
    key: 'rssMb',
    title: 'Server memory',
    unit: 'MB',
    digits: 0,
    range: (lo, hi) => [Math.max(0, lo - (hi - lo) * 0.5 - 5), hi + (hi - lo) * 0.25 + 5],
  },
  {
    key: 'tickHz',
    title: 'Tick rate',
    unit: 'Hz',
    digits: 1,
    level: (v) => (v < T.tickHz.warnBelow ? 'warn' : 'ok'),
    text: { warn: `Below ${T.tickHz.warnBelow} Hz (warning)` },
    lines: [{ v: T.tickHz.target, kind: '' }],
    range: (lo, hi) => [Math.min(50, lo), Math.max(61, hi)],
    refText: `Dashed: ${T.tickHz.target} Hz target; warns below ${T.tickHz.warnBelow}`,
  },
  {
    key: 'stepP99',
    title: 'Simulation step p99',
    unit: 'ms',
    digits: 1,
    level: above(T.stepP99.warn, T.stepP99.crit),
    text: { warn: `Over ${T.stepP99.warn} ms (warning)`, crit: `Over ${T.stepP99.crit} ms (critical)` },
    lines: [
      { v: T.stepP99.warn, kind: 'warn' },
      { v: T.stepP99.crit, kind: 'crit' },
      { v: T.stepP99.budget, kind: '' },
    ],
    range: (lo, hi) => [0, Math.max(hi, 1)],
    refText: `Dashed: ${T.stepP99.warn} warn, ${T.stepP99.crit} critical, ${T.stepP99.budget} ms frame budget`,
  },
  {
    key: 'latenessP99',
    title: 'Timer lateness p99',
    unit: 'ms',
    digits: 1,
    level: above(T.latenessP99.warn),
    text: { warn: `Over ${T.latenessP99.warn} ms (warning)` },
    lines: [{ v: T.latenessP99.warn, kind: 'warn' }],
    range: (lo, hi) => [0, Math.max(hi, 1)],
    refText: `Dashed: ${T.latenessP99.warn} ms warn`,
  },
  {
    key: 'loopP99',
    title: 'Event loop delay p99',
    unit: 'ms',
    digits: 1,
    level: above(T.loopP99.warn, T.loopP99.crit),
    text: { warn: `Over ${T.loopP99.warn} ms (warning)`, crit: `Over ${T.loopP99.crit} ms (critical)` },
    lines: [
      { v: T.loopP99.warn, kind: 'warn' },
      { v: T.loopP99.crit, kind: 'crit' },
    ],
    range: (lo, hi) => [0, Math.max(hi, 1)],
    refText: `Dashed: ${T.loopP99.warn} ms warn, ${T.loopP99.crit} ms critical`,
  },
  {
    key: 'outKBps',
    title: 'Game traffic out',
    unit: 'KB/s',
    digits: 0,
    range: (lo, hi) => [0, Math.max(hi, 1)],
  },
  {
    key: 'inMsgsPerSec',
    title: 'Game messages in',
    unit: 'msg/s',
    digits: 0,
    range: (lo, hi) => [0, Math.max(hi, 1)],
  },
  {
    key: 'connected',
    title: 'Connected humans',
    unit: '',
    digits: 0,
    range: (lo, hi) => [0, Math.max(hi, 2)],
  },
];

const VB_W = 300;
const VB_H = 64;
const sparks = [];

function buildSparks() {
  const grid = $('spark-grid');
  for (const m of METRICS) {
    const svg = svgEl('svg', { viewBox: `0 0 ${VB_W} ${VB_H}`, preserveAspectRatio: 'none', role: 'img' });
    const bands = svgEl('g');
    const refs = svgEl('g');
    const base = svgEl('line', { class: 'base', x1: 0, x2: VB_W, y1: VB_H - 0.5, y2: VB_H - 0.5 });
    const line = svgEl('path', { class: 'line', d: '' });
    line.setAttribute('stroke-linecap', 'round');
    svg.append(bands, base, refs, line);
    const now = h('span', { class: 'spark-now num' });
    const foot = h('span', { class: 'num' });
    const flag = h('div', { class: 'spark-flag' });
    const card = h(
      'div',
      { class: 'spark', dataset: { level: 'ok', metric: m.key } },
      h('div', { class: 'spark-head' }, h('span', { class: 'spark-title', text: m.title }), now),
      svg,
      h('div', { class: 'spark-foot' }, foot, h('span', { text: '3 min → now' })),
      flag,
      m.refText ? h('div', { class: 'spark-foot' }, h('span', { text: m.refText })) : null,
    );
    grid.append(card);
    sparks.push({ m, card, svg, bands, refs, line, now, foot, flag });
  }
}

function renderSparks(live) {
  const points = arr(isObj(live) ? live.points : null).filter(isObj);
  const tOf = points.map((p, i) => numOrNull(p.t) ?? i);
  const tMax = tOf.length ? tOf[tOf.length - 1] : 0;
  const x = (i) => ((tOf[i] - (tMax - WINDOW_SECONDS)) / WINDOW_SECONDS) * VB_W;

  // contiguous "playing" bands, shared by every chart
  const bandRanges = [];
  let start = null;
  points.forEach((p, i) => {
    if (p.phase === 'playing' && start === null) start = i;
    if ((p.phase !== 'playing' || i === points.length - 1) && start !== null) {
      bandRanges.push([x(start), x(p.phase === 'playing' ? i : i - 1)]);
      start = null;
    }
  });

  for (const s of sparks) {
    const m = s.m;
    const vals = points.map((p) => numOrNull(p[m.key]));
    const present = vals.filter((v) => v !== null);
    const last = vals.length ? vals[vals.length - 1] : null;
    const min = present.length ? Math.min(...present) : null;
    const max = present.length ? Math.max(...present) : null;

    s.now.replaceChildren(
      last === null
        ? h('span', { class: 'na', text: 'not available' })
        : h('span', null, fmt(last, m.digits), m.unit ? h('small', { text: ` ${m.unit}` }) : null),
    );
    s.foot.textContent =
      present.length === 0
        ? 'min / max: not available'
        : `min ${fmt(min, m.digits)} · max ${fmt(max, m.digits)}${m.unit ? ` ${m.unit}` : ''}`;

    const level = last !== null && m.level ? m.level(last) : 'ok';
    s.card.dataset.level = level;
    s.flag.textContent =
      level === 'ok' ? '' : `${level === 'crit' ? '✕' : '!'} ${m.text[level] || m.text.warn}`;

    const [lo, hi] = m.range(min ?? 0, max ?? 0);
    const span = hi - lo || 1;
    const y = (v) => VB_H - 2 - ((v - lo) / span) * (VB_H - 4);

    let d = '';
    let pen = false;
    vals.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
      pen = true;
    });
    s.line.setAttribute('d', d.trim());

    s.refs.replaceChildren(
      ...arr(m.lines)
        .filter((l) => l.v >= lo && l.v <= hi)
        .map((l) =>
          svgEl('line', {
            class: `ref ${l.kind}`,
            x1: 0,
            x2: VB_W,
            y1: y(l.v).toFixed(1),
            y2: y(l.v).toFixed(1),
          }),
        ),
    );
    s.bands.replaceChildren(
      ...bandRanges.map(([a, b]) =>
        svgEl('rect', {
          class: 'band',
          x: a.toFixed(1),
          y: 0,
          width: Math.max(b - a, 1).toFixed(1),
          height: VB_H,
        }),
      ),
    );
    s.svg.setAttribute(
      'aria-label',
      `${m.title}: ${last === null ? 'not available' : `now ${fmt(last, m.digits)} ${m.unit}`}` +
        (present.length ? `, min ${fmt(min, m.digits)}, max ${fmt(max, m.digits)}` : '') +
        ' over the last 3 minutes.',
    );
  }
}

function renderDocker(infra) {
  const dock = isObj(infra.docker) ? infra.docker : null;
  const services = arr(infra.services).filter(isObj);
  const names = [...services.map((s) => s.name)];
  if (dock) for (const k of Object.keys(dock)) if (k !== 'at' && !names.includes(k)) names.push(k);
  const sig = JSON.stringify([services, dock]);
  $('docker-note').textContent =
    dock && dock.at ? `Container stats sampled ${ago(dock.at)}.` : 'Container stats: not available.';
  if (!setSig($('docker-body'), sig)) return;
  if (names.length === 0) {
    $('docker-body').replaceChildren(
      h('tr', null, h('td', { colspan: '4', class: 'full muted', text: 'not available' })),
    );
    return;
  }
  $('docker-body').replaceChildren(
    ...names.map((n) => {
      const sv = services.find((s) => s.name === n);
      const d = dock && isObj(dock[n]) ? dock[n] : null;
      const state = sv
        ? [sv.state, sv.health === 'none' ? '' : sv.health].filter(Boolean).join(' · ')
        : 'not available';
      const healthy =
        sv && sv.state === 'running' && (!sv.health || sv.health === 'healthy' || sv.health === 'none');
      const mem = d && numOrNull(d.memMb) !== null ? d : null;
      const pct = mem && numOrNull(mem.memLimitMb) ? Math.min(100, (mem.memMb / mem.memLimitMb) * 100) : null;
      return h(
        'tr',
        null,
        h('td', { 'data-label': 'Service' }, h('strong', { text: n })),
        h(
          'td',
          { 'data-label': 'State' },
          sv
            ? tagEl(healthy ? 'ok' : 'bad', `${healthy ? '✓' : '✕'} ${state}`)
            : h('span', { class: 'muted', text: state }),
        ),
        h(
          'td',
          { 'data-label': 'CPU', class: 'num' },
          d && numOrNull(d.cpuPercent) !== null
            ? `${fmt(d.cpuPercent, 1)} %`
            : h('span', { class: 'muted', text: 'not available' }),
        ),
        h(
          'td',
          { 'data-label': 'Memory', class: 'num' },
          mem
            ? [
                `${fmt(mem.memMb, 0)} MB${numOrNull(mem.memLimitMb) ? ` of ${fmt(mem.memLimitMb, 0)} MB` : ''}`,
                pct === null
                  ? null
                  : h(
                      'span',
                      { class: 'membar', 'aria-hidden': 'true' },
                      h('span', { style: `width:${pct.toFixed(0)}%` }),
                    ),
              ]
            : h('span', { class: 'muted', text: 'not available' }),
        ),
      );
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// 6. Testers
// ---------------------------------------------------------------------------------------------
function stepIndex(status) {
  const i = STEPS.indexOf(status);
  return i < 0 ? 0 : i;
}

function stepper(status) {
  const cur = stepIndex(status);
  return h(
    'div',
    null,
    h(
      'ol',
      { class: 'stepper', 'aria-label': `Progress: ${STEP_LABELS[cur]}, step ${cur + 1} of ${STEPS.length}` },
      ...STEP_LABELS.map((label, i) =>
        h(
          'li',
          { class: i < cur ? 'done' : i === cur ? 'current' : '' },
          h('span', { class: 'dot', 'aria-hidden': 'true', text: i <= cur ? '✓' : '' }),
          h('span', { text: label }),
        ),
      ),
    ),
    h('span', { class: 'step-text', text: `${titleCase(STEP_LABELS[cur])} (${cur + 1} of ${STEPS.length})` }),
  );
}

function renderTesterRows() {
  const q = $('tester-filter').value.trim().toLowerCase();
  const all = testers.list;
  const shown = all.filter(
    (t) =>
      !q ||
      String(t.email || '')
        .toLowerCase()
        .includes(q) ||
      String(t.id || '')
        .toLowerCase()
        .includes(q) ||
      String(STEP_LABELS[stepIndex(t.status)]).includes(q),
  );
  const counts = STEPS.map(
    (st, i) => `${all.filter((t) => stepIndex(t.status) === i).length} ${STEP_LABELS[i]}`,
  );
  $('tester-summary').textContent =
    `${all.length} tester${all.length === 1 ? '' : 's'}` +
    (all.length ? ` · ${counts.join(' · ')}` : '') +
    (q ? ` · showing ${shown.length}` : '');

  $('testers-table').hidden = shown.length === 0;
  const empty = $('testers-empty');
  empty.hidden = shown.length > 0;
  empty.textContent = all.length
    ? 'No tester matches the filter.'
    : 'No testers yet. Paste email addresses above and press Add.';

  const sig = JSON.stringify([shown, Math.floor(Date.now() / 30000)]);
  if (!setSig($('testers-body'), sig)) return;
  $('testers-body').replaceChildren(
    ...shown.map((t) =>
      h(
        'tr',
        null,
        h('td', { 'data-label': 'ID', class: 'num' }, String(t.id ?? '')),
        h('td', { 'data-label': 'Email' }, String(t.email ?? '')),
        h('td', { 'data-label': 'Progress', class: 'progress-cell' }, stepper(t.status)),
        h(
          'td',
          { 'data-label': 'Last seen' },
          t.lastSeen ? h('span', { title: fmtDate(t.lastSeen), text: ago(t.lastSeen) }) : 'never',
        ),
        h(
          'td',
          { 'data-label': 'On Cloudflare list' },
          t.inCloudflareList === false
            ? tagEl('warn', '✕ no: needs restart')
            : t.inCloudflareList === true
              ? tagEl('ok', '✓ yes')
              : h('span', { class: 'muted', text: 'not available' }),
        ),
        h(
          'td',
          { class: 'r' },
          h(
            'div',
            { class: 'row-actions' },
            h('button', {
              type: 'button',
              class: 'btn small',
              text: 'Copy invitation',
              'aria-label': `Copy invitation for tester ${t.id}`,
              onclick: (e) => copyInvitation(t, e.currentTarget),
            }),
            h('button', {
              type: 'button',
              class: 'btn small danger',
              text: 'Remove',
              'aria-label': `Remove tester ${t.id}`,
              onclick: () => removeTester(t),
            }),
          ),
        ),
      ),
    ),
  );
}

function renderRestartCallout() {
  const stale = testers.stale || !!(state && state.infra && state.infra.cloudflareListStale);
  $('restart-callout').hidden = !stale;
}

async function loadTesters() {
  try {
    const r = await api('/api/testers');
    if (!r.ok || !isObj(r.data)) return;
    testers = { list: arr(r.data.testers).filter(isObj), stale: r.data.cloudflareListStale === true };
    renderTesterRows();
    renderRestartCallout();
  } catch {
    /* the next poll retries */
  }
}

const emailLabel = (x) => (typeof x === 'string' ? x : isObj(x) ? String(x.email ?? x.id ?? '') : String(x));

async function addTesters(e) {
  e.preventDefault();
  const text = $('add-emails').value;
  if (!text.trim()) {
    $('add-result').textContent = 'Paste at least one email address first.';
    return;
  }
  const r = await act(() => post('/api/testers/add', { emails: text }));
  if (!r || !r.ok || !isObj(r.data)) return;
  const added = arr(r.data.added);
  const already = arr(r.data.already);
  const bad = arr(r.data.bad);
  $('add-result').textContent =
    `Added ${added.length}, already on the list ${already.length}, not valid ${bad.length}.`;
  const lines = [];
  if (added.length)
    lines.push(
      h('p', null, h('strong', { text: `Added (${added.length}): ` }), added.map(emailLabel).join(', ')),
    );
  if (already.length)
    lines.push(
      h(
        'p',
        null,
        h('strong', { text: `Already on the list (${already.length}): ` }),
        already.map(emailLabel).join(', '),
      ),
    );
  if (bad.length)
    lines.push(
      h(
        'p',
        { class: 'muted' },
        tagEl('warn', `Not valid (${bad.length})`),
        ' ',
        bad.map(emailLabel).join(', '),
      ),
    );
  $('add-lists').replaceChildren(...lines);
  if (bad.length === 0) $('add-emails').value = '';
  if (r.data.restartNeeded) testers.stale = true;
  await loadTesters();
}

async function copyInvitation(t, btn) {
  try {
    const r = await api(`/api/testers/${encodeURIComponent(t.id)}/invitation`);
    if (!r.ok || !isObj(r.data)) {
      say(
        r.status === 404
          ? 'The invitation needs the tunnel to be running (it contains the address).'
          : errorText(r),
        'bad',
      );
      return;
    }
    const d = r.data;
    const text = d.text || [d.link, d.inviteCode].filter(Boolean).join('\n');
    if (!text) {
      say('The server sent no invitation text.', 'bad');
      return;
    }
    await copyText(text, btn);
  } catch {
    say('Control Centre not reachable.', 'bad');
  }
}

async function removeTester(t) {
  const sure = await confirmDialog({
    title: `Remove tester ${t.id}?`,
    body: [
      `${t.email || 'This tester'} will lose their private link and invite code at once.`,
      "Cloudflare's own email list only changes the next time you stop and start.",
    ],
    confirm: 'Remove tester',
    danger: true,
  });
  if (!sure) return;
  await act(() => post('/api/testers/remove', { id: t.id }), 'Tester removed.');
  await loadTesters();
}

// ---------------------------------------------------------------------------------------------
// 7. Reports & history
// ---------------------------------------------------------------------------------------------
const VERDICT_ICON = { PASS: '✓', WARNING: '⚠', FAIL: '✕', INCOMPLETE: '○' };

function renderHistory(list) {
  const rows = arr(list).filter(isObj);
  $('history-empty').hidden = rows.length > 0;
  $('history-table').hidden = rows.length === 0;
  if (!setSig($('history-body'), JSON.stringify([rows, selectedReport]))) return;
  const na = (v, digits, unit) => (numOrNull(v) === null ? 'n/a' : `${fmt(v, digits)}${unit}`);
  $('history-body').replaceChildren(
    ...rows.map((t) => {
      const id = encodeURIComponent(String(t.id));
      const verdict = String(t.verdict || '').toUpperCase();
      return h(
        'tr',
        {
          class: `clickable${selectedReport === t.id ? ' selected' : ''}`,
          onclick: (e) => !e.target.closest('a,button') && openReport(t),
        },
        h('td', { 'data-label': 'Date' }, fmtDate(t.date)),
        h(
          'td',
          { 'data-label': 'Capacity' },
          h('strong', { text: `${t.targetHumans ?? '?'}-player` }),
          ' ',
          h('span', { class: 'muted', text: t.label || t.preset || '' }),
          t.final === false ? [' ', tagEl('warn', 'in progress')] : null,
        ),
        h(
          'td',
          { 'data-label': 'Evidence' },
          h('span', {
            class: 'evidence',
            dataset: { e: t.evidence === 'simulated' ? 'simulated' : 'real' },
            text: t.evidence === 'simulated' ? 'SIMULATED' : 'REAL',
          }),
        ),
        h(
          'td',
          { 'data-label': 'Verdict' },
          h('span', {
            class: 'verdict',
            dataset: { v: verdict },
            text: `${VERDICT_ICON[verdict] || '?'} ${verdict || 'n/a'}`,
          }),
        ),
        h('td', { 'data-label': 'Capacity result' }, String(t.capacityResult ?? 'n/a')),
        h(
          'td',
          { 'data-label': 'Humans', class: 'num' },
          `${t.humansAtStart ?? '?'} / ${t.targetHumans ?? '?'}`,
        ),
        h('td', { 'data-label': 'Peak', class: 'num' }, String(t.peakHumans ?? 'n/a')),
        h('td', { 'data-label': 'CPU p95', class: 'num' }, na(t.cpuP95, 0, ' %')),
        h('td', { 'data-label': 'Min tick', class: 'num' }, na(t.tickHzMin, 1, ' Hz')),
        h('td', { 'data-label': 'RTT p95', class: 'num' }, na(t.rttP95, 0, ' ms')),
        h(
          'td',
          { 'data-label': 'Report' },
          h(
            'div',
            { class: 'row-actions' },
            h('button', {
              type: 'button',
              class: 'btn small',
              text: 'View',
              'aria-label': `View report ${t.id}`,
              onclick: () => openReport(t),
            }),
            ...['md', 'json', 'csv'].map((ext) =>
              h('a', {
                href: `/api/tests/${id}/report.${ext}`,
                download: `${t.id}.${ext}`,
                text: `.${ext}`,
                'aria-label': `Download report ${t.id} as .${ext}`,
              }),
            ),
          ),
        ),
      );
    }),
  );
}

async function openReport(t) {
  selectedReport = t.id;
  $('report-view').hidden = false;
  $('report-title').textContent = `Report ${t.id}`;
  $('report-pre').textContent = 'Loading…';
  $('report-feedback').replaceChildren();
  renderHistory(state ? state.history : history);
  try {
    const r = await api(`/api/tests/${encodeURIComponent(t.id)}/report.md`, { as: 'text' });
    $('report-pre').textContent =
      r.ok && typeof r.data === 'string' ? r.data : 'The report could not be loaded.';
  } catch {
    $('report-pre').textContent = 'The report could not be loaded.';
  }
  await showFeedback(t);
  $('report-view').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

const SMOOTH_WORDS = { yes: 'smooth', some_lag: 'some lag', lot_of_lag: 'a lot of lag' };

/** The players' feedback of one report. Comments are what strangers typed: text nodes only, never markup. */
async function showFeedback(t) {
  let report = null;
  try {
    const r = await api(`/api/tests/${encodeURIComponent(t.id)}/report.json`);
    if (r.ok && isObj(r.data)) report = r.data;
  } catch {
    /* the Markdown report above still shows it */
  }
  if (selectedReport !== t.id) return;
  const f = report && isObj(report.feedback) ? report.feedback : null;
  const box = [h('h4', { text: 'Player feedback' })];
  if (!f || !f.count) box.push(h('p', { class: 'muted', text: 'No player sent feedback for this match.' }));
  else {
    const sm = f.smooth || {};
    const c = f.controlsOk || {};
    box.push(
      h('p', {
        text: `${f.count} response${f.count === 1 ? '' : 's'} · average ${f.averageRating} of 5 · smooth ${sm.yes ?? 0}, some lag ${sm.someLag ?? 0}, a lot of lag ${sm.lotOfLag ?? 0} · controls ok ${c.yes ?? 0}, not ok ${c.no ?? 0}`,
      }),
      h(
        'ul',
        null,
        ...arr(f.entries).map((e) =>
          h(
            'li',
            null,
            h('strong', { text: `${e.player}: ${e.rating}/5` }),
            ` · ${SMOOTH_WORDS[e.smooth] || 'n/a'} · controls ${e.controlsOk ? 'ok' : 'not ok'}`,
            e.comment ? h('q', { class: 'fb-comment', text: e.comment }) : null,
          ),
        ),
      ),
    );
  }
  $('report-feedback').replaceChildren(...box);
}

function closeReport() {
  selectedReport = null;
  $('report-view').hidden = true;
  $('report-pre').textContent = '';
  $('report-feedback').replaceChildren();
  renderHistory(state ? state.history : history);
}

// ---------------------------------------------------------------------------------------------
// 8. Harness
// ---------------------------------------------------------------------------------------------
function renderHarness(hr) {
  const h0 = isObj(hr) ? hr : { state: 'idle' };
  const running = h0.state === 'running';
  $('harness-run').disabled = running;
  $('harness-cancel').disabled = !running;
  $('harness-preset').disabled = running;
  $('harness-drop').disabled = running;
  const parts = [];
  parts.push(
    { idle: 'Idle.', running: 'Running.', done: 'Done.', failed: 'Failed.' }[h0.state] || String(h0.state),
  );
  if (running || h0.state === 'done' || h0.state === 'failed') {
    if (numOrNull(h0.clients) !== null)
      parts.push(`${h0.joined ?? 0} of ${h0.clients} simulated clients joined, ${h0.ready ?? 0} ready.`);
  }
  if (h0.message) parts.push(String(h0.message));
  $('harness-status').textContent = parts.join(' ');
}

function runHarness() {
  const preset = $('harness-preset').value;
  if (!preset) return;
  const drop = Number($('harness-drop').value);
  return act(
    () =>
      post('/api/harness/run', {
        preset,
        dropSeconds: Number.isFinite(drop) && drop > 0 ? Math.round(drop) : 0,
      }),
    'Simulated test started.',
  );
}

// ---------------------------------------------------------------------------------------------
// Render everything, poll loop
// ---------------------------------------------------------------------------------------------
function render() {
  if (!state) return;
  renderHeader(state);
  renderWarnings(state);
  renderPick(state);
  renderLobby(state);
  renderSparks(state.live);
  renderDocker(isObj(state.infra) ? state.infra : {});
  renderRestartCallout();
  history = arr(state.history);
  renderHistory(history);
  renderHarness(state.harness);
}

function renderConnection() {
  const down = net.failures >= FAILURES_BEFORE_BANNER;
  $('conn-banner').hidden = !down;
  document.body.classList.toggle('stale', down);
}

async function pollOnce() {
  if (net.ctl) net.ctl.abort();
  const ctl = new AbortController();
  net.ctl = ctl;
  const timeout = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const r = await api('/api/state', { signal: ctl.signal });
    if (r.ok && isObj(r.data)) {
      net.failures = 0;
      setUnauthorized(false);
      state = r.data;
      const sn = Date.parse(state.now);
      if (Number.isFinite(sn)) clockSkew = sn - Date.now();
      render();
      net.polls += 1;
      if (net.polls % TESTERS_EVERY_N_POLLS === 1) loadTesters();
      if (!presetsInfo) loadPresets();
    } else if (r.status !== 401) {
      net.failures += 1;
    }
  } catch {
    // A request replaced by a newer one is not a failure; a timeout or a network error is.
    if (net.ctl === ctl) net.failures += 1;
  } finally {
    clearTimeout(timeout);
    if (net.ctl === ctl) net.ctl = null;
    renderConnection();
  }
}

function schedule() {
  clearTimeout(net.timer);
  net.timer = setTimeout(
    async () => {
      await pollOnce();
      schedule();
    },
    document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS,
  );
}

function refreshNow() {
  clearTimeout(net.timer);
  pollOnce().finally(schedule);
}

// ---------------------------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------------------------
function initCollapsibles() {
  const saved = uiStore.read();
  const collapsed = isObj(saved.collapsed) ? saved.collapsed : {};
  for (const d of document.querySelectorAll('details.card')) {
    if (collapsed[d.id] === true) d.open = false;
    d.addEventListener('toggle', () => {
      const cur = uiStore.read();
      const c = isObj(cur.collapsed) ? cur.collapsed : {};
      if (d.open) delete c[d.id];
      else c[d.id] = true;
      uiStore.write({ ...cur, collapsed: c });
    });
  }
}

function init() {
  initCollapsibles();
  buildSparks();
  renderSparks(null);
  renderTesterRows();

  $('stop-btn').addEventListener('click', safeStop);
  $('copy-url').addEventListener('click', (e) => {
    const url = e.currentTarget.dataset.url;
    if (url) copyText(url, e.currentTarget);
  });
  $('config-form').addEventListener('change', onFormChange);
  $('config-form').addEventListener('submit', (e) => e.preventDefault());
  $('custom-humans').addEventListener('input', updateCustomMessage);
  $('custom-bots').addEventListener('input', updateCustomMessage);
  $('custom-apply').addEventListener('click', applyCustom);
  updateCustomMessage();

  $('room-reveal').addEventListener('click', toggleRoomCode);
  $('room-copy').addEventListener('click', (e) => copyText($('room-code').textContent, e.currentTarget));
  $('start-btn').addEventListener('click', () => startMatch(false));
  $('fewer-btn').addEventListener('click', () => startMatch(true));
  $('allow-unready').addEventListener('change', () => state && renderLobby(state));
  $('cancel-btn').addEventListener('click', () =>
    act(() => post('/api/session/cancel', {}), 'Countdown cancelled.'),
  );
  $('back-btn').addEventListener('click', () =>
    act(() => post('/api/session/lobby', {}), 'Back in the lobby.'),
  );
  $('rematch-btn').addEventListener('click', () =>
    act(() => post('/api/session/lobby', {}), 'Back in the lobby with the same settings.'),
  );
  $('close-btn').addEventListener('click', closeTest);

  $('add-form').addEventListener('submit', addTesters);
  $('tester-filter').addEventListener('input', () => {
    $('testers-body').__sig = null;
    renderTesterRows();
  });

  $('report-close').addEventListener('click', closeReport);
  $('harness-run').addEventListener('click', runHarness);
  $('harness-cancel').addEventListener('click', () =>
    act(() => post('/api/harness/cancel', {}), 'Simulated test cancelled.'),
  );

  document.addEventListener('visibilitychange', () => {
    if (document.hidden)
      hideRoomCode(); // the secret does not stay on a screen nobody is looking at
    else refreshNow();
    schedule();
  });
  setInterval(renderUptime, 1000);

  loadPresets();
  pollOnce().finally(schedule);
}

init();
