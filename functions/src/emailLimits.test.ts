import type {Firestore} from "firebase-admin/firestore";
import {beforeEach, describe, expect, it} from "vitest";
import {
  ADMIN_EMAIL_QUOTAS, ADMIN_LIMIT_NOTICE_QUOTAS, authEmailQuotas, clientIp, contactQuotas, farewellQuotas, reserveEmail,
} from "./emailLimits";

/** Minimalna baza w pamięci: tylko to, czego używa `reserveEmail`. */
function memoryDb(): Firestore {
  const docs = new Map<string, unknown>();
  return {
    collection: () => ({doc: (id: string) => id}),
    runTransaction: (run: (tx: unknown) => unknown) => run({
      get: async (id: string) => ({data: () => docs.get(id)}),
      set: (id: string, data: unknown) => docs.set(id, data),
    }),
  } as unknown as Firestore;
}

describe("emailLimits", () => {
  let db: Firestore;
  beforeEach(() => {
    db = memoryDb();
  });

  const send = (type: "verify" | "reset" | "change", to: string, ip: string, uid?: string) =>
    reserveEmail(db, authEmailQuotas(type, to, ip, uid));

  it("ignores addresses that the client puts in the header", () => {
    expect(clientIp("203.0.113.7")).toBe("203.0.113.7");
    expect(clientIp("1.1.1.1, 2.2.2.2, 203.0.113.7")).toBe("203.0.113.7");
    expect(clientIp(["1.1.1.1", "203.0.113.7"])).toBe("203.0.113.7");
    expect(clientIp(undefined, "10.0.0.1")).toBe("10.0.0.1");
  });

  it("gives no extra sends for a changed header", async () => {
    const results = [];
    for (let i = 0; i < 31; i++) {
      results.push(await send("verify", `user${i}@example.com`, clientIp(`1.1.1.${i}, 203.0.113.7`)));
    }
    expect(results.filter(Boolean)).toHaveLength(30);
    expect(results[30]).toBe(false);
  });

  it("stops admin notifications at fifty a day and announces it once", async () => {
    for (let i = 0; i < 50; i++) expect(await reserveEmail(db, ADMIN_EMAIL_QUOTAS)).toBe(true);
    expect(await reserveEmail(db, ADMIN_EMAIL_QUOTAS)).toBe(false);
    expect(await reserveEmail(db, ADMIN_LIMIT_NOTICE_QUOTAS)).toBe(true);
    expect(await reserveEmail(db, ADMIN_LIMIT_NOTICE_QUOTAS)).toBe(false);
  });

  it("allows five contact messages a day per account", async () => {
    for (let i = 0; i < 5; i++) expect(await reserveEmail(db, contactQuotas("u1"))).toBe(true);
    expect(await reserveEmail(db, contactQuotas("u1"))).toBe(false);
    expect(await reserveEmail(db, contactQuotas("u2"))).toBe(true);
  });

  it("allows three address changes a day per account, whatever the address and IP", async () => {
    for (let i = 0; i < 3; i++) expect(await send("change", `a${i}@example.com`, `ip${i}`, "u1")).toBe(true);
    expect(await send("change", "a4@example.com", "ip4", "u1")).toBe(false);
    expect(await send("change", "a4@example.com", "ip4", "u2")).toBe(true);
  });

  it("stops address changes at fifty a day without touching password resets", async () => {
    for (let i = 0; i < 50; i++) expect(await send("change", `a${i}@example.com`, `ip${i}`, `u${i}`)).toBe(true);
    expect(await send("change", "next@example.com", "next", "next")).toBe(false);
    expect(await send("reset", "next@example.com", "next")).toBe(true);
    expect(await send("verify", "next@example.com", "next")).toBe(true);
  });

  it("does not use up the shared limit with rejected attempts", async () => {
    for (let i = 0; i < 20; i++) await send("change", `a${i}@example.com`, "ip", "u1");
    for (let i = 0; i < 47; i++) expect(await send("change", `b${i}@example.com`, `ip${i}`, `v${i}`)).toBe(true);
    expect(await send("change", "last@example.com", "last", "last")).toBe(false);
  });

  it("says goodbye once per account", async () => {
    expect(await reserveEmail(db, farewellQuotas("u1", "a@example.com"))).toBe(true);
    expect(await reserveEmail(db, farewellQuotas("u1", "b@example.com"))).toBe(false);
    expect(await reserveEmail(db, farewellQuotas("u2", "a@example.com"))).toBe(true);
  });
});
