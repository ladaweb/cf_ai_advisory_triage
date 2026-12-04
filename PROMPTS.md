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
