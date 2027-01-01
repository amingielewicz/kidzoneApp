import {describe, expect, it} from "vitest";
import {lastActivity} from "./userActivity";

describe("last activity", () => {
  it("takes the later of sign-in and session refresh", () => {
    const earlier = "Fri, 01 Jan 2027 10:00:00 GMT";
    const later = "Fri, 01 Jan 2027 12:00:00 GMT";
    expect(lastActivity([
      {uid: "a", metadata: {lastSignInTime: earlier, lastRefreshTime: later}},
      {uid: "b", metadata: {lastSignInTime: later, lastRefreshTime: null}},
    ])).toEqual({a: Date.parse(later), b: Date.parse(later)});
  });

  it("skips accounts that never signed in", () => {
    expect(lastActivity([
      {uid: "a", metadata: {}},
      {uid: "b", metadata: {lastSignInTime: "", lastRefreshTime: null}},
    ])).toEqual({});
  });
});
