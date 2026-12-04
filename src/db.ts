import type { Agent } from "agents";
import type { CaseDetails, CaseView } from "./cases";

type Sql = Agent<Env>["sql"];

export type InventoryRow = {
  service: string;
  ecosystem: string;
  package: string;
  version: string;
  last_seen: string;
};

// Fake services for development. Columns: service, ecosystem, package, version
// ("" means not known), days before now that a sync last saw it.
const SEED = [
  ["checkout-api", "npm", "express", "4.17.1", 0],
  ["checkout-api", "npm", "lodash", "4.17.20", 0],
  ["auth-service", "npm", "jsonwebtoken", "8.5.1", 0],
  ["auth-service", "npm", "axios", "1.7.4", 0],
  ["image-resizer", "npm", "sharp", "0.33.5", 45],
  ["image-resizer", "PyPI", "pillow", "9.5.0", 0],
  ["report-worker", "PyPI", "requests", "2.31.0", 90],
  ["report-worker", "PyPI", "pyyaml", "6.0.1", 0],
  ["admin-portal", "PyPI", "django", "4.2.11", 0],
  ["notification-hub", "PyPI", "flask", "", 0]
] as const;

// The methods must be called as agent.sql, so pass a bound function.
export function initDatabase(sql: Sql) {
  sql`CREATE TABLE IF NOT EXISTS inventory(service TEXT, ecosystem TEXT, package TEXT, version TEXT, last_seen TEXT)`;
  sql`CREATE TABLE IF NOT EXISTS cases(id TEXT PRIMARY KEY, advisory TEXT, created_at TEXT, status TEXT)`;
  sql`CREATE TABLE IF NOT EXISTS findings(case_id TEXT, service TEXT, verdict TEXT, reason TEXT)`;

  sql`CREATE TABLE IF NOT EXISTS remediations(case_id TEXT, service TEXT, note TEXT, remediated_at TEXT)`;

  sql`CREATE TABLE IF NOT EXISTS case_details(case_id TEXT PRIMARY KEY, details TEXT)`;

  const [{ count }] = sql<{
    count: number;
  }>`SELECT COUNT(*) AS count FROM inventory`;
  if (count === 0) {
    for (const [service, ecosystem, name, version] of SEED) {
      sql`INSERT INTO inventory(service, ecosystem, package, version, last_seen)
        VALUES (${service}, ${ecosystem}, ${name}, ${version}, '')`;
    }
  }

  syncInventory(sql);
}

// Simulates an inventory sync so the demo stays valid over time: most rows were
// just seen, and the stale ones stay stale by the same amount.
function syncInventory(sql: Sql) {
  const now = Date.now();
  for (const [service, , name, , daysAgo] of SEED) {
    const lastSeen = new Date(now - daysAgo * 86_400_000).toISOString();
    sql`UPDATE inventory SET last_seen = ${lastSeen}
      WHERE service = ${service} AND package = ${name}`;
  }
}

export function createCase(sql: Sql, id: string, advisory: string) {
  sql`INSERT INTO cases(id, advisory, created_at, status)
    VALUES (${id}, ${advisory}, ${new Date().toISOString()}, 'running')`;
}

export function setCaseStatus(sql: Sql, id: string, status: string) {
  sql`UPDATE cases SET status = ${status} WHERE id = ${id}`;
}

// Replaces any earlier rows, so a retried workflow step doesn't duplicate them
export function saveFindings(
  sql: Sql,
  caseId: string,
  findings: { service: string; verdict: string; reason: string }[]
) {
  // Once triaged, a repeated step must not undo an approved remediation
  if (getCaseStatus(sql, caseId) === "triaged") return;
  sql`DELETE FROM findings WHERE case_id = ${caseId}`;
  for (const { service, verdict, reason } of findings) {
    sql`INSERT INTO findings(case_id, service, verdict, reason)
      VALUES (${caseId}, ${service}, ${verdict}, ${reason})`;
  }
  setCaseStatus(sql, caseId, "triaged");
}

export function getCaseStatus(sql: Sql, id: string) {
  return sql<{ status: string }>`SELECT status FROM cases WHERE id = ${id}`[0]
    ?.status;
}

export function listFindings(sql: Sql, caseId: string) {
  return sql<{
    service: string;
    verdict: string;
    remediated_at: string | null;
  }>`SELECT f.service, f.verdict, r.remediated_at FROM findings f
    LEFT JOIN remediations r
      ON r.case_id = f.case_id AND r.service = f.service
    WHERE f.case_id = ${caseId} ORDER BY f.service`;
}

export function recordRemediation(
  sql: Sql,
  caseId: string,
  service: string,
  note: string,
  at: string
) {
  // A service can have other rows (another version) that need no remediation
  sql`UPDATE findings SET verdict = 'remediated'
    WHERE case_id = ${caseId} AND service = ${service}
      AND verdict IN ('affected', 'unknown')`;
  sql`INSERT INTO remediations(case_id, service, note, remediated_at)
    VALUES (${caseId}, ${service}, ${note}, ${at})`;
}

export function saveCaseDetails(
  sql: Sql,
  caseId: string,
  details: CaseDetails
) {
  // The first save wins, as for findings
  sql`INSERT OR IGNORE INTO case_details(case_id, details)
    VALUES (${caseId}, ${JSON.stringify(details)})`;
}

// Every case with its findings, latest first, for the findings panel
export function loadCases(sql: Sql): CaseView[] {
  const cases = sql<{
    id: string;
    createdAt: string;
    status: string;
    excerpt: string;
    details: string | null;
  }>`SELECT c.id, c.created_at AS createdAt, c.status,
      substr(c.advisory, 1, 60) AS excerpt, d.details
    FROM cases c LEFT JOIN case_details d ON d.case_id = c.id
    ORDER BY c.created_at DESC, c.rowid DESC`;

  return cases.map((row) => {
    const details: CaseDetails | null = row.details
      ? JSON.parse(row.details)
      : null;
    const findings = sql<{
      service: string;
      verdict: string;
      reason: string;
      note: string | null;
      remediatedAt: string | null;
    }>`SELECT f.service, f.verdict, f.reason, r.note,
        r.remediated_at AS remediatedAt
      FROM findings f LEFT JOIN remediations r
        ON r.case_id = f.case_id AND r.service = f.service
        AND f.verdict = 'remediated'
      WHERE f.case_id = ${row.id} ORDER BY f.service, f.rowid`;

    return {
      ...row,
      details,
      findings: findings.map((finding) => ({
        ...finding,
        package: details?.package ?? null,
        version: details?.versions[finding.service] ?? null
      }))
    };
  });
}

export function inventoryNames(sql: Sql) {
  return sql<{ name: string }>`SELECT service AS name FROM inventory
    UNION SELECT package FROM inventory`.map((row) => row.name);
}

export function listInventory(sql: Sql, service?: string) {
  const filter = service || null;
  return sql<InventoryRow>`SELECT service, ecosystem, package, version, last_seen
    FROM inventory WHERE ${filter} IS NULL OR service = ${filter}
    ORDER BY service, package`;
}
