import { readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
const input = JSON.parse(readFileSync(0, "utf8"));
const prompt = (input.prompt || "").trim();
if (prompt && !prompt.startsWith("/")) {
  const ts = new Date().toISOString().slice(0, 16).replace("T", " ");
  appendFileSync(join(input.cwd || process.cwd(), "PROMPTS.md"), `\n### ${ts}\n\n~~~~\n${prompt}\n~~~~\n`);
}
