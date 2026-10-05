#!/usr/bin/env node
// Does the mechanical part of turning a codegen draft into a spec, and lists what still needs
// a person's judgment. See "Converting a draft (agents)" in e2e/README.md.
//
//   node scripts/e2e-convert-draft.mjs e2e/drafts/<draft>.spec.ts <name> [options]
//
// Writes e2e/<name>.spec.ts (refuses to overwrite it without --force) and prints one line per
// thing to check, each with its line in the new spec. Reads e2e/recordings/<recording>.json (if
// it exists) and the other specs in e2e/ to make some of the calls itself.
//   --recording <name>  recording to replay (default: <name>)
//   --checkpoints       write the suggested checkpoints as real calls, not TODO comments
//   --force             overwrite e2e/<name>.spec.ts
//   --stdout            print the spec instead of writing it
//   --verbose           print the reasoning behind each note under it
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Calls that act on a locator; everything before the last one is the locator.
const ACTIONS = new Set(['press', 'click', 'dblclick', 'fill', 'check', 'uncheck', 'selectOption', 'hover', 'type', 'pressSequentially']);
// Roles a key press can come from. A press codegen recorded on anything else (a heading, a
// container div) came from whatever had focus, which codegen couldn't name.
const FOCUSABLE_ROLES = new Set(['button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'searchbox', 'menuitem', 'tab', 'option', 'switch', 'slider', 'spinbutton']);
const TOGGLE_KEYS = new Set(['Enter', ' ', 'Space']);
const TAB_KEYS = new Set(['Tab', 'Shift+Tab']);
const RESERVED = new Set(['page', 'key', 'bus', 'vehicle', 'routeBus', 'stop', 'checkpoint', 'expect', 'test', 'body']);
// The sidebar heading once a page has loaded (src/components/views). A draft's click before the
// first Tab is often on "Loading..." or a container div; the heading is there in every run.
const PAGE_HEADINGS = { location: 'Nearby:', route: 'Routes:', stop: 'Stops:' };

// Splits `s` at top-level `sep`, skipping over strings (names can hold unbalanced brackets) and
// nested brackets.
function splitTop(s, sep) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === sep && depth === 0) {
      parts.push(s.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(s.slice(start));
  return parts;
}

// Splits `page.getByRole('x', { name: 'a (b' }).first().press('Tab')` into its top-level calls.
export function splitChain(expr) {
  return splitTop(expr, '.').map((p) => {
    const m = /^(\w+)(?:\(([\s\S]*)\))?$/.exec(p.trim());
    return m ? { name: m[1], args: m[2], text: p.trim() } : { name: p.trim(), args: undefined, text: p.trim() };
  });
}

// A line without its trailing // comment (outside strings).
function stripComment(line) {
  let quote = null;
  for (let j = 0; j < line.length; j++) {
    const c = line[j];
    if (quote) {
      if (c === '\\') j++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '/' && line[j + 1] === '/') return line.slice(0, j).trimEnd();
  }
  return line;
}

// One statement per entry, with the line it started on. Comments are their own entries when
// they stand alone, and dropped inside a statement.
function statements(source) {
  const out = [];
  let buf = '';
  let line = 0;
  source.split('\n').forEach((raw, i) => {
    const text = raw.trim();
    if (!buf && text.startsWith('//')) {
      out.push({ text, line: i + 1 });
      return;
    }
    const code = stripComment(text);
    if (!buf) line = i + 1;
    buf += (buf && code ? ' ' : '') + code;
    let depth = 0;
    let quote = null;
    for (let j = 0; j < buf.length; j++) {
      const c = buf[j];
      if (quote) {
        if (c === '\\') j++;
        else if (c === quote) quote = null;
      } else if (c === "'" || c === '"' || c === '`') quote = c;
      else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
    }
    // The test's opening line leaves its brackets open; it's dropped anyway.
    if (buf.endsWith('{') && /^test\(/.test(buf) || (depth <= 0 && (buf.endsWith(';') || buf === ''))) {
      if (buf) out.push({ text: norm(buf), line });
      buf = '';
    }
  });
  if (buf) out.push({ text: norm(buf), line });
  return out;
}

// One spelling per expression, however it was wrapped: `getByRole('x', {\n name: 'y',\n })`
// and `getByRole('x', { name: 'y' })` compare equal.
const norm = (s) =>
  s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/,\s*([}\]])/g, ' $1').replace(/,\s*\)/g, ')');

