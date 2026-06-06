import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pendingMigration = readFileSync(
  "supabase/migrations-pending/20260605_harden_generated_writes_and_owner_fks.sql",
  "utf8"
);

describe("pending Supabase hardening migration", () => {
  it("is apply-safe against the current baseline and closes generated storage writes", () => {
    expect(pendingMigration).toContain("if not exists");
    expect(pendingMigration).toContain("generation_tasks_owner_pair_unique");
    expect(pendingMigration).toContain("drop policy if exists storage_generated_insert_owner_prefix");
    expect(pendingMigration).toContain("drop policy if exists storage_generated_update_owner_prefix");
    expect(pendingMigration).toContain("drop policy if exists storage_generated_delete_owner_prefix");
  });

  it("keeps owner_id intact when nullable composite references are deleted", () => {
    expect(pendingMigration).toContain("on delete set null (task_id)");
    expect(pendingMigration).toContain("on delete set null (cover_asset_id)");
    expect(pendingMigration).toContain("on delete set null (result_asset_id)");
  });
});
