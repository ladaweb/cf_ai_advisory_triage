// Smoke test of a running app: node scripts/check-live.mjs [base URL]
// It creates a throwaway agent instance and runs one real triage on it.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const base =
  process.argv[2] ?? "https://cf-ai-advisory-triage.ladadulina.workers.dev";
const ADVISORY =
  "CVE-2021-23337: all versions of the npm package lodash before 4.17.21 are vulnerable to command injection. Upgrade to 4.17.21.";

const page = await fetch(base);
const html = await page.text();
assert.equal(page.status, 200);
assert.match(html, /<title>Advisory Triage<\/title>/);
const script = /src="([^"]+\.js)"/.exec(html)?.[1];
assert.equal((await fetch(new URL(script, base))).status, 200);
console.log("ok   page and script load");

async function open() {
  const url = `${base}/agents/triage-agent/${randomUUID()}`;
  const ws = new WebSocket(url.replace(/^http/, "ws"));
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("WebSocket failed"));
  });
  let calls = 0;
  const wait = (match, send) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 90_000);
      ws.addEventListener("message", function listen(event) {
        const message = JSON.parse(event.data);
        if (!match(message)) return;
        clearTimeout(timer);
        ws.removeEventListener("message", listen);
        resolve(message);
      });
      if (send) ws.send(JSON.stringify(send));
    });
  const rpc = (method, ...args) => {
    const id = `r${++calls}`;
    return wait((m) => m.type === "rpc" && m.id === id, {
      type: "rpc",
      id,
      method,
      args
    });
  };
  return { ws, wait, rpc };
}

const visitor = await open();
const done = visitor.wait((m) => m.type === "triage-done");
const started = await visitor.rpc("startTriage", ADVISORY);
assert.ok(started.success, started.error);
await done;
const [triaged] = (await visitor.rpc("getCases")).result;
assert.equal(triaged.status, "triaged");
console.log(
  "ok   triage:",
  triaged.findings.map((f) => `${f.service} ${f.version} ${f.verdict}`)
);
assert.deepEqual(
  triaged.findings.map((f) => [f.service, f.verdict]),
  [["checkout-api", "affected"]]
);

const other = await open();
assert.deepEqual((await other.rpc("getCases")).result, []);
const stolen = await other.rpc("markRemediated", triaged.id, "checkout-api");
assert.equal(stolen.success, false);
console.log("ok   another instance sees and changes nothing");

const approved = await visitor.rpc(
  "markRemediated",
  triaged.id,
  "checkout-api",
  "smoke test"
);
assert.ok(approved.success, approved.error);
const [after] = (await visitor.rpc("getCases")).result;
assert.equal(after.findings[0].verdict, "remediated");
console.log("ok   approval recorded");

let reply = "";
visitor.ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.type === "cf_agent_use_chat_response") reply += message.body;
});
await visitor.wait((m) => m.type === "cf_agent_use_chat_response" && m.done, {
  type: "cf_agent_use_chat_request",
  id: "chat-1",
  init: {
    method: "POST",
    body: JSON.stringify({
      messages: [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Which services are affected?" }]
        }
      ]
    })
  }
});
assert.match(reply, /click 'Triage this advisory'/);
console.log("ok   chat guard");

visitor.ws.close();
other.ws.close();
