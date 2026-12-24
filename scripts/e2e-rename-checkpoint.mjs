#!/usr/bin/env node
// Rename a checkpoint: the name in the spec and both reference files (git mv when tracked, a
// plain move otherwise). The references don't depend on the name, so no regenerate is needed.
// Refuses a name the test already uses. See "Converting a draft (agents)" in e2e/README.md.
//
//   node scripts/e2e-rename-checkpoint.mjs <spec> <old> <new> [--dry-run]
//
// For several at once from the report's suggestions: e2e-refs-report.mjs <spec> --suggest-names --apply
import { renameCheckpoint } from './lib/e2e-names.mjs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const [spec, from, to, ...rest] = args.filter((a) => a !== '--dry-run');
if (!to || rest.length) {
  console.error('usage: node scripts/e2e-rename-checkpoint.mjs <spec> <old> <new> [--dry-run]');
  process.exit(2);
}
try {
  const { line, moves } = renameCheckpoint(spec, from, to, { dryRun });
  console.log(`${dryRun ? 'would rename' : 'renamed'} L${line} ${from} -> ${to}, ${moves.length} references${dryRun ? '' : ' moved'}`);
} catch (e) {
  console.error(`refused: ${e.message}`);
  process.exit(1);
}
