import type {Firestore} from "firebase-admin/firestore";
import {describe, expect, it} from "vitest";
import {anonymizeUserContent} from "./accountDeletion";

type Doc = Record<string, unknown>;

/** Minimalna baza w pamięci: tylko zapytanie po równości i paczki zapisów. */
function fakeDb(data: Record<string, Doc[]>) {
  const batchSizes: number[] = [];
  const db = {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: unknown) => ({
        select: () => ({
          get: async () => ({docs: (data[name] || []).filter((d) => d[field] === value).map((ref) => ({ref}))}),
        }),
      }),
    }),
    batch: () => {
      const writes: Array<() => void> = [];
      return {
        update: (ref: Doc, changes: Doc) => writes.push(() => Object.assign(ref, changes)),
        commit: async () => {
          batchSizes.push(writes.length);
          writes.forEach((write) => write());
        },
      };
    },
  };
  return {db: db as unknown as Firestore, batchSizes};
}

describe("anonymizeUserContent", () => {
  it("unlinks only the deleted user's reviews and places and keeps their content", async () => {
    const data = {
      reviews: [
        {userId: "u1", authorName: "Ala", comment: "Super", rating: 5},
        {userId: "u2", authorName: "Ola", comment: "OK", rating: 4},
      ],
      places: [{ownerUserId: "u1", name: "Park"}, {ownerUserId: "u2", name: "Plac"}],
    };

    expect(await anonymizeUserContent(fakeDb(data).db, "u1")).toEqual({reviews: 1, places: 1});
    expect(data).toEqual({
      reviews: [
        {userId: "", authorName: "Inactive user", comment: "Super", rating: 5},
        {userId: "u2", authorName: "Ola", comment: "OK", rating: 4},
      ],
      places: [{ownerUserId: "", name: "Park"}, {ownerUserId: "u2", name: "Plac"}],
    });
  });

  it("splits more than 500 documents into batches", async () => {
    const reviews = Array.from({length: 501}, () => ({userId: "u1"}));
    const {db, batchSizes} = fakeDb({reviews});
    await anonymizeUserContent(db, "u1");
    expect(batchSizes).toEqual([500, 1]);
    expect(reviews.every((r) => r.userId === "")).toBe(true);
  });

  it("does nothing for a user without content", async () => {
    const {db, batchSizes} = fakeDb({});
    expect(await anonymizeUserContent(db, "u1")).toEqual({reviews: 0, places: 0});
    expect(batchSizes).toEqual([]);
  });
});
