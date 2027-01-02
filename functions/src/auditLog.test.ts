import {FieldValue, Firestore, Timestamp} from "firebase-admin/firestore";
import {describe, expect, it, vi} from "vitest";
import {forgetAuditEmails} from "./auditLog";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

describe("forgetAuditEmails", () => {
  it("removes only addresses older than 90 days", async () => {
    const entry = (id: string, ageDays: number) => ({ref: id, get: () => Timestamp.fromMillis(NOW - ageDays * DAY)});
    const found: Record<string, unknown[]> = {
      "details.userEmail": [entry("old", 91), entry("new", 89), {ref: "broken", get: () => undefined}],
      "details.newEmail": [entry("changed", 200)],
    };
    const update = vi.fn();
    const db = {
      collection: () => ({where: (field: string) => ({get: async () => ({docs: found[field]})})}),
      batch: () => ({update, commit: async () => undefined}),
    } as unknown as Firestore;

    expect(await forgetAuditEmails(db, NOW)).toBe(2);
    expect(update.mock.calls).toEqual([
      ["old", {"details.userEmail": FieldValue.delete()}],
      ["changed", {"details.newEmail": FieldValue.delete()}],
    ]);
  });
});
