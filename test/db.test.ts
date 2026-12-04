import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initDatabase, listInventory } from "../src/db";

function memorySql() {
  const db = new DatabaseSync(":memory:");
  return ((strings: TemplateStringsArray, ...values: (string | null)[]) =>
    db.prepare(strings.join("?")).all(...values)) as unknown as Parameters<
    typeof initDatabase
  >[0];
}

const DAY = 86_400_000;

describe("initDatabase", () => {
  afterEach(() => vi.useRealTimers());

  it("seeds once and refreshes last_seen on every start", () => {
    vi.useFakeTimers();
    const sql = memorySql();
    vi.setSystemTime("2026-01-01T00:00:00Z");
    initDatabase(sql);
    vi.setSystemTime("2026-06-01T00:00:00Z");
    initDatabase(sql);

    const rows = listInventory(sql);
    const ages = rows.map(
      (row) => (Date.now() - Date.parse(row.last_seen)) / DAY
    );
    expect(rows).toHaveLength(10);
    expect(ages.filter((age) => age > 0).sort()).toEqual([45, 90]);
    expect(ages.filter((age) => age === 0)).toHaveLength(8);
    expect(rows.filter((row) => row.version === "")).toHaveLength(1);
  });
});
