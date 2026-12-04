import { readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
const input = JSON.parse(readFileSync(0, "utf8"));
const prompt = (input.prompt || "")
  .replace(/<ide_[a-z_]+>[\s\S]*?<\/ide_[a-z_]+>/g, "")
  .replace(/<\\?\/?pasted_content[^>]*>/g, "")
  .replace(/<agent-message[\s\S]*?<\/agent-message>/g, "")
  .trim();
if (prompt && !prompt.startsWith("/")) {
  const ts = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
  appendFileSync(
    join(input.cwd || process.cwd(), "PROMPTS.md"),
    `\n### ${ts}\n\n~~~~\n${prompt}\n~~~~\n`
  );
}
