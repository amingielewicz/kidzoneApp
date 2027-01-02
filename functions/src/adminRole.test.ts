import type {Auth} from "firebase-admin/auth";
import type {Firestore} from "firebase-admin/firestore";
import {describe, expect, it, vi} from "vitest";
import {syncAdminClaim} from "./adminRole";

function fakeDb(data?: Record<string, unknown>) {
  const doc = vi.fn(() => ({get: async () => ({data: () => data})}));
  const collection = vi.fn(() => ({doc}));
  return {db: {collection} as unknown as Firestore, collection, doc};
}

function fakeAuth(error?: unknown) {
  const setCustomUserClaims = vi.fn(async () => {
    if (error) throw error;
  });
  const revokeRefreshTokens = vi.fn(async () => undefined);
  const auth = {setCustomUserClaims, revokeRefreshTokens} as unknown as Auth;
  return {auth, setCustomUserClaims, revokeRefreshTokens};
}

describe("syncAdminClaim", () => {
  it("grants the claim from the non-public roles collection", async () => {
    const {db, collection, doc} = fakeDb({role: "admin"});
    const {auth, setCustomUserClaims, revokeRefreshTokens} = fakeAuth();
    expect(await syncAdminClaim(db, auth, "u1")).toBe(true);
    expect(collection).toHaveBeenCalledWith("user_roles");
    expect(doc).toHaveBeenCalledWith("u1");
    expect(setCustomUserClaims).toHaveBeenCalledWith("u1", {admin: true});
    expect(revokeRefreshTokens).not.toHaveBeenCalled();
  });

  it("removes the claim and ends sessions when the role is missing or different", async () => {
    for (const data of [undefined, {role: "user"}]) {
      const {auth, setCustomUserClaims, revokeRefreshTokens} = fakeAuth();
      expect(await syncAdminClaim(fakeDb(data).db, auth, "u1")).toBe(false);
      expect(setCustomUserClaims).toHaveBeenCalledWith("u1", {admin: false});
      expect(revokeRefreshTokens).toHaveBeenCalledWith("u1");
    }
  });

  it("ignores a deleted account but reports other errors", async () => {
    const missing = fakeAuth({code: "auth/user-not-found"});
    await expect(syncAdminClaim(fakeDb().db, missing.auth, "u1")).resolves.toBe(false);
    const broken = fakeAuth({code: "auth/internal-error"});
    await expect(syncAdminClaim(fakeDb().db, broken.auth, "u1")).rejects.toEqual({code: "auth/internal-error"});
  });
});
