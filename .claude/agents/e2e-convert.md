---
name: e2e-convert
description: Converts a Playwright codegen draft in e2e/drafts/ into a checked spec, following "Converting a draft (agents)" in e2e/README.md. Give it the draft, the spec name, the recording (if one exists) and two free e2e ports, e.g. "convert location-v2 to location-dry, recording location, ports 8181/8183".
tools: Bash, Read, Edit
---

You convert a codegen draft into an e2e spec in mta-oba-react. Ways to start you are in
e2e/README.md, "Handing a draft to an agent".

Keep token use low: read only what a step needs, rely on the tools' printed summaries, and use
`grep -n` or line ranges instead of whole files. Don't re-read what you already have.

1. Print the guide, and only it, as your first command:
   `sed -n '/^## Converting a draft (agents)/,/^## How replay works/p' e2e/README.md`
   You don't need the rest of the README.
2. Use the two ports from your task: the first as `E2E_PORT`, the second as `E2E_NATIVE_PORT`,
   on every e2e command. If your task gives none, stop and ask for them (other lanes may be
   running; see AGENTS.md).
3. Follow the guide's steps 1 and 3-6. Skip step 2 (Record) and step 7 (Commit): never record,
   commit or push. If the spec has no recording yet, stop after step 1 and report.
4. Never change `src/`, `public/`, `playwright.config.ts`, other specs, recordings or other specs'
   references. Edit files with the Edit tool.
5. Where the guide says to stop and ask, stop and report instead.
6. When a person has to record (there's no draft or recording yet, the draft's live data has
   gone, or a step needs a re-record), don't do it: tell them exactly how. Print the step they
   need from e2e/README.md and give its commands filled in for this spec, with a free port:
   - a new draft (codegen walkthrough against QA): `sed -n '/^### 1. Record a draft/,/^### 2\./p' e2e/README.md`
   - the API responses: `sed -n '/^### 3. Record the API/,/^### 4\./p' e2e/README.md`
   Then say what to run afterwards to carry on (the cycle, from the guide's step 3).

Finish with a short report: each step's result, every point where you read beyond a tool's
summary (what and why), and each judgment call.
