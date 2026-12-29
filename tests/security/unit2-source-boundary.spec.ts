import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
const root = resolve(process.cwd());
describe("Unit 2 source boundary", () => {
  it("keeps Unit 2 migration DDL in four ordered SQL files and omits provider/policy behavior", async () => {
    const migrations = [
      "202609300001_unit2_roles_and_schemas.sql",
      "202609300002_unit2_scope_and_rls.sql",
      "202609300003_unit2_append_only_audit.sql",
      "202609300004_unit2_reservation_outbox.sql",
    ];
    for (const file of migrations)
      expect(
        await readFile(resolve(root, "db/migrations", file), "utf8"),
      ).toContain("-- up migration");
    const all = await Promise.all(
      migrations.map((file) =>
        readFile(resolve(root, "db/migrations", file), "utf8"),
      ),
    );
    const text = all.join(String.fromCharCode(10)).toLowerCase();
    expect(text).not.toMatch(
      /rhombus|hubspot|supabase|auth0|webhook|refund|door/,
    );
    expect(text).not.toMatch(
      /on\s+delete\s+cascade|\bdrop\s+(?:table|schema|database)\b/,
    );
    expect(text).not.toMatch(
      /\b(?:dispatch|queue|inbox|checkpoint|replay|provider[_ -]?(?:attempt|receipt|result))\b/,
    );
    expect(text).toContain("force row level security");
    expect(text).toContain("security definer");
    expect(text).toContain("nulls not distinct");
  });
});
