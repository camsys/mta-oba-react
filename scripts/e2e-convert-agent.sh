#!/usr/bin/env bash
# Hands one draft to the e2e-convert agent (.claude/agents/e2e-convert.md) in a Claude Code
# session you can watch. See "Converting a draft (agents)" in e2e/README.md.
#
#   E2E_PORT=<port> E2E_NATIVE_PORT=<port> scripts/e2e-convert-agent.sh <draft> <name> [--recording <name>] [--note '<text>'] [--headless]
#
#   <draft>        e2e/drafts/<draft>.spec.ts, or just <draft>
#   <name>         the spec to write: e2e/<name>.spec.ts
#   --recording    the existing recording to replay (default: e2e/recordings/<name>.json)
#   --note         an extra line for the agent (e.g. which bus the draft was meant to follow)
#   --headless     no session: run to the end unattended, then print the agent's report and one
#                  line of token use (for another agent or a script to call)
#
# The agent converts, cycles, reviews references, looks at the contact sheet and runs a mutation;
# it never records, commits or touches src/ or public/ (record afterwards, by hand: AGENTS.md).
#
# Why this shape: the agent has only Bash, Read and Edit, no MCP servers and no skills, and the
# guide is pasted into its prompt, so it starts at ~9k tokens instead of ~31k for a general
# agent; a location-v2 conversion measured 26.5k in total against 59k (NYCUI-600, task 19).
#
# ALLOWED runs without asking. In a session, anything else asks you; with --headless nobody can
# answer, so anything else is denied (and listed at the end). Add to ALLOWED only commands that
# are safe unattended. --headless keeps the transcript in test-results-convert-agent/<name>.jsonl
# (git-ignored).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

usage() { echo "usage: E2E_PORT=<port> E2E_NATIVE_PORT=<port> scripts/e2e-convert-agent.sh <draft> <name> [--recording <name>] [--note '<text>'] [--headless]" >&2; exit 2; }
DRAFT= NAME= RECORDING= NOTE= HEADLESS=
while [ $# -gt 0 ]; do
  case "$1" in
    --recording) RECORDING="${2:-}"; shift 2 ;;
    --note) NOTE="${2:-}"; shift 2 ;;
    --headless) HEADLESS=1; shift ;;
    -*) usage ;;
    *) if [ -z "$DRAFT" ]; then DRAFT="$1"; elif [ -z "$NAME" ]; then NAME="$1"; else usage; fi; shift ;;
  esac
