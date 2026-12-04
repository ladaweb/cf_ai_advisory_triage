# PROMPTS.md

AI-assisted coding was used to build this project with Claude Code. Below are the prompts I wrote, in order, with a short note on what I kept, changed, or rejected and why. All design decisions and the final code review are mine.

**Ground rules I set for the assistant**
- The LLM extracts information. Deterministic code decides whether a service is affected.
- Missing or stale evidence means "unknown", never "not affected".
- State changes (marking something remediated) require human approval.
- Tests first for the matcher. No features I didn't ask for.

---

## 1. Switch the starter to Llama 3.3 and set up TriageAgent
**Prompt:**
> First read AGENTS.md in this project and follow its guidance for Cloudflare APIs.
>
> This project was created from Cloudflare's agents-starter. I'm building a security-advisory triage agent for a job application.
> Read src/server.ts, src/app.tsx and wrangler.jsonc and explain the structure to me in a few bullets.
> Then:
> - Rename the agent class to TriageAgent everywhere (server, client, and wrangler.jsonc durable object binding and migration).
> - Switch the model to Workers AI @cf/meta/llama-3.3-70b-instruct-fp8-fast.
> - Remove the starter's demo tools (weather, scheduling, etc.).
> - Set the system prompt to: "You help an engineer triage security advisories. Be precise and say when you don't know."
> - Change the page title to "Advisory Triage".
> Don't add anything else. Tell me what you changed.

**Result / my review:**
- Kept the rename, model switch, tool removal and system prompt. It edited the v1 migration in place, which is fine because nothing was deployed yet. It flagged the MCP panel, image upload and the 24K context window; I decided to remove MCP and image upload (users shouldn't be able to plug untrusted tools into a security app, and Llama 3.3 doesn't take images) and to cap message history and length (follow-up prompt below).
- Follow-up: it removed MCP (including the OAuth route) and image handling, capped context to the last 10 messages and 12,000 characters per message, and added a 40,000-character history cap on its own; I kept that because ten maximum-size messages would overflow 24K tokens. I also had it raise the output limit to 1024 tokens so triage replies aren't cut off, and add .gitattributes for consistent line endings.
- Bug found in testing: every streamed chunk appeared twice and survived a refresh, so it was being saved doubled. Root cause: Llama 3.3's stream events carry each token in two fields, and workers-ai-provider (3.3.1, still present in 4.0.1) emits both. Fixed with a narrow wrapper (src/dedupe-stream.ts) that drops the duplicate field only when the real one is present, plus a regression test. Remove it if a future provider version fixes the bug.

---

## 2. Inventory, cases, findings in Durable Object SQLite
**Prompt:**
> _paste_

**Result / my review:**
- _e.g., Checked that every query is parameterized; asked it to add an empty-version row for the "unknown" path._

---

## 3. Deterministic version matcher (tests first)
**Prompt:**
> _paste_

**Result / my review:**
- _e.g., Rejected its first version, which treated an invalid version as "not affected"; that violates the unknown rule._

---

## 4. Schema-constrained extraction with source verification
**Prompt:**
> _paste_

**Result / my review:**
- _note_

---

## 5. Triage Workflow coordinated by the agent
**Prompt:**
> _paste_

**Result / my review:**
- _note_

---

## 6. Human approval for remediation
**Prompt:**
> _paste_

**Result / my review:**
- _note_

---

## 7. Findings panel
**Prompt:**
> _paste_

**Result / my review:**
- _note_

---

## 8. Eval set and runner
**Prompt:**
> _paste_

**Result / my review:**
- _note, plus the final numbers_

---

## 9. README and docs
**Prompt:**
> _paste_

**Result / my review:**
- _note_

---

## Follow-up prompts (debugging, fixes)
_Everything I sent, including debugging prompts, is in the automatic log below._

## Full prompt log (recorded automatically by a Claude Code hook)

_The first two prompts were sent before the hook existed and were added by hand. The hook later got one fix: it now strips editor context notes (VS Code `<ide_...>` tags) so only my typed prompt is logged, and timestamps are UTC._

