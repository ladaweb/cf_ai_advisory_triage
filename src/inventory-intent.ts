// Decides in code whether a message is about our inventory. Only then is the
// model given list_inventory: with a tool attached, Llama 3.3 tends to call it
// or refuse, even for unrelated questions.
const PHRASES = ["inventory", "services", "what do we run"];

// A whole word or name: "flask" does not match "flasks", and "auth-service"
// does not match "oauth-service".
function mentions(text: string, term: string) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, "i").test(text);
}

// `names` are the service and package names in the inventory table.
export function isInventoryQuestion(text: string, names: string[]) {
  return [...PHRASES, ...names].some(
    (term) => term !== "" && mentions(text, term)
  );
}