done
[ -n "$DRAFT" ] && [ -n "$NAME" ] || usage
case "$DRAFT" in */*) ;; *) DRAFT="e2e/drafts/${DRAFT%.spec.ts}.spec.ts" ;; esac
[ -f "$DRAFT" ] || { echo "no draft at $DRAFT" >&2; exit 2; }
for v in E2E_PORT E2E_NATIVE_PORT; do
  p="${!v:-}"
  [[ "$p" =~ ^[0-9]+$ ]] || { echo "set $v to a port (digits): one lane each, see AGENTS.md" >&2; exit 2; }
  [ "$p" -ge 8082 ] && [ "$p" -le 8084 ] && { echo "$v: 8082-8084 are taken by the default lanes" >&2; exit 2; }
done
[ "$E2E_PORT" != "$E2E_NATIVE_PORT" ] || { echo "E2E_NATIVE_PORT must differ from E2E_PORT" >&2; exit 2; }
command -v claude >/dev/null || { echo "needs the claude CLI (Claude Code)" >&2; exit 2; }
export E2E_PORT E2E_NATIVE_PORT

GUIDE="$(sed -n '/^## Converting a draft (agents)/,/^## How replay works/p' e2e/README.md | sed '$d')"
[ -n "$GUIDE" ] || { echo "can't find \"Converting a draft (agents)\" in e2e/README.md" >&2; exit 2; }
REC_TEXT="using \`--recording ${RECORDING:-$NAME}\`"
[ -n "$RECORDING" ] || [ -f "e2e/recordings/$NAME.json" ] || REC_TEXT="(there is no recording yet)"

PROMPT="You're in $ROOT (mta-oba-react, React front end for MTA Bus Time). Convert \`$DRAFT\` into a spec named \`$NAME\`, $REC_TEXT, by following the guide below (the \"Converting a draft (agents)\" section of \`e2e/README.md\`; you don't need to open the README). \`AGENTS.md\` is already in your context.

- \`E2E_PORT=$E2E_PORT\` and \`E2E_NATIVE_PORT=$E2E_NATIVE_PORT\` are already set in your environment; don't change them.
- Skip step 2 (Record) and step 7 (Commit). If there is no recording, stop after step 1 and report.
- Edit files with the Edit tool, and keep to the guide's tools and simple reads (grep, sed -n, head, tail, cat, ls, git status/diff): anything else needs a person's approval${HEADLESS:+, and there is none in this run, so it is denied}.
- Where the guide says to stop and ask, stop and report instead.${NOTE:+
- Note from the person who recorded the draft: $NOTE}

At the end, report briefly: each step's result, and every point where you read beyond a tool's printed summary (which file or output, and why) or made a judgment call.

<guide>
$GUIDE
</guide>"

# Prefix rules: each command in a pipeline must match one.
ALLOWED=(
  "Read" "Edit(e2e/**)"
  "Bash(node scripts/e2e-*)" "Bash(scripts/e2e-cycle.sh *)" "Bash(scripts/e2e-mutate.sh *)"
  "Bash(grep *)" "Bash(sed -n *)" "Bash(head *)" "Bash(tail *)" "Bash(cat *)" "Bash(ls *)" "Bash(wc *)"
  "Bash(git status*)" "Bash(git diff*)"
)

# Only Bash, Read and Edit, no MCP servers, no skills: this is what keeps the start at ~9k tokens.
SESSION=(--agent e2e-convert --tools Bash,Read,Edit --strict-mcp-config --disable-slash-commands)

if [ -z "$HEADLESS" ]; then
  echo "e2e-convert: $DRAFT -> e2e/$NAME.spec.ts (lanes $E2E_PORT/$E2E_NATIVE_PORT)"
  # --allowedTools takes several values, so -- marks the prompt as the session's first message.
  exec claude "${SESSION[@]}" --allowedTools "${ALLOWED[@]}" -- "$PROMPT"
fi

OUT_DIR=test-results-convert-agent
mkdir -p "$OUT_DIR"
LOG="$OUT_DIR/$NAME.jsonl"
echo "e2e-convert: $DRAFT -> e2e/$NAME.spec.ts (lanes $E2E_PORT/$E2E_NATIVE_PORT), transcript $LOG"

claude -p "$PROMPT" "${SESSION[@]}" \
  --permission-mode dontAsk --permission-prompts none \
  --allowedTools "${ALLOWED[@]}" \
  --output-format stream-json --verbose \
  ${E2E_AGENT_BUDGET_USD:+--max-budget-usd "$E2E_AGENT_BUDGET_USD"} \
  > "$LOG"
STATUS=$?

# Report, then one line: final context (what the dry runs measured), tool calls, turns, cost, time.
node - "$LOG" <<'EOF'
const fs = require('node:fs');
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => {
  try { return JSON.parse(l); } catch { return null; }
}).filter(Boolean);
let first = null, last = null, calls = 0, result = null;
for (const e of lines) {
  if (e.type === 'assistant' && e.message?.usage) {
    const u = e.message.usage;
    const ctx = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    first ??= ctx; last = ctx + (u.output_tokens || 0);
    calls += (e.message.content || []).filter((c) => c.type === 'tool_use').length;
  }
  if (e.type === 'result') result = e;
}
if (!result) { console.log('no result in the transcript; see the log'); process.exit(1); }
console.log('\n' + (result.result || `(no report: ${result.subtype})`) + '\n');
const denied = (result.permission_denials || []).map((d) => d.tool_input?.command || d.tool_name);
const k = (n) => `${(n / 1000).toFixed(1)}k`;
console.log(`tokens: ${k(last ?? 0)} (start ${k(first ?? 0)}), ${calls} tool calls, ${result.num_turns} turns, ` +
  `$${(result.total_cost_usd ?? 0).toFixed(2)}, ${Math.round((result.duration_ms ?? 0) / 1000)}s` +
  (denied.length ? `\ndenied (${denied.length}): ${[...new Set(denied)].join(' | ')}` : ''));
EOF
exit $STATUS
