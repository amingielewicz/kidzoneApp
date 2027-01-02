import type {Auth} from "firebase-admin/auth";
import type {Firestore} from "firebase-admin/firestore";
import {describe, expect, it} from "vitest";
import {loadUserContact} from "./userContact";

type Data = Record<string, unknown> | undefined;

function fakeDb(user: Data, profile: Data): Firestore {
  const snapshot = (data: Data) => ({get: async () => ({exists: data !== undefined, data: () => data})});
  return {
    collection: () => ({doc: () => ({...snapshot(user), collection: () => ({doc: () => snapshot(profile)})})}),
  } as unknown as Firestore;
}

const fakeAuth = (email?: string) => ({
  getUser: async () => {
    if (!email) throw Object.assign(new Error("missing"), {code: "auth/user-not-found"});
    return {email};
  },
}) as unknown as Auth;

describe("loadUserContact", () => {
  it("uses the account address when the profile copy is out of date", async () => {
    const db = fakeDb({name: "Ala"}, {email: "old@example.com", emailNotificationsEnabled: false});
    expect(await loadUserContact(db, fakeAuth("current@example.com"), "u1"))
      .toEqual({exists: true, name: "Ala", email: "current@example.com", emailEnabled: false});
  });

  it("falls back to the stored address when the account is gone", async () => {
    expect((await loadUserContact(fakeDb({}, {email: "a@example.com"}), fakeAuth(), "u1")).email).toBe("a@example.com");
    expect((await loadUserContact(fakeDb({email: "b@example.com"}, undefined), fakeAuth(), "u1")).email).toBe("b@example.com");
    expect(await loadUserContact(fakeDb(undefined, undefined), fakeAuth(), "u1"))
      .toEqual({exists: false, name: "", email: "", emailEnabled: true});
  });
});
