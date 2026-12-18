# Advisory Triage

**An AI agent that reads a security advisory and tells you which of your services are exposed, using an LLM only for extraction and deterministic code for every verdict.**

[![Live demo](https://img.shields.io/badge/demo-live-brightgreen)](https://cf-ai-advisory-triage.ladadulina.workers.dev)
[![Sanity Check](https://github.com/ladaweb/cf_ai_advisory_triage/actions/workflows/sanity-check.yml/badge.svg)](https://github.com/ladaweb/cf_ai_advisory_triage/actions/workflows/sanity-check.yml)
[![Semgrep](https://github.com/ladaweb/cf_ai_advisory_triage/actions/workflows/semgrep.yml/badge.svg)](https://github.com/ladaweb/cf_ai_advisory_triage/actions/workflows/semgrep.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Live:** https://cf-ai-advisory-triage.ladadulina.workers.dev

## Highlights

- **Full-stack AI agent on Cloudflare:** Workers, Durable Objects (SQLite), Workflows and Workers AI (Llama 3.3), with a React + TypeScript chat UI.
- **LLM extracts, code decides:** the model only turns advisory text into a package and version ranges; a semver matcher and safety rules produce every verdict.
- **Guardrails against hallucination:** extracted package names and version numbers must appear in the source text, and uncertain data is reported as `unknown`, never "not affected".
- **Human in the loop:** a reviewer approves each remediation; the model cannot change findings.
- **Evaluated on real advisories:** an eval harness runs six real OSV advisories end to end, with zero services wrongly cleared across all runs.
- **Tested and scanned:** 300 Vitest unit tests, type-checking and linting in GitHub Actions CI, and Semgrep security scans.
- **Fixed an upstream streaming bug:** found and worked around doubled token streaming in `workers-ai-provider`, with regression tests.

## Tech stack

TypeScript · React · Vite · Cloudflare Workers · Durable Objects (SQLite) · Cloudflare Workflows · Workers AI (Llama 3.3) · Vercel AI SDK · Zod · semver · Vitest · GitHub Actions · Semgrep

## What it does

Paste a security advisory and click **Triage this advisory**. An LLM on Workers
AI extracts the package and affected version ranges, a Cloudflare Workflow checks
them against a service inventory held in the agent's SQLite database, and
deterministic code reports each matching service as affected, not affected or
unknown. A reviewer can then approve a remediation. The inventory is fake demo
data, and each visitor gets a separate copy. This is a demonstration, not a
production security tool: read [Known issues](#known-issues) before relying on
any result.

## The four required parts

| Part                    | What it is here                                                                  | Files                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| LLM                     | Llama 3.3 on Workers AI: JSON-mode extraction, plus chat                         | [`src/extract.ts`](src/extract.ts), [`src/server.ts`](src/server.ts)                                                           |
| Workflow / coordination | `TriageWorkflow`: extract, load inventory, assess, save; started by the agent    | [`src/workflow.ts`](src/workflow.ts), [`src/server.ts`](src/server.ts), [`wrangler.jsonc`](wrangler.jsonc)                     |
| Chat input              | React chat UI with the triage button, result card and findings panel             | [`src/app.tsx`](src/app.tsx), [`src/triage-card.tsx`](src/triage-card.tsx), [`src/findings-panel.tsx`](src/findings-panel.tsx) |
| Memory / state          | Durable Object SQLite: inventory, cases, findings, remediations and chat history | [`src/db.ts`](src/db.ts), [`src/server.ts`](src/server.ts)                                                                     |

## How it works

```mermaid
flowchart TD
  UI["Browser: chat, triage button, findings panel"]
  Agent["TriageAgent (one Durable Object per visitor)"]
  DB[("SQLite: inventory, cases, findings")]
  WF["TriageWorkflow"]
  LLM["Workers AI: Llama 3.3"]
  Check["Code: schema and source verification"]
  Match["Code: version matcher and safety rules"]

  UI -- "startTriage(advisory)" --> Agent
  Agent -- "runWorkflow" --> WF
  WF -- "1. extract" --> LLM
  LLM --> Check
  WF -- "2. load inventory (RPC)" --> Agent
  Check -- "3. assess" --> Match
  WF -- "4. save findings (RPC)" --> Agent
  Agent <--> DB
  Agent -- "summary card, panel updates" --> UI
  UI -- "Approve: markRemediated" --> Agent
  UI -- "chat message" --> Agent
  Agent -- "only if the code guard allows it" --> LLM
```

## Design decisions

- **The LLM only extracts; code decides.** The model turns text into a package,
  ecosystem and version ranges. [`src/matcher.ts`](src/matcher.ts) alone decides
  whether a version is affected.
- **Unknown is never "not affected".** An empty or unreadable version, an
  inventory row not seen for 30 days, or an unusable range gives `unknown`. A
  package no service lists gives "no matching services", with a note that the
  inventory may be incomplete.
- **Source verification.** The package name must be a valid name that appears in
  the advisory, otherwise nothing is assessed. Every version number in the ranges
  and fixed version must appear in the text, otherwise no service can be reported
  `not_affected`. This catches invented numbers, not wrong operators, so the
  extracted ranges are always shown for a person to compare.
- **Triage and approval are UI actions, not model tool calls.** Llama 3.3 tool
  calling was unreliable here: with a tool attached it refused or called it for
  unrelated questions. The only model tool left is a read-only inventory list,
  attached only when code detects an inventory question.
- **A deterministic chat guard.** A prompt rule did not stop the chat model from
  giving verdicts. Messages that look like an advisory, or ask what is affected,
  now get a fixed reply without calling the model
  ([`src/advisory-intent.ts`](src/advisory-intent.ts)). Triage results are a
  separate message type that the model cannot produce, and are left out of its
  context.
- **Per-visitor instances.** Each browser uses a random agent name kept in
  localStorage, so visitors don't see or change each other's cases.

## Eval results

Six real advisories from [OSV](https://osv.dev), using their summary and details
text and their exact ranges. One run each. Full output of the latest run:
[`evals/RESULTS.md`](evals/RESULTS.md).

| Measure                                  | Original | After alias fix | After range fix |
| ---------------------------------------- | -------- | --------------- | --------------- |
| Package extracted correctly              | 5/6      | 5/6             | 5/6             |
| Ecosystem extracted correctly            | 6/6      | 6/6             | 6/6             |
| Affected ranges extracted exactly        | 1/6      | 2/6             | 1/6             |
| Verdicts correct                         | 5/6      | 6/6             | 5/6             |
| Expected "unknown" reported as unknown   | 2/2      | 2/2             | 2/2             |
| Services wrongly cleared as not affected | 0        | 0               | 0               |

**Both fixes were made after the evals exposed a problem**, so the later columns
are not an independent measure on this set. Prompts were not changed.

- **express is still a miss.** At first the model's `express.js` led to "no
  matching services" although `checkout-api` runs an affected version. After the
  alias fix express passed, **only because of a bug**: the extracted range
  `+4.19.2` was read as "any version". With that fixed, the result is `unknown`:
  "a version range could not be interpreted". The other extracted range does
  cover the version, but a range like this makes the whole advisory `unknown`.
- **Range extraction is weak.** express and minimist lost a lower bound. pillow
  gave `<=10.1.0` (what its text says) where OSV has `<10.2.0`. flask gave no
  ranges.
- **Runs differ.** requests had an invented lower bound in the first and third
  runs and was exact in the second.
- **Some verdicts are right despite wrong ranges.** The two `unknown` cases
  would be unknown anyway because of the inventory row.

The set is small, so treat these as examples of failure modes rather than rates.

## Known issues

### Doubled streaming in `workers-ai-provider`

Llama 3.3 on Workers AI sends each streamed token, and each tool call fragment,
twice in one event: at the top level and in `choices[0].delta`.
`workers-ai-provider` 3.3.1 emits both, so replies were doubled and saved that
way (4.0.1 has the same parsing code). [`src/dedupe-stream.ts`](src/dedupe-stream.ts)
drops the top-level copy only when the delta copy is present, with regression
tests. It also removes an empty `tools` list that Workers AI rejects.

### Limitations

- **Prompt injection:** pasted advisory text is untrusted. It goes to the
  extraction model and stays in the chat model's context. Instructions hidden in
  it could skew the extracted fields or chat replies. Code checks catch invented
  package names and version numbers, but not a wrong operator, a number used in
  the wrong place or a dropped range, so compare the ranges with the advisory.
  The model cannot change findings: only the Approve button's agent method can.
- **No authentication:** the random instance name is the only protection. Anyone
  who learns it can use that instance, and approvals don't record who approved.
- **Detection limits:** the chat guard and the inventory detection are pattern
  based. Unusual phrasings reach the chat model, which may then give an opinion,
  and some general questions are redirected.
- **"Remediated" is not re-verified:** it records a reviewer's decision. The
  inventory isn't checked or updated.
- **Package aliases:** only an npm name ending in `.js` or `js` is resolved, and
  only to a name in the inventory. The base could be a different package, so check
  it. Other aliases can still end in "no matching services".
- **Mixed ranges:** a range like "+4.19.2 <5.0.0" is read as "<5.0.0" because the
  semver library drops the uninterpretable part, which is wider than intended.
  Fix: require every part of a range to parse.
- **Versions:** comparison uses semver. Python versions beyond plain numbers
  (`rc`, `post`, local, epochs) are reported `unknown`.
- **Coverage:** services missing from the inventory are not covered. The
  inventory is seeded demo data with a simulated sync.
- **Card actions:** clearing the chat removes the result card; approve from the
  findings panel instead.

## Run locally

Requires Node.js (developed on Node 26) and a Cloudflare account. Workers AI has
no local simulator, so even local runs call your account.

```bash
npm install
npx wrangler login
npm run dev          # http://localhost:5173
```

Checks:

```bash
npm test             # unit tests
npm run check        # format, lint, type-check
npx vite build
npm run evals        # real model calls; rewrites evals/RESULTS.md
node scripts/check-live.mjs http://localhost:5173   # smoke test, real triage
```

After changing bindings in `wrangler.jsonc`, run `npm run types`.

## Deploy

```bash
npm run deploy
node scripts/check-live.mjs https://<your-worker>.workers.dev
```

## Next steps

1. Resolve other package aliases against a registry, and warn when a name is
   close to one in the inventory.
2. Accept OSV records directly, so published ranges need no extraction.
3. Add authentication, and record who approved each remediation.
4. Use a real inventory source, and re-verify remediations against it.
5. Compare Python versions with PEP 440 rules.
6. Grow the eval set and repeat runs.

## How this was built

Built with Claude Code. The prompts are in [`PROMPTS.md`](PROMPTS.md). The
project started from Cloudflare's
[agents-starter](https://github.com/cloudflare/agents-starter) (MIT license, see
[`LICENSE`](LICENSE)).