### (added by hand) Step 1

~~~~
First read AGENTS.md in this project and follow its guidance for Cloudflare APIs.

This project was created from Cloudflare's agents-starter. I'm building a security-advisory triage agent for a job application.
Read src/server.ts, src/app.tsx and wrangler.jsonc and explain the structure to me in a few bullets.
Then:
- Rename the agent class to TriageAgent everywhere (server, client, and wrangler.jsonc durable object binding and migration).
- Switch the model to Workers AI @cf/meta/llama-3.3-70b-instruct-fp8-fast.
- Remove the starter's demo tools (weather, scheduling, etc.).
- Set the system prompt to: "You help an engineer triage security advisories. Be precise and say when you don't know."
- Change the page title to "Advisory Triage".
Don't add anything else. Tell me what you changed.
~~~~

### (added by hand) Prompt-logging hook setup

~~~~
Set up automatic prompt logging for this project using a Claude Code UserPromptSubmit hook.
Create .claude/log-prompt.mjs with exactly this content:

import { readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
const input = JSON.parse(readFileSync(0, "utf8"));
const prompt = (input.prompt || "").trim();
if (prompt && !prompt.startsWith("/")) {
  const ts = new Date().toISOString().slice(0, 16).replace("T", " ");
  appendFileSync(join(input.cwd || process.cwd(), "PROMPTS.md"), `\n### ${ts}\n\n~~~~\n${prompt}\n~~~~\n`);
}

Then create .claude/settings.json (merge if it exists) with:
{ "hooks": { "UserPromptSubmit": [ { "hooks": [ { "type": "command", "command": "node .claude/log-prompt.mjs" } ] } ] } }

Finally, append this heading to the end of PROMPTS.md:
## Full prompt log (recorded automatically by a Claude Code hook)
Don't change anything else.
~~~~

### 2026-12-04 01:15 UTC

~~~~
This is a Cloudflare agents-starter project I'm turning into a security-advisory triage agent. Read AGENTS.md first.
In a previous session I already renamed the agent to TriageAgent, switched to @cf/meta/llama-3.3-70b-instruct-fp8-fast,
removed the demo tools, and set the title to "Advisory Triage". Now:
- Remove the MCP server support (the server methods and the UI panel). This app shouldn't let users connect arbitrary tools to the model.
- Remove the image upload UI and any image handling.
- Keep the existing v1 migration and keep `migrations` rather than `exports`.
- Context window: Llama 3.3 here has 24K tokens. Keep only the most recent messages (for example the last 10),
  and reject a single message longer than about 12,000 characters with a friendly error.
- Update package.json name and description, the meta description, and the "AI Chat" badge to match "Advisory Triage". Leave README.md for later.
- Run the formatter so `oxfmt --check` passes.
Then run type-check, lint and build and tell me the results.
~~~~

### 2026-12-04 01:21 UTC

~~~~
Good. Keep the 40,000-character history cap and the approval UI. Two more:
- Set maxOutputTokens to 1024 in streamText so triage replies aren't cut off.
- Add a .gitattributes with "* text=auto eol=lf".
Then re-run the format check, tsc, lint and build.
~~~~

### 2026-12-04 01:26 UTC

~~~~
Bug: when I chat in the browser, every streamed chunk of the reply appears twice, interleaved, e.g. "HelloHello. I'm. I'm here to help here to help you you".
After refreshing the page it is STILL doubled, so the duplicated text is being persisted, not just rendered twice.
Find the root cause before changing anything. Check:
- whether the original starter (the first commit) has the same bug, to see if our edits caused it;
- whether onChatMessage's stream is consumed or merged twice (for example chatRecovery = true or stream resumption replaying chunks, sessionAffinity, or the response being written to stored messages twice);
- whether the Workers AI provider (workers-ai-provider with Llama 3.3) emits each text delta twice; log the raw stream deltas on the server to confirm.
Explain the cause, then make the smallest fix, and tell me how to verify it.
~~~~
