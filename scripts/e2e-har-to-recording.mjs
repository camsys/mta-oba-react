#!/usr/bin/env node
// Turns the HAR that codegen saved during a walkthrough into a recording, so the spec replays the
// responses the walkthrough saw instead of whatever QA serves when `test:e2e:record` runs later.
// See "Writing a new test", step 3, in e2e/README.md.
//
//   node scripts/e2e-har-to-recording.mjs e2e/drafts/<name>.har <name> [options]
//
// Writes e2e/recordings/<name>.json (refuses to overwrite it without --force) and prints one line
// per request key with how many responses it kept.
//   --all       keep every response per key, in order (default: only the first)
//   --keep <n>  keep the first n responses per key
//   --force     overwrite an existing recording
//
// Only the first response is kept by default: a walkthrough sits on a page for minutes, collecting
// a 30s poll each time, and replay reaches only the first one or two (the nth request gets the nth
// response, then the last one repeats). Keep more only for a spec that `advance`s through polls.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isApiRequest, parseBody, requestKey } from '../e2e/support/recordingKeys.cjs';

// The page that made a request, from its Origin or Referer header. The app itself (served from
// localhost) is never part of a recording; replay lets its requests through.
function requestOrigin(request) {
  const header = (name) => request.headers?.find((h) => h.name.toLowerCase() === name)?.value;
  const value = header('origin') ?? header('referer');
  try {
    return value ? new URL(value).origin : undefined;
  } catch {
    return undefined;
  }
}

// HAR (log.entries) to the recording format of e2e/support/recording.ts. `keep` is the most
// responses kept per key (Infinity for all). Returns the recording, or undefined if the HAR has no
// API responses.
export function harToRecording(har, { keep = 1 } = {}) {
  const entries = [...(har?.log?.entries ?? [])].sort(
    (a, b) => new Date(a.startedDateTime).getTime() - new Date(b.startedDateTime).getTime(),
  );
  let recording;
  for (const { request, response, startedDateTime } of entries) {
    const url = new URL(request.url);
    if (!isApiRequest(url) || url.origin === requestOrigin(request)) continue;
    // Status 0: aborted or never answered (codegen closed mid-request).
    const content = response?.content;
    if (!(response?.status > 0) || content?.text === undefined) continue;
    recording ??= { recordedAt: new Date(startedDateTime).toISOString(), source: url.host, responses: {} };
    const slots = (recording.responses[requestKey(request.method, url)] ??= []);
    if (slots.length >= keep) continue;
    const text = content.encoding === 'base64' ? Buffer.from(content.text, 'base64').toString('utf8') : content.text;
    const contentType = response.headers?.find((h) => h.name.toLowerCase() === 'content-type')?.value ?? content.mimeType ?? '';
    slots.push({ status: response.status, contentType, body: parseBody(contentType, text) });
  }
  return recording;
}

function main(argv) {
  const args = argv.slice(2);
  const take = (f, withValue) => {
    const i = args.indexOf(f);
    if (i < 0) return undefined;
    return args.splice(i, withValue ? 2 : 1)[withValue ? 1 : 0];
  };
  const all = take('--all');
  const keepOption = take('--keep', true);
  const force = take('--force');
  const [harPath, name] = args;
  const keep = all ? Infinity : keepOption === undefined ? 1 : Number(keepOption);
  if (!harPath || !name || !/^[\w-]+$/.test(name) || !(keep >= 1) || args.length > 2) {
    console.error('usage: node scripts/e2e-har-to-recording.mjs <har> <name> [--all | --keep <n>] [--force]');
    process.exit(2);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const target = path.join(root, 'e2e', 'recordings', `${name}.json`);
  if (fs.existsSync(target) && !force) {
    console.error(`e2e/recordings/${name}.json exists; pass --force to overwrite it`);
    process.exit(1);
  }
  const recording = harToRecording(JSON.parse(fs.readFileSync(harPath, 'utf8')), { keep });
  if (!recording) {
    console.error(`${harPath} has no /api/ responses. Was codegen run with --save-har-glob "**/api/**", and closed before the file was read?`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(recording, null, 2) + '\n');
  const keys = Object.entries(recording.responses);
  console.log(`wrote e2e/recordings/${name}.json: ${keys.length} requests from ${recording.source}, recordedAt ${recording.recordedAt}`);
  for (const [key, responses] of keys) console.log(`  ${responses.length} ${key}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv);
