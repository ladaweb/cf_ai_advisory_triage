// Decides in code whether a chat message would draw a triage verdict from the
// model. Such messages get a fixed reply instead: only the workflow, with its
// checks, may say what is affected. Unusual phrasings can slip through.

export const TRIAGE_REDIRECT =
  "To check our services, paste the advisory and click 'Triage this advisory'. Results appear in the Triage result card.";

const ADVISORY_ID = /\b(?:CVE-\d{4}-\d{4,}|GHSA(?:-[0-9a-z]{4}){3})\b/i;

// Advisory wording counts only alongside a version number
const ADVISORY_WORD = /\b(?:vulnerab|affected|advisor(?:y|ies)|patch|upgrad)/i;
const VERSION = /\bv?\d+\.\d+|\bversions?\s+v?\d/i;

const STATE = "(?:affected|vulnerable|impacted|exposed|at risk)";

// Questions about what of ours is affected. `names` are our service and package
// names. [^.?!]* keeps a match within one sentence.
function asksWhatIsAffected(text: string, names: string[]) {
  const ours = [
    "we",
    "our \\w+",
    "(?:any )?(?:of (?:our|the) )?services?",
    ...names
      .filter(Boolean)
      .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  ].join("|");

  return [
    // "Which services are affected?", "What is vulnerable?"
    `\\b(?:which|what)\\b[^.?!]*\\b(?:services?|we|our|is|are)\\b[^.?!]*\\b${STATE}\\b(?!\\s+(?:to )?mean)`,
    // "Are we affected?", "Is checkout-api vulnerable?"
    `\\b(?:is|are|am|was|were)\\s+(?:${ours})(?![\\w-])[^.?!]*\\b${STATE}\\b`,
    // "List the affected services"
    `\\b${STATE}\\s+services?\\b`
  ].some((pattern) => new RegExp(pattern, "i").test(text));
}

export function needsTriage(text: string, names: string[] = []) {
  return (
    ADVISORY_ID.test(text) ||
    (ADVISORY_WORD.test(text) && VERSION.test(text)) ||
    asksWhatIsAffected(text, names)
  );
}
