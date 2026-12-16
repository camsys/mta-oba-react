#!/usr/bin/env bash
# The steps after recording a spec, in order, with one line per stage. Stops at the first
# failure and prints only its first error (and the focus diagnostic, if any); full logs go to
# files whose paths it prints. See "Converting a draft (agents)" in e2e/README.md.
#
#   E2E_PORT=<port> [E2E_NATIVE_PORT=<port>] scripts/e2e-cycle.sh <spec> [--from regenerate|repeat|native] [--all] [--allow-src-changes]
#
# Stages:
#   recordings  git diff --stat -- e2e/recordings/ (and the spec's recording exists)
#   regenerate  the spec's references, in Docker, with --update-snapshots=changed (--all: =all)
#   repeat      Docker, --repeat-each=5
#   native      native, --repeat-each=5 (ARIA snapshots, flows, page errors; no screenshots)
#
# regenerate rewrites only the references that don't match (and writes missing ones). Writing an
# ARIA reference always waits out the 5s expect timeout (Playwright compares against an
# impossible match until then), so =all spends 5s on every checkpoint; =changed spends it only
# on checkpoints whose ARIA changed, and a reference it keeps is one this run matched, as every
# replay must. Don't shorten that wait instead: at 0.5-1s, maps were captured mid-pan (favorites,
# stop-400723). Use --all after an intended UI change smaller than the screenshot tolerance,
# which =changed would keep.
#
# With E2E_NATIVE_PORT (a second lane: digits, not E2E_PORT), native runs alongside repeat
# instead of after it. Without it, they run one after the other in E2E_PORT's lane.
#
# Recording stays a separate, manual step: lanes share e2e/recordings/ (see AGENTS.md).
# regenerate refuses to run while src/ or public/ has changes, since references must come from
# code you mean to accept; --allow-src-changes overrides that when the change is the point.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

usage() { echo "usage: E2E_PORT=<port> [E2E_NATIVE_PORT=<port>] scripts/e2e-cycle.sh <spec> [--from regenerate|repeat|native] [--all] [--allow-src-changes]" >&2; exit 2; }
SPEC_ARG= FROM=recordings ALLOW_SRC= UPDATE=changed
while [ $# -gt 0 ]; do
  case "$1" in
    --from) FROM="${2:-}"; shift 2 ;;
    --allow-src-changes) ALLOW_SRC=1; shift ;;
    --all) UPDATE=all; shift ;;
    -*) usage ;;
    *) SPEC_ARG="$1"; shift ;;
  esac
done
[ -n "$SPEC_ARG" ] || usage
case "$FROM" in recordings|regenerate|repeat|native) ;; *) usage ;; esac

BASE="$(basename "$SPEC_ARG")"; BASE="${BASE%.spec.ts}"
SPEC="e2e/$BASE.spec.ts"
[ -f "$SPEC" ] || { echo "no spec at $SPEC" >&2; exit 2; }
LANE="${E2E_PORT:-}"
[ -n "$LANE" ] || echo "note: E2E_PORT is not set, so this uses the default lane (8083); set it if anything else runs e2e tests here"
NATIVE_LANE="${E2E_NATIVE_PORT:-}"
if [ -n "$NATIVE_LANE" ]; then
  case "$NATIVE_LANE" in *[!0-9]*) echo "E2E_NATIVE_PORT must be digits, got \"$NATIVE_LANE\"" >&2; exit 2 ;; esac
  [ "$NATIVE_LANE" = "${LANE:-8083}" ] && { echo "E2E_NATIVE_PORT must differ from E2E_PORT" >&2; exit 2; }
fi

# Inside the checkout (Docker writes there too) and ignored by git (/test-results*/). Not in
# test-results-<lane>/ itself: Playwright empties that at the start of every run.
LOGDIR="test-results-${LANE:-8083}-cycle/$BASE"
rm -rf "$LOGDIR" && mkdir -p "$LOGDIR"
echo "$SPEC, lane ${LANE:-default}, logs in $LOGDIR/"

order="recordings regenerate repeat native"
started=
should_run() {
  for s in $order; do
    [ "$s" = "$FROM" ] && started=1
    [ "$s" = "$1" ] && { [ -n "$started" ]; return; }
  done
}