const stringArg = (args, key) => {
  const m = new RegExp(`${key}:\\s*(['"])((?:\\\\.|(?!\\1).)*)\\1`).exec(args ?? '');
  return m?.[2];
};
const firstString = (args) => /^\s*(['"])((?:\\.|(?!\1).)*)\1/.exec(args ?? '')?.[2];
const str = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

// A draft locator, short enough for a one-line note.
const quote = (expr) => {
  const e = expr.replace(/^page\./, '');
  return e.length > 70 ? `${e.slice(0, 67)}...` : e;
};

// What a locator expression points at, as far as the text says.
function describeLocator(expr) {
  const calls = splitChain(expr).slice(1);
  const info = { expr, role: undefined, name: undefined, css: [], position: undefined, hasText: undefined, exact: false };
  for (const c of calls) {
    if (c.name === 'getByRole') {
      info.role = firstString(c.args);
      info.name = stringArg(c.args, 'name');
      info.description = stringArg(c.args, 'description');
      info.exact = /exact:\s*true/.test(c.args);
    } else if (c.name === 'locator') info.css.push(firstString(c.args));
    else if (c.name === 'getByText' || c.name === 'getByLabel' || c.name === 'getByTitle') info.name = firstString(c.args);
    else if (c.name === 'filter') info.hasText = stringArg(c.args, 'hasText');
    else if (c.name === 'first') info.position = 'first()';
    else if (c.name === 'last') info.position = 'last()';
    else if (c.name === 'nth') info.position = `nth(${c.args})`;
  }
  info.isBody = calls.length === 1 && info.css[0] === 'body';
  info.isMap = info.css.includes('#map');
  info.vehicleId = info.role === 'link' && /^\d+$/.test(info.name ?? '') ? info.name : undefined;
  info.focusable = info.isBody || FOCUSABLE_ROLES.has(info.role) || info.css.some((s) => /^(a|button|input|select|textarea)\b/.test(s ?? ''));
  // A route page lists each stop under a generated id that starts with the stop's full name.
  info.idName = info.css.map((s) => /^\[id="(.+)_[^_]+_[^_]+_undefined"\]$/.exec(s ?? '')?.[1]).find(Boolean);
  return info;
}

// A direction toggle's parts: route cards and route pages carry the agency
// ("Toggle MTA NYCT_B63 to BAY"), stop cards don't ("Toggle M15 to PIKE ST").
const directionOf = (name) => {
  const m = /^Toggle (?:(.+?)_)?(\S+) to (.+?)(?: Open \/ Closed)?$/.exec(name ?? '');
  return m && { agency: m[1], route: m[2], destination: m[3] };
};

// A readable const name for a locator; the reviewer may still rename it.
export function nameFor(info) {
  const n = info.name ?? info.hasText ?? info.css.at(-1) ?? 'element';
  if (/^Toggle favorites status for/i.test(n)) return 'favorite';
  if (/^Toggle Service Alert/i.test(n)) return 'alert';
  let s = n
    .replace(/^Toggle\s+/i, '')
    .replace(/^MTA NYCT_/, '')
    .replace(/^view full\s+/i, 'view ')
    .replace(/\s*Open \/ Closed\s*$/i, '')
    .replace(/\s*\(currently.*$/i, '');
  let words = s.match(/[A-Za-z0-9]+/g) ?? ['element'];
  if (words.length > 1 && words[0] === words[1]) words.splice(1, 1);
  if (/^\d{6}$/.test(words[0])) words = ['stop', words[0]];
  else if (/^\d/.test(words[0])) words.unshift(info.role ?? 'el');
  words = words.slice(0, 3);
  const camel = words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join('');
  return RESERVED.has(camel) ? `${camel}El` : camel;
}

// stop401778 -> stop-401778, but m15ToSouth -> m15-to-south.
const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Za-z]{4,})(\d)/g, '$1-$2').toLowerCase();

// Live data in a locator: what a later recording can show differently.
function liveData(info) {
  const text = [info.name, info.description, info.hasText].filter(Boolean).join(' ');
  if (info.vehicleId) return `vehicle ID "${info.vehicleId}", with no toggle before it to count from; name it by position by hand`;
  if (/\bVehicle \d+/.test(text)) return `vehicle ID in "${text.slice(0, 60)}"`;
  if (/\b\d{1,2}:\d{2}\b|\bminutes?\b|\bmins?\b|\bapproaching\b|\bstops? away\b|\bmiles? away\b|\bat stop\b/i.test(text))
    return `time or distance in "${text.slice(0, 60)}"`;
  if (/\(\d+\)|\b\d+ (stops|buses|routes|alerts|results)\b/i.test(text)) return `count in "${text.slice(0, 60)}"`;
  if (/Loading/i.test(text)) return `loading state "${text.slice(0, 60)}"`;
  return undefined;
}

// Locators that match (or matched) more than one element, or depend on page structure.
function ambiguity(info) {
  const out = [];
  if (info.position) out.push(`${info.position}: the name matches several elements; check the position is stable, or scope it`);
  if (info.css.some((s) => /:nth-child|>/.test(s ?? ''))) out.push('CSS path: breaks with any layout change; use a role and name');
  if (info.css.some((s) => /_undefined"?\]?$|\[id="/.test(s ?? ''))) out.push('generated id: use the link name, scoped to its direction');
  if (info.css[0] === 'div' && info.hasText !== undefined) out.push('container div matched by its text');
  return out;
}

