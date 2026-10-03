// Checkpoint names from what each step changed, for e2e-refs-report --suggest-names and its
// mismatch flags, and the rename behind e2e-rename-checkpoint. A step's change is the ARIA diff
// from the checkpoint before (lineDiff): one toggle gaining or losing [expanded] is `-open` or
// `-closed`, the add icon swapped for the remove icon is `-favorited`, no change is `-focused`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, lineDiff, specInfo } from './e2e-refs.mjs';

const STATES = /\s*\[(expanded|pressed|checked|selected|disabled)[^\]]*\]/g;
const HAS_STATE = /\[(expanded|pressed|checked|selected|disabled)/;
const states = (s) => s.match(STATES)?.map((x) => x.trim()) ?? [];

// Diff lines that differ only in their states, paired: { bare, gained, lost }. The rest are
// returned as they are. (The report's compact() does the same pairing for display.)
export function pairFlips(diff) {
  const flips = [];
  const other = [];
  const used = new Set();
  diff.forEach((l, i) => {
    if (used.has(i)) return;
    const bare = l.slice(2).replace(STATES, '');
    const j = diff.findIndex((o, k) => k > i && !used.has(k) && o[0] !== l[0] && o.slice(2).replace(STATES, '') === bare);
    if (j < 0 || !HAS_STATE.test(l + diff[j])) return other.push(l);
    used.add(j);
    const [before, after] = l[0] === '-' ? [l, diff[j]] : [diff[j], l];
    flips.push({
      bare: bare.replace(/:$/, ''),
      gained: states(after).filter((x) => !states(before).includes(x)),
      lost: states(before).filter((x) => !states(after).includes(x)),
    });
  });
  return { flips, other };
}

// The parts of a toggle's accessible name a checkpoint name uses. `line` is an ARIA line without
// its dash: `button "Toggle MTA NYCT_M15 to SOUTH FERRY via 2 AV Open / Closed"`, or with a regex
// name (`button /Toggle \d+ 2 AV\/E \d+ ST open\/close/`) where the snapshot hid numbers.
export function toggleParts(line) {
  const m = /^\w+ (?:"((?:\\.|[^"])*)"|\/((?:\\.|[^/])*)\/)(?::\s*(.*))?/.exec(line.trim());
  if (!m) return undefined;
  const name = m[1] ?? m[2].replace(/\\\//g, '/');
  const text = m[3] ?? '';
  // Words up to the first one the snapshot turned into a regex.
  const words = (s) => {
    const out = [];
    for (const w of s.toLowerCase().split(/[\s/]+/).filter(Boolean)) {
      if (/\\/.test(w)) break;
      out.push(w.replace(/[^a-z0-9]/g, ''));
    }
    return out.filter(Boolean);
  };
  const route = (s) => s.toLowerCase();
  let r;
  if (/^Toggle Service Alert/.test(name)) {
    r = /Service Alert for (\S+)/.exec(text);
    return { kind: 'alert', route: r && route(r[1]) };
  }
  if ((r = /^Toggle MTA [A-Z]+_(\S+) to (.+?) Open \/ Closed$/.exec(name))) return { kind: 'direction', route: route(r[1]), dest: words(r[2]) };
  if ((r = /^Toggle (\d+|\\d\+) .* open\/close$/.exec(name))) return { kind: 'stop', code: /^\d+$/.test(r[1]) ? r[1] : undefined };
  if ((r = /^Toggle (\S+) (\S+) (.*)open\/close$/.exec(name)) && r[1] === r[2]) return { kind: 'route', route: route(r[1]), words: words(r[3]) };
  if ((r = /^Toggle (\S+) to (.+)$/.exec(name))) return { kind: 'direction', route: route(r[1]), dest: words(r[2]) };
  return { kind: 'other', words: words(name.replace(/^Toggle /, '')).slice(0, 3) };
}

// The short subject for a name: `m15`, `m15-south`, `stop-401778`, or `stop` when the code is hidden.
export function subject(parts) {
  if (!parts) return '';
  if (parts.kind === 'alert') return parts.route ?? '';
  if (parts.kind === 'stop') return parts.code ? `stop-${parts.code}` : 'stop';
  if (parts.kind === 'direction') return [parts.route, parts.dest[0]].filter(Boolean).join('-');
  if (parts.kind === 'route') return parts.route;
  return parts.words.join('-');
}