pass() { printf '%-11s PASS %s\n' "$1" "$2"; }
fail() {
  printf '%-11s FAIL %s\n' "$1" "$2"
  exit 1
}

# Runs `playwright test` (natively or through Docker) with a JSON report next to the log, and
# leaves its exit code and duration in $LOGDIR/<name>.status for finish_stage.
exec_stage() {
  local name="$1"; shift
  local t0=$SECONDS code
  PLAYWRIGHT_JSON_OUTPUT_NAME="$LOGDIR/$name.json" "$@" --reporter=list,json >"$LOGDIR/$name.log" 2>&1
  code=$?
  echo "$code $((SECONDS - t0))" >"$LOGDIR/$name.status"
}

# Prints the stage's line (and, on failure, the first error) from its report; exits on failure.
# The lane is the one the stage ran in, for the path to its diff images.
finish_stage() {
  local name="$1" lane="$2" code secs summary first
  read -r code secs <"$LOGDIR/$name.status" 2>/dev/null || { code=1; secs=?; }
  summary="$(node scripts/lib/e2e-report-summary.mjs "$LOGDIR/$name.json" 2>&1)"
  first="${summary%%$'\n'*}"
  if [ "$code" -eq 0 ]; then
    pass "$name" "(${secs}s) $first"
  else
    printf '%-11s FAIL (%ss) %s\n' "$name" "$secs" "$first"
    [ "$summary" != "$first" ] && printf '%s\n' "${summary#*$'\n'}"
    echo "  log: $LOGDIR/$name.log"
    case "$summary" in *.png*) echo "  diff images: test-results${lane:+-$lane}/ (actual, expected and diff per failed screenshot)" ;; esac
    exit 1
  fi
}

run_stage() { exec_stage "$@"; finish_stage "$1" "$LANE"; }

if should_run recordings; then
  REC="$(sed -nE "s/.*recording: *['\"]([^'\"]+)['\"].*/\1/p" "$SPEC" | head -1)"
  if [ -z "$REC" ]; then fail recordings "$SPEC has no test.use({ recording })"; fi
  if [ ! -f "e2e/recordings/$REC.json" ]; then fail recordings "e2e/recordings/$REC.json is missing; record it first"; fi
  # Names, not just counts, so the changed files can be checked against what was recorded.
  stat="$(git diff --name-only -- e2e/recordings/ | xargs -n1 basename 2>/dev/null | paste -sd ' ' -)"
  stat="${stat:+changed: $stat}"
  untracked="$(git ls-files --others --exclude-standard -- e2e/recordings/ | xargs -n1 basename 2>/dev/null | paste -sd ' ' -)"
  pass recordings "${stat:-no changes against HEAD}${untracked:+; untracked: $untracked}"
  git diff --stat -- e2e/recordings/ >"$LOGDIR/recordings.log"
fi

if should_run regenerate; then
  if [ -z "$ALLOW_SRC" ] && [ -n "$(git status --porcelain -- src/ public/)" ]; then
    fail regenerate "src/ or public/ has changes; references must come from code you mean to accept (--allow-src-changes)"
  fi
  run_stage regenerate scripts/e2e-docker.sh "$SPEC" --update-snapshots="$UPDATE"
  refs="$(node scripts/e2e-refs-report.mjs "$SPEC" | grep -E '^  (orphaned|missing):' | sed 's/^  //; s/  */ /g' | paste -sd ';' -)"
  echo "            refs: $refs"
fi

native() { E2E_PORT="${NATIVE_LANE:-$LANE}" exec_stage native npx playwright test "$SPEC" --repeat-each=5; }

if should_run repeat && should_run native && [ -n "$NATIVE_LANE" ]; then
  # Its own process group (set -m), so a failed repeat can stop it and the server it started.
  set -m; native & native_pid=$!; set +m
  trap 'kill -- -$native_pid 2>/dev/null' EXIT
  exec_stage repeat scripts/e2e-docker.sh "$SPEC" --repeat-each=5
  finish_stage repeat "$LANE"
  wait $native_pid
  trap - EXIT
  finish_stage native "$NATIVE_LANE"
else
  should_run repeat && run_stage repeat scripts/e2e-docker.sh "$SPEC" --repeat-each=5
  if should_run native; then native; finish_stage native "${NATIVE_LANE:-$LANE}"; fi
fi
exit 0
