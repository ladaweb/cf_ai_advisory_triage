# PROMPTS.md

AI-assisted coding was used to build this project with Claude Code. Below are the prompts I wrote, in order, with a short note on what I kept, changed, or rejected and why. All design decisions and the final code review are mine.

**Ground rules I set for the assistant**
- The LLM extracts information. Deterministic code decides whether a service is affected.
- Missing or stale evidence means "unknown", never "not affected".
- State changes (marking something remediated) require human approval.
- Tests first for the matcher. No features I didn't ask for.

---

## 1. Scaffold the chat agent on Workers AI
**Prompt:**
> _paste your exact prompt_

**Result / my review:**
- _e.g., Accepted the scaffold. Changed the model ID to Llama 3.3; removed demo tools it left in._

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
_Add every extra prompt here in order: error messages you pasted, fixes you asked for. Leaving these in shows how you debug._

## Full prompt log (recorded automatically by a Claude Code hook)