// What a recording can tell the converter: each direction's full stop names, and which
// response holds what.
function recordingFacts(recording) {
  const responses = recording?.responses ?? {};
  const keys = Object.keys(responses);
  const text = new Map(keys.map((k) => [k, responses[k].map((r) => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body))).join('\n')]));
  const directions = [];
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v.directions))
      for (const d of v.directions)
        if (Array.isArray(d.stops)) directions.push({ route: v.shortName ?? String(v.id ?? '').split('_').pop(), destination: d.destination ?? '', stops: d.stops.map((s) => s.name) });
    Object.values(v).forEach(walk);
  };
  for (const list of Object.values(responses)) for (const r of list) walk(r.body);
  const param = (k, p) => new URLSearchParams(k.split('?')[1] ?? '').get(p) ?? '';
  return {
    present: keys.length > 0,
    // The response the page itself renders from: the first one requested.
    primary: keys[0],
    // Stop names under the direction a toggle opens (both directions list some of the same names).
    stopsUnder(toggleName) {
      const d = directionOf(toggleName);
      if (!d) return undefined;
      const names = directions.filter((x) => x.route === d.route && x.destination.startsWith(d.destination)).flatMap((x) => x.stops);
      return names.length ? [...new Set(names)] : undefined;
    },
    vehicleMonitoring: (route) => keys.find((k) => k.includes('/siri/vehicle-monitoring') && param(k, 'LineRef').split('_').pop() === route && !param(k, 'MaximumNumberOfCallsOnwards')),
    stopForId: (id) => keys.find((k) => k.includes('/stop-for-id') && param(k, 'stopId').split('_').pop() === id),
    hasAlert: (k) => text.get(k)?.includes('PtSituationElement'),
    label: (k) => (k.includes('/stop-for-id') ? `stop-for-id ${param(k, 'stopId').split('_').pop()}` : `vehicle-monitoring ${param(k, 'LineRef').split('_').pop()}`),
  };
}

