// Each browser gets its own agent instance, so visitors can't see or change each
// other's cases. The random name is the only protection: it is not a login.
const KEY = "triage-agent-name";

export function instanceName(storage: Storage = localStorage) {
  let name = storage.getItem(KEY);
  if (!name) {
    name = crypto.randomUUID();
    storage.setItem(KEY, name);
  }
  return name;
}