// What a step did, from the ARIA of the checkpoint before and this one:
//   { state: 'open'|'closed'|'alert-open'|'alert-closed'|'favorited'|'unfavorited'|'focused'|null,
//     element, parts, change, opened, closed, favorited, unfavorited }
// state is null for a page change (search, navigation, several toggles): no name is derived.
// opened/closed/... say whether any element shows that change, for the mismatch flags.
const OTHER_MAX = 40;
export function stepChange(prevText, text) {
  const diff = lineDiff(prevText, text);
  if (!diff.length) return { state: 'focused', change: 'no ARIA change' };
  const { flips, other } = pairFlips(diff);
  const expanded = flips.filter((f) => [...f.gained, ...f.lost].some((s) => s.startsWith('[expanded')));
  const has = (l) => other.includes(l);
  const favorited = has('+ img "remove icon"') && has('- img "add icon"');
  const unfavorited = has('- img "remove icon"') && has('+ img "add icon"');
  const added = (sign) => other.some((l) => l[0] === sign && /\[expanded/.test(l));
  const result = {
    state: null,
    change: `${diff.length} lines`,
    opened: expanded.some((f) => f.gained.length) || added('+'),
    closed: expanded.some((f) => f.lost.length) || added('-'),
    favorited,
    unfavorited,
  };
  const search = other.some((l) => /^[-+] textbox /.test(l));
  if (!search && !expanded.length && (favorited || unfavorited) && other.length <= 6) {
    const kind = other.some((l) => / Stop (to|from) Favorites/.test(l)) ? 'stop' : 'route';
    return { ...result, state: favorited ? 'favorited' : 'unfavorited', favoriteKind: kind, change: favorited ? 'add icon -> remove icon' : 'remove icon -> add icon' };
  }
  if (!search && expanded.length === 1 && other.length <= OTHER_MAX) {
    const f = expanded[0];
    const parts = toggleParts(f.bare);
    const open = f.gained.length > 0;
    const state = `${parts?.kind === 'alert' ? 'alert-' : ''}${open ? 'open' : 'closed'}`;
    return { ...result, state, element: f.bare, parts, change: `${open ? '+' : '-'}[expanded] ${f.bare}` };
  }
  return result;
}

// A checkpoint name, read back: `m15-south-open-again` -> { prefix: ['m15','south'], state: 'open',
// repeat: ['again'] }; `bay-ridge-third-enter` -> { prefix: ['bay','ridge'], action: 'enter' }.
const NAME_STATES = { open: 'open', opened: 'open', reopened: 'open', closed: 'closed', favorited: 'favorited', unfavorited: 'unfavorited', focused: 'focused', focus: 'focused' };
const ACTIONS = new Set(['enter', 'clicked', 'click', 'tab', 'press', 'pressed', 'space']);
const REPEATS = /^(again|last|second|third|fourth|fifth|\d+)$/;
const ORDINALS = /^(again|last|second|third|fourth|fifth)$/;
export function parseName(name) {
  const tokens = name.split('-').filter(Boolean);
  const i = tokens.findLastIndex((t) => NAME_STATES[t]);
  if (i >= 0) {
    const state = NAME_STATES[tokens[i]];
    const alert = tokens[i - 1] === 'alert' && (state === 'open' || state === 'closed');
    const prefix = tokens.slice(0, alert ? i - 1 : i).filter((t) => !ORDINALS.test(t));
    return { prefix, state: alert ? `alert-${state}` : state, repeat: tokens.slice(i + 1) };
  }
  let end = tokens.length;
  while (end > 0 && REPEATS.test(tokens[end - 1])) end--;
  const action = ACTIONS.has(tokens[end - 1]) ? tokens[end - 1] : undefined;
  // `double-clicked` names a step that toggles twice; no change is what it should show.
  const double = action === 'clicked' && tokens[end - 2] === 'double';
  if (!action || double) return { prefix: tokens, state: undefined, noop: double };
  // Digits stay: `pier-6` is a name, and `m15-to-south-2` doesn't fit any element anyway.
  const prefix = tokens.slice(0, end - 1).filter((t) => !ORDINALS.test(t));
  return { prefix, action, repeat: tokens.slice(end) };
}

// Whether a name's prefix names this element: the route, `stop[-code]`, or the start of the
// direction's destination (with or without the route): `bay-ridge`, `pier-6`, `m15-south`.
// `loose` also takes the start of a route card's full name (`m15-east-harlem`, as the converter
// names the M15 card's const), for finding the element; a suggestion still says just `m15`.
export function prefixFits(prefix, parts, { loose = false } = {}) {
  let toks = prefix.filter((t) => t !== 'toggle' && !(parts?.kind === 'alert' && t === 'alert'));
  if (!toks.length || !parts) return false;
  if (parts.kind === 'stop') return toks[0] === 'stop' && toks.length <= 2 && (toks.length === 1 || toks[1] === parts.code || (!parts.code && /^\d+$/.test(toks[1])));
  if (parts.route && toks[0] === parts.route) toks = toks.slice(1);
  if (!toks.length) return parts.kind !== 'other';
  const startsWith = (words) => toks.length <= words.length && toks.every((t, k) => t === words[k]);
  if (parts.kind === 'direction') return startsWith(parts.dest);
  if (parts.kind === 'route' && loose) return startsWith(parts.words);
  return false;
}

// The subject a suggestion uses: the name's own prefix when it names the element, so a person's
// `bay-ridge` survives, otherwise the one derived from the accessible name.
function subjectFor(prefix, parts) {
  if (parts?.kind !== 'route' && prefixFits(prefix, parts)) return prefix.filter((t) => t !== 'toggle' && !(parts.kind === 'alert' && t === 'alert')).join('-');
  return subject(parts);
}

// Does the name already say what the step did? Names for page changes (state null) always do.
function nameFits(parsed, change) {
  if (!change.state) return true;
  if (change.state === 'focused') return !parsed.action;
  return parsed.state === change.state;
}

// Suggested names for one test's checkpoints: [{ name, line, change }] in order, each with
// `change` from stepChange (undefined for the first). Returns [{ line, name, suggestion, change }]
// for the names to change. Repeat states get `-again`, then `-again-2`..., and `-last` on the last
// of three or more; names that already fit are kept and never renamed.
//
// A step with no ARIA change, named for a key or click (`sim10-enter`), is `-focused`, unless the
// next step on the same element closes it: then it opened, as far as anyone can see, without
// saying so in ARIA. It gets `-open`, which the mismatch flag then reports.
export function suggestNames(checkpoints) {
  const plan = [];
  checkpoints.forEach((c, i) => {
    const parsed = parseName(c.name);
    const ch = c.change;
    if (!i || !ch || nameFits(parsed, ch)) {
      plan.push({ ...c, keep: true, subj: (parsed.prefix ?? []).join('-'), state: parsed.state, base: [...(parsed.prefix ?? []), parsed.state].filter(Boolean).join('-') || c.name });
      return;
    }
    let subj;
    let state = ch.state;
    if (state === 'focused') {
      subj = parsed.prefix.join('-');
      // `m15-east-harlem` fits both the M15 card and its EAST HARLEM direction; the converter
      // names directions `m15-to-east`, so a card that fits comes first.
      const later = checkpoints.slice(i + 1).filter((n) => n.change?.parts && prefixFits(parsed.prefix, n.change.parts, { loose: true }));
      const next = later.find((n) => n.change.parts.kind === 'route') ?? later[0];
      if (next && /closed$/.test(next.change.state)) {
        subj = subjectFor(parsed.prefix, next.change.parts);
        state = next.change.state.replace('closed', 'open');
      }
    } else if (state === 'favorited' || state === 'unfavorited') {
      const own = parsed.prefix.filter((t) => !['favorite', 'favorites', 'toggle'].includes(t) && !/^\d+$/.test(t));
      // The favorite toggle has no subject of its own; use the card opened last.
      const opened = plan.findLast((p) => p.state === 'open' && p.subj);
      subj = own.length ? own.join('-') : opened?.subj ?? (ch.favoriteKind === 'stop' ? 'stop' : '');
    } else subj = subjectFor(parsed.prefix, ch.parts);
    plan.push({ ...c, keep: false, subj, state, base: [subj, state].filter(Boolean).join('-') });
  });
  // Number repeats among names with the same base, in order.
  const byBase = new Map();
  plan.forEach((p, i) => byBase.set(p.base, [...(byBase.get(p.base) ?? []), i]));
  const taken = new Set(plan.filter((p) => p.keep).map((p) => p.name));
  const out = [];
  plan.forEach((p, i) => {
    if (p.keep) return;
    const all = byBase.get(p.base);
    const k = all.indexOf(i);
    let name = k === 0 ? p.base : all.length >= 3 && k === all.length - 1 ? `${p.base}-last` : k === 1 ? `${p.base}-again` : `${p.base}-again-${k}`;
    for (let n = 2; taken.has(name); n++) name = `${p.base}-again-${n}`;
    taken.add(name);
    if (name !== p.name) out.push({ line: p.line, name: p.name, suggestion: name, change: p.change.change });
  });
  return out;
}

// A step named for a state its ARIA doesn't show on any element: `-open` with no element gaining
// [expanded], `-favorited` without the icon swap. Returns a short reason, or undefined.
export function mismatch(name, change, prevText) {
  const { state, prefix } = parseName(name);
  if (!state || state === 'focused' || !change) return undefined;
  const want = state.replace(/^alert-/, '');
  const shown = { open: change.opened, closed: change.closed, favorited: change.favorited, unfavorited: change.unfavorited }[want];
  if (shown) return undefined;
  let why = `no element ${{ open: 'gains [expanded]', closed: 'loses [expanded]', favorited: 'swaps the add icon for remove', unfavorited: 'swaps the remove icon for add' }[want]}`;
  if (want === 'open' || want === 'closed') {
    // The toggle this name is about, in its state at the checkpoint before. A route-only prefix
    // (`m15`) means the route card, not its directions.
    const toggles = new Map();
    for (const raw of (prevText ?? '').split('\n')) {
      const l = raw.trim().replace(/^- /, '');
      if (!/^button /.test(l)) continue;
      const bare = l.replace(STATES, '').replace(/:$/, '');
      const parts = toggleParts(bare);
      if (prefixFits(prefix, parts, { loose: true }) && !toggles.has(bare)) toggles.set(bare, { parts, expanded: /\[expanded/.test(l) });
    }
    let found = [...toggles];
    if (found.some(([, t]) => t.parts.kind === 'route')) found = found.filter(([, t]) => t.parts.kind === 'route');
    if (found.length === 1) why += `; ${found[0][0]} ${found[0][1].expanded ? 'already' : 'not'} [expanded] before`;
    else if (found.length > 1) why += `; ${found.filter(([, t]) => t.expanded).length} of ${found.length} matching toggles [expanded] before`;
  }
  return why;
}

// Rename a checkpoint in a spec and move its references with it. The reference content doesn't
// depend on the name (checkpoint() uses it only as the file name), so no regenerate is needed.
// Refuses a name already used in that test or by a reference file. Returns the moves made.
export const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export function renameCheckpoint(specArg, from, to, { dryRun = false } = {}) {
  if (!NAME_OK.test(to)) throw new Error(`'${to}' is not a usable checkpoint name (letters, digits, . _ -)`);
  const info = specInfo(specArg);
  const hits = info.tests.filter((t) => t.checkpoints.some((c) => c.name === from));
  if (!hits.length) throw new Error(`no checkpoint '${from}' in ${info.rel}`);
  if (hits.length > 1) throw new Error(`'${from}' is in ${hits.length} tests of ${info.rel}; rename it by hand`);
  const t = hits[0];
  const cps = t.checkpoints.filter((c) => c.name === from);
  if (cps.length > 1) throw new Error(`'${from}' is used ${cps.length} times in ${info.rel}`);
  if (t.checkpoints.some((c) => c.name === to)) throw new Error(`'${to}' is already a checkpoint in ${info.rel}`);
  const exts = ['.aria.yml', '.png'];
  for (const ext of exts) if (fs.existsSync(path.join(t.dir, to + ext))) throw new Error(`${path.join(t.rel, to + ext)} already exists`);

  const lines = fs.readFileSync(info.file, 'utf8').split('\n');
  const { line } = cps[0];
  const call = new RegExp(`(\\bcheckpoint\\(\\s*)(['"])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\2`);
  if (!call.test(lines[line - 1])) throw new Error(`can't find checkpoint('${from}') on ${info.rel}:${line}`);
  const moves = exts.map((ext) => [path.join(t.rel, from + ext), path.join(t.rel, to + ext)]).filter(([a]) => fs.existsSync(path.join(ROOT, a)));
  if (dryRun) return { line, moves };

  lines[line - 1] = lines[line - 1].replace(call, `$1$2${to}$2`);
  fs.writeFileSync(info.file, lines.join('\n'));
  for (const [a, b] of moves) {
    if (tracked(a)) execFileSync('git', ['mv', a, b], { cwd: ROOT, stdio: 'ignore' });
    else fs.renameSync(path.join(ROOT, a), path.join(ROOT, b));
  }
  return { line, moves };
}

function tracked(rel) {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', rel], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// Apply several renames in one spec, in an order where no target is still another checkpoint's
// current name (a cycle goes through a temporary name).
export function renameAll(specArg, renames) {
  const pending = renames.map((r) => ({ ...r, name: r.from }));
  const done = [];
  let tmp = 0;
  while (pending.length) {
    const current = new Set(pending.map((r) => r.from));
    const k = pending.findIndex((r) => !current.has(r.to) || r.to === r.from);
    if (k >= 0) {
      const [r] = pending.splice(k, 1);
      if (r.to !== r.from) done.push({ from: r.name, to: r.to, ...renameCheckpoint(specArg, r.from, r.to) });
    } else {
      const r = pending[0];
      const t = `rename-tmp-${++tmp}`;
      renameCheckpoint(specArg, r.from, t);
      r.from = t;
    }
  }
  return done;
}