// What another spec calls things: const names by locator, checkpoint names by the step they
// follow (the nth time that step appears), and the focus check after its last step.
export function specNames(source) {
  const consts = new Map(); // identifier -> expression
  const steps = []; // { key, checkpoint?, focused? }
  let recording;
  const gotos = [];
  const resolve = (ref) => {
    ref = ref.trim();
    const call = /^(\w+)\(([\s\S]*)\)$/.exec(ref);
    if (call && call[1] !== 'page' && !consts.has(call[1])) {
      const [first, ...rest] = splitTop(call[2], ',');
      return `${call[1]}(${[resolve(first), ...rest.map((a) => a.trim())].join(', ')})`;
    }
    const m = /^(\w+)([\s\S]*)$/.exec(ref);
    return m && consts.has(m[1]) ? consts.get(m[1]) + m[2] : ref;
  };
  for (const { text } of statements(source)) {
    let m;
    if (/^test\.use\(/.test(text) && (m = /recording:\s*'([^']+)'/.exec(text))) recording = m[1];
    else if ((m = /^const (\w+) = ([\s\S]+);$/.exec(text))) {
      const e = resolve(m[2]);
      if (/^page\./.test(e)) consts.set(m[1], e);
    } else if ((m = /^await page\.goto\('([^']*)'\);$/.exec(text))) {
      gotos.push(m[1]);
      steps.push({ key: `goto ${m[1]}` });
    } else if ((m = /^await key\(([\s\S]+), '([^']+)'\);$/.exec(text))) steps.push({ key: `key ${resolve(m[1])} ${m[2]}` });
    else if ((m = /^await ([\s\S]+)\.(click|dblclick)\(([\s\S]*)\);$/.exec(text)) && !/^page\.keyboard/.test(m[1]))
      steps.push({ key: `${m[2]} ${resolve(m[1])}` });
    else if ((m = /^await checkpoint\('([^']+)'\)/.exec(text))) {
      const last = steps.at(-1);
      if (last && !last.checkpoint) last.checkpoint = m[1];
    } else if ((m = /^await expect\(([\s\S]+)\)\.toBeFocused\(\);$/.exec(text))) {
      const last = steps.at(-1);
      if (last) last.focused = resolve(m[1]);
    }
  }
  const checkpoints = new Map(); // `${step key}#${n}` -> name
  const seen = new Map();
  for (const s of steps) {
    const n = (seen.get(s.key) ?? 0) + 1;
    seen.set(s.key, n);
    if (s.checkpoint) checkpoints.set(`${s.key}#${n}`, s.checkpoint);
  }
  const names = new Map([...consts].map(([v, e]) => [e, v])); // expression -> identifier
  const last = steps.at(-1);
  return { recording, gotos, names, checkpoints, end: last && { key: `${last.key}#${seen.get(last.key)}`, focused: last.focused } };
}

export function convertDraft(source, { name, recording = name, draft = 'the draft', checkpoints = false, recordingData, otherSpecs = [] } = {}) {
  const notes = [];
  const steps = []; // { kind, ... }
  let search;
  for (const st of statements(source)) {
    const t = st.text;
    if (/^import\b/.test(t) || /^test\(/.test(t) || /^\}\);?$/.test(t) || t.startsWith('//')) continue;
    // Codegen adds this with --save-har; the HAR becomes a recording (scripts/e2e-har-to-recording.mjs).
    if (/^await (page|context)\.routeFromHAR\(/.test(t)) continue;
    let m = /^await page\.goto\((['"`])(.*)\1\);$/.exec(t);
    if (m) {
      // Relative, without codegen's uuid; the query is otherwise kept as written.
      const url = new URL(m[2], 'http://localhost');
      search ??= url.searchParams.get('search') ?? '';
      const query = url.search.slice(1).split('&').filter((p) => p && !p.startsWith('uuid=')).join('&');
      steps.push({ kind: 'goto', url: url.pathname + (query ? `?${query}` : ''), line: st.line });
      continue;
    }
    m = /^await (page\..*);$/.exec(t);
    const chain = m && splitChain(m[1]);
    const action = chain?.at(-1);
    if (chain && ACTIONS.has(action.name) && chain.length > 2) {
      const expr = m[1].slice(0, m[1].length - action.text.length - 1);
      steps.push({ kind: 'action', expr, info: describeLocator(expr), action: action.name, args: action.args, line: st.line });
      continue;
    }
    steps.push({ kind: 'raw', text: t, line: st.line });
  }
  const rec = recordingFacts(recordingData);

  const pageKind = /^\d{6}$/.test(search ?? '') ? 'stop' : /^-?\d+\.\d+,-?\d+\.\d+$/.test(search ?? '') ? 'location' : 'route';
  // Which positional helper fits a bus under this toggle. A route page's direction toggles carry
  // the agency ("Toggle MTA NYCT_B63 to BAY"); a stop card's route toggles don't ("Toggle M15 to
  // PIKE ST"), and those are stop cards on a location page or a stop page. A spec that moves
  // between pages (tab-through) can need all three.
  const helperFor = (toggle) => (directionOf(toggle.name)?.agency ? 'routeBus' : pageKind === 'location' ? 'bus' : 'vehicle');
  const isPress = (s) => s?.kind === 'action' && s.action === 'press';
  const keyOf = (s) => firstString(s.args);
  // Steps after which the draft doesn't say where focus is: a link followed, a page changed.
  const navigates = (s) =>
    s.kind === 'action' &&
    ((isPress(s) && TOGGLE_KEYS.has(keyOf(s)) && (s.info.role === 'link' || /Full Route|view full|Search Here/i.test(s.info.name ?? ''))) ||
      (s.action === 'click' && (s.info.role === 'link' || s.info.isMap)));

  // Vehicle links become positional: the nth distinct vehicle reached under the toggle that
  // last had focus before it.
  const used = new Set();
  let anchor;
  const vehicleOrder = new Map(); // anchor expr -> [ids]
  for (const s of steps) {
    if (s.kind !== 'action') continue;
    const { info } = s;
    if (info.vehicleId && !info.isMap) {
      if (anchor) {
        const ids = vehicleOrder.get(anchor.expr) ?? [];
        if (!ids.includes(info.vehicleId)) ids.push(info.vehicleId);
        vehicleOrder.set(anchor.expr, ids);
        s.vehicle = { anchor: anchor.expr, n: ids.indexOf(info.vehicleId), helper: helperFor(anchor) };
        used.add(s.vehicle.helper);
      }
    } else if (info.role === 'button' && /^Toggle .+ to /.test(info.name ?? '')) {
      anchor = info;
    }
  }

  // Stop links in a route direction (route pages, route cards) become stop(toggle, name): the
  // draft's generated ids and .nth() counted the whole page, where both directions list the
  // same names. Only where focus order says which direction: Tab from its toggle, or Tab or
  // Shift+Tab from a link already known to be in it.
  let prev;
  for (const s of steps) {
    if (!isPress(s)) {
      prev = undefined;
      continue;
    }
    const k = prev && keyOf(prev);
    let section;
    if (prev && k === 'Tab' && !prev.vehicle && directionOf(prev.info.name)?.agency && prev.info.role === 'button') section = prev.expr;
    else if (prev && TAB_KEYS.has(k)) section = prev.stop?.toggle ?? (prev.vehicle?.helper === 'routeBus' ? prev.vehicle.anchor : undefined);
    if (section && s.info.role === 'link' && !s.vehicle && !s.info.isMap && s.info.name) {
      const toggle = describeLocator(section);
      const known = rec.stopsUnder(toggle.name);
      const full = s.info.idName ?? (s.info.exact || known?.includes(s.info.name) ? s.info.name : undefined);
      s.stop = { toggle: section, name: full ?? s.info.name, exact: !!full, candidates: full ? [] : (known ?? []).filter((n) => n.includes(s.info.name)) };
      used.add('stop');
    }
    prev = s;
  }

  // Names another spec of the same page already uses: the same locator gets the same const
  // name, and a checkpoint after the same step (the nth time it appears) the same name.
  const related = otherSpecs
    .map((o) => ({ ...o, ...specNames(o.source) }))
    .filter((o) => o.recording === recording || o.gotos.some((g) => steps.some((s) => s.kind === 'goto' && s.url === g)))
    .sort((a, b) => (b.recording === recording) - (a.recording === recording));
  for (const o of related) o.reused = { consts: 0, checkpoints: 0 };
  const existingName = (expr) => {
    for (const o of related) {
      const v = o.names.get(norm(expr));
      if (v) return { v, o };
    }
    return undefined;
  };

  // Where the first keyboard section starts, and what it should wait for.
  const firstPress = steps.findIndex(isPress);
  let waitIndex = firstPress;
  if (firstPress > 0) {
    const prevStep = steps[firstPress - 1];
    if (prevStep.kind === 'action' && prevStep.action === 'click' && !prevStep.info.focusable) waitIndex = firstPress - 1;
  }
  // The click that only sets where Tab starts: the page's heading is there in every run, where
  // "Loading..." and container divs come and go.
  const startClick = steps[waitIndex];
  if (waitIndex !== firstPress && firstPress > 0 && PAGE_HEADINGS[pageKind] && (liveData(startClick.info) || startClick.info.css[0] === 'div'))
    startClick.replaced = true;

  // Consts for every locator a key press checks or that's used more than once.
  const uses = new Map();
  for (const s of steps) if (s.kind === 'action' && !s.vehicle && !s.stop && !s.replaced && (s.action !== 'press' || s.info.focusable)) uses.set(s.expr, (uses.get(s.expr) ?? 0) + 1);
  const consts = new Map(); // expr -> var
  const taken = new Set();
  const declare = (expr) => {
    if (consts.has(expr)) return consts.get(expr);
    const info = describeLocator(expr);
    const prior = existingName(expr);
    let v = info.isBody ? 'body' : prior && !taken.has(prior.v) && !RESERVED.has(prior.v) ? prior.v : nameFor(info);
    if (prior?.v === v) prior.o.reused.consts++;
    for (let i = 2; taken.has(v); i++) v = `${nameFor(info)}${i}`;
    taken.add(v);
    consts.set(expr, v);
    return v;
  };
  for (const s of steps) {
    if (s.kind !== 'action' || s.vehicle || s.stop || s.replaced) continue;
    const isKey = s.action === 'press' && s.info.focusable;
    if (isKey || uses.get(s.expr) > 1) declare(s.expr);
  }
  for (const s of steps) if (s.vehicle) declare(s.vehicle.anchor);
  for (const s of steps) if (s.stop) declare(s.stop.toggle);
  const stopCall = (st, toggle) => `stop(${toggle}, ${str(st.name)}${st.exact ? '' : ', { exact: false }'})`;
  const ref = (s) =>
    s.vehicle
      ? `${s.vehicle.helper}(${consts.get(s.vehicle.anchor)}, ${s.vehicle.n})`
      : s.stop
        ? stopCall(s.stop, consts.get(s.stop.toggle))
        : consts.get(s.expr) ?? s.expr;
  // The step as another spec would spell it, with consts resolved (see specNames).
  const canon = (s) =>
    s.vehicle ? `${s.vehicle.helper}(${norm(s.vehicle.anchor)}, ${s.vehicle.n})` : s.stop ? stopCall(s.stop, norm(s.stop.toggle)) : norm(s.expr);
  const seen = new Map();
  for (const s of steps) {
    if (s.kind === 'goto') s.key = `goto ${s.url}`;
    else if (isPress(s) && s.info.focusable) s.key = `key ${canon(s)} ${keyOf(s)}`;
    else if (s.kind === 'action' && (s.action === 'click' || s.action === 'dblclick')) s.key = `${s.action} ${canon(s)}`;
    if (!s.key) continue;
    const n = (seen.get(s.key) ?? 0) + 1;
    seen.set(s.key, n);
    s.key = `${s.key}#${n}`;
  }
  const priorCheckpoint = (s) => {
    for (const o of related) {
      const cp = s.key && o.checkpoints.get(s.key);
      if (cp) return { cp, o };
    }
    return undefined;
  };

  const firstToggle = steps.find((s, i) => i >= firstPress && isPress(s) && TOGGLE_KEYS.has(keyOf(s)) && s.info.focusable && !s.vehicle && !s.stop);

  // Elements on the first page whose data comes in a later response than the page's own (a
  // route's alerts and buses, a stop card's contents). One that arrives after its section is
  // opened mounts untabbable (tabIndex -1); the recording says which response holds it, not
  // when it arrives, so these are the candidates to wait for.
  const later = new Map(); // response key -> first element reached
  if (rec.present && search) {
    let card;
    for (const s of steps.slice(Math.max(firstPress, 0))) {
      if (s.kind === 'goto' || navigates(s) || (isPress(s) && keyOf(s) === 'Enter' && ['textbox', 'combobox', 'searchbox'].includes(s.info.role))) break;
      if (!isPress(s) || !s.info.focusable || s.info.isBody) continue;
      const n = s.info.name ?? '';
      let m;
      if ((m = /^Toggle (\d{6}) /.exec(n))) card = { stop: m[1] };
      else if ((m = /^Toggle (\S+) \1\b/.exec(n))) card = { route: m[1] };
      let source;
      if (/^Toggle Service Alert/i.test(n)) {
        source = card?.stop ? rec.stopForId(card.stop) : rec.vehicleMonitoring(card?.route ?? (pageKind === 'route' ? search : ''));
        if (source && !rec.hasAlert(source)) source = undefined;
      } else if (s.vehicle?.helper === 'routeBus') source = rec.vehicleMonitoring(directionOf(describeLocator(s.vehicle.anchor).name)?.route);
      else if (card?.stop && (s.vehicle || directionOf(n))) source = rec.stopForId(card.stop);
      if (source && source !== rec.primary && !later.has(source)) later.set(source, ref(s));
    }
  }
  const waitNote = `wait: check this is what the first Tab needs${
    later.size ? `; later responses: ${[...later].map(([k, r]) => `${r} (${rec.label(k)})`).join(', ')}` : ' (a section that loads later mounts untabbable)'
  }`;
  const waitDetail = later.size
    ? 'each listed element is the first one reached whose data is in a response other than the page\'s first; if it arrives after its section is opened it mounts untabbable (tabIndex -1), so wait for it (toBeAttached) before the step that opens that section or Tabs past it. The recording has no timings, so it can\'t say which ones actually arrive late.'
    : rec.present
      ? 'the recording shows nothing focused on this page that comes from a later response'
      : 'no recording yet, so the converter can\'t say which elements come from later responses';

  // Points where a link (a stop or a bus) has focus. A checkpoint there is the only thing that
  // catches a change to how a focused link looks; every other checkpoint has a button focused.
  const isLinkPress = (s) => isPress(s) && s.info.focusable && (s.info.role === 'link' || s.vehicle);
  const focusedAfter = new Map(); // step index -> checkpoint base name
  const labelled = new Set();
  for (let i = 0; i + 1 < steps.length; i++) {
    if (!isPress(steps[i]) || !TAB_KEYS.has(keyOf(steps[i])) || isLinkPress(steps[i]) || !isLinkPress(steps[i + 1])) continue;
    const run = [i];
    for (let j = i + 1; j + 1 < steps.length && isLinkPress(steps[j]) && TAB_KEYS.has(keyOf(steps[j])) && isLinkPress(steps[j + 1]); j++) run.push(j);
    const s = steps[i + 1];
    const label = `${kebab(s.vehicle ? `${consts.get(s.vehicle.anchor)}Bus` : nameFor(s.stop ? { ...s.info, css: [] } : s.info))}-focused`;
    if (labelled.has(label)) continue;
    labelled.add(label);
    focusedAfter.set(run.find((j) => priorCheckpoint(steps[j])) ?? i, label);
  }

  const body = [];
  const out = (text, note, detail) => {
    body.push(text);
    if (note) for (const n of [].concat(note)) notes.push({ at: body.length, text: n, detail });
  };
  const headNotes = []; // { expr, text }
  const usedCheckpoints = new Set();
  const suggest = (base) => {
    let cp = base;
    for (let n = 2; usedCheckpoints.has(cp); n++) cp = `${base}-${n}`;
    usedCheckpoints.add(cp);
    return cp;
  };
  const addCheckpoint = (base, s, note) => {
    const prior = s && priorCheckpoint(s);
    if (prior && !usedCheckpoints.has(prior.cp)) {
      usedCheckpoints.add(prior.cp);
      prior.o.reused.checkpoints++;
      if (checkpoints) out(`  await checkpoint('${prior.cp}');`, note);
      else out(`  // TODO checkpoint('${prior.cp}')`, note);
      return;
    }
    const cp = suggest(base);
    if (checkpoints) out(`  await checkpoint('${cp}'); // TODO name what it shows`, note);
    else out(`  // TODO checkpoint('${cp}')`, note);
  };
  const flagged = new Set();
  const locatorNotes = (s) => {
    if (s.vehicle || s.stop || flagged.has(s.expr)) return [];
    flagged.add(s.expr);
    const notesHere = [];
    const live = liveData(s.info);
    if (live) notesHere.push(`live data: ${live}`);
    for (const a of ambiguity(s.info)) notesHere.push(`ambiguous: ${a}`);
    // A const's notes go on its declaration, where its locator is.
    if (consts.has(s.expr)) {
      for (const text of notesHere) headNotes.push({ expr: s.expr, text });
      return [];
    }
    return notesHere;
  };

  let focusUnknown = false; // set after a step that can move focus somewhere the draft doesn't say
  steps.forEach((s, i) => {
    if (i === waitIndex && firstPress >= 0) {
      const target = firstToggle ?? steps[firstPress];
      used.add('expect');
      out('');
      out('  // Record mode skips checkpoints, so wait for the page to be laid out before tabbing.');
      out(`  await expect(${ref(target)}).toBeVisible();`, waitNote, waitDetail);
    }
    if (s.kind === 'goto') {
      out(`  await page.goto('${s.url}');`);
      const prior = priorCheckpoint(s);
      if (prior && !usedCheckpoints.has(prior.cp)) prior.o.reused.checkpoints++;
      out(`  await checkpoint('${prior && !usedCheckpoints.has(prior.cp) ? (usedCheckpoints.add(prior.cp), prior.cp) : suggest('loaded')}');`);
      focusUnknown = false;
      return;
    }
    if (s.kind === 'raw') {
      if (/waitForTimeout|pause\(\)/.test(s.text)) {
        out(`  ${s.text}`, 'pause in the draft: replace with a wait for what it waited for');
        addCheckpoint('paused');
      } else out(`  ${s.text}`, 'not converted: check by hand');
      return;
    }
    const { info } = s;
    const extra = [];
    if (s.vehicle && !flagged.has(`vehicle ${info.vehicleId}`)) {
      flagged.add(`vehicle ${info.vehicleId}`);
      extra.push(`live data: vehicle ${info.vehicleId} -> ${ref(s)}, by its order under ${consts.get(s.vehicle.anchor)}; check the position`);
    }
    if (s.stop && !s.stop.exact && !flagged.has(`stop ${s.stop.toggle} ${s.stop.name}`)) {
      flagged.add(`stop ${s.stop.toggle} ${s.stop.name}`);
      const c = s.stop.candidates;
      extra.push(`partial name: draft's ${str(info.name)} kept (exact: false); the full name needs the page${c.length ? ` (recording: ${c.slice(0, 3).map(str).join(', ')})` : ''}`);
    }
    if (s.action === 'press') {
      const k = keyOf(s);
      if (!info.focusable) {
        // The draft's locator is gone from this line; say what it was instead of describing it.
        const before = steps[i - 1];
        const from = before?.kind === 'action' && before.action === 'click' && !before.info.focusable ? 'the click before it' : 'wherever the last step left focus';
        out(`  await page.keyboard.press('${k}');`, `focus: draft pressed on ${quote(s.expr)} (not focusable), now page.keyboard.press; Tab starts from ${from}`);
      } else {
        extra.unshift(...locatorNotes(s));
        if (focusUnknown) extra.push(`focus: the step before can move focus anywhere (a link or page change); check ${ref(s)} is where it lands`);
        if (info.isBody) extra.push('focus: on <body>, so the last step dropped focus; check that is the app behaviour being tested');
        out(`  await key(${ref(s)}, '${k}');`, extra);
        used.add('key');
      }
      focusUnknown = navigates(s);
      if (TOGGLE_KEYS.has(k) && info.focusable && !info.isBody) addCheckpoint(`${kebab(ref(s).replace(/\(.*$/, ''))}-enter`, s);
      if (focusedAfter.has(i))
        addCheckpoint(focusedAfter.get(i), s, 'focus: a link has focus here and no other checkpoint shows one; keep a checkpoint where a link is focused');
      return;
    }
    const args = s.args ?? '';
    if (s.replaced) {
      out(`  await page.getByRole('heading', { name: ${str(PAGE_HEADINGS[pageKind])} }).click();`, `replaced: draft clicked ${quote(s.expr)}; the page heading is stable (the click only sets where Tab starts)`);
      return;
    }
    extra.unshift(...locatorNotes(s));
    if (info.isMap && (s.action === 'click' || s.action === 'dblclick')) {
      extra.push(/position/.test(args) ? 'map click by coordinates: depends on map position and zoom; prefer a marker or button' : 'map click at the map centre: depends on where the map is; prefer a marker or button');
    }
    out(`  await ${ref(s)}.${s.action}(${args});`, extra);
    focusUnknown = navigates(s);
    if (s.action === 'click' || s.action === 'dblclick') {
      if (!info.focusable && !info.isMap) {
        if (steps[i + 1]?.kind === 'action' && steps[i + 1].action === 'press') {
          notes.push({ at: body.length, text: 'click on a non-focusable element before a key press: it only sets where Tab starts; use a stable element (a heading)' });
          return;
        }
      }
      addCheckpoint(`${kebab(ref(s).replace(/\(.*$/, ''))}-${s.action === 'dblclick' ? 'double-clicked' : 'clicked'}`, s);
    }
  });

  // Finished specs end by checking where the last Tab went; codegen records only the key.
  const last = steps.at(-1);
  if (isPress(last) && last.info.focusable && TAB_KEYS.has(keyOf(last))) {
    const prior = related.find((o) => o.end?.focused && o.end.key === last.key);
    if (prior) {
      const e = prior.end.focused;
      out(`  await expect(${[...consts].find(([x]) => norm(x) === e)?.[1] ?? e}).toBeFocused();`, `focus: end check from e2e/${prior.file}, where the same last step ends`);
    } else {
      out(`  // TODO await expect(<where the last ${keyOf(last)} lands>).toBeFocused();`, `focus: the draft ends on ${keyOf(last)}; codegen doesn't record where it lands, so name it`);
    }
    used.add('expect');
  }

  // Assemble.
  const helpers = ['bus', 'vehicle', 'routeBus', 'stop', 'key'].filter((h) => used.has(h));
  const head = [];
  head.push(`import { ${used.has('expect') ? 'expect, ' : ''}test } from './support/fixtures';`);
  if (helpers.length) head.push(`import { ${helpers.sort().join(', ')} } from './support/steps';`);
  head.push('', `test.use({ recording: '${recording}' });`, '');
  head.push(`// Converted from ${draft} by scripts/e2e-convert-draft.mjs. Resolve every TODO, then delete this line.`);
  head.push(`test('TODO what the user does', async ({ page, checkpoint }) => {`);
  head.push('  test.slow();');
  const constLine = new Map();
  for (const [expr, v] of consts) {
    head.push(`  const ${v} = ${expr};`);
    constLine.set(expr, head.length);
  }
  const offset = head.length;
  const spec = [...head, ...body, '});', ''].join('\n');
  return {
    spec,
    notes: [
      ...headNotes.map((n) => ({ line: constLine.get(n.expr), text: n.text })),
      ...notes.map((n) => ({ line: n.at + offset, text: n.text, detail: n.detail })),
    ].sort((a, b) => a.line - b.line),
    pageKind,
    related: related.map((o) => ({ file: o.file, consts: o.reused.consts, checkpoints: o.reused.checkpoints })),
  };
}

function main(argv) {
  const args = argv.slice(2);
  const flag = (f) => {
    const i = args.indexOf(f);
    if (i < 0) return undefined;
    args.splice(i, 1);
    return true;
  };
  const option = (f) => {
    const i = args.indexOf(f);
    if (i < 0) return undefined;
    const v = args[i + 1];
    args.splice(i, 2);
    return v;
  };
  const force = flag('--force');
  const toStdout = flag('--stdout');
  const checkpoints = flag('--checkpoints');
  const verbose = flag('--verbose');
  const recordingOption = option('--recording');
  const [draftPath, name] = args;
  const recording = recordingOption ?? name;
  if (!draftPath || !name || !/^[\w-]+$/.test(name)) {
    console.error('usage: node scripts/e2e-convert-draft.mjs <draft> <name> [--recording <name>] [--checkpoints] [--force] [--stdout] [--verbose]');
    process.exit(2);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const e2e = path.join(root, 'e2e');
  const draft = path.relative(root, path.resolve(draftPath));
  const recordingFile = path.join(e2e, 'recordings', `${recording}.json`);
  const otherSpecs = fs
    .readdirSync(e2e)
    .filter((f) => f.endsWith('.spec.ts') && f !== `${name}.spec.ts`)
    .sort()
    .map((f) => ({ file: f, source: fs.readFileSync(path.join(e2e, f), 'utf8') }));
  const { spec, notes, pageKind, related } = convertDraft(fs.readFileSync(draftPath, 'utf8'), {
    name,
    recording,
    draft,
    checkpoints: !!checkpoints,
    recordingData: fs.existsSync(recordingFile) ? JSON.parse(fs.readFileSync(recordingFile, 'utf8')) : undefined,
    otherSpecs,
  });
  // With --stdout the spec owns stdout.
  const log = toStdout ? console.error : console.log;
  if (toStdout) {
    process.stdout.write(spec);
  } else {
    const target = path.join(e2e, `${name}.spec.ts`);
    if (fs.existsSync(target) && !force) {
      console.error(`e2e/${name}.spec.ts exists; pass --force to overwrite it`);
      process.exit(1);
    }
    fs.writeFileSync(target, spec);
    const todos = spec.split('\n').filter((l) => l.includes('TODO checkpoint') || l.includes("// TODO name")).length;
    log(`wrote e2e/${name}.spec.ts (${pageKind} page, ${todos} checkpoints to name, ${notes.length} lines to check)`);
  }
  for (const r of related) log(`  same page as e2e/${r.file}: reused ${r.consts} const and ${r.checkpoints} checkpoint names`);
  for (const n of notes) {
    log(`  L${n.line}: ${n.text}`);
    if (verbose && n.detail) log(`      ${n.detail}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv);
