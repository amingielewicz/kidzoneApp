import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import {AMENITY_LABELS, amenityNames} from "./amenities";

describe("amenities", () => {
  it("has a name for every key of the Android enum", () => {
    const source = readFileSync("../app/src/main/java/com/kidzone/domain/model/Amenity.kt", "utf8");
    const enumBody = source.split("enum class Amenity(")[1].split("companion object")[0];
    const keys = [...enumBody.matchAll(/^ {4}([A-Z][A-Z_]+)\(/gm)].map((match) => match[1]);
    expect(keys.length).toBeGreaterThan(30);
    expect(Object.keys(AMENITY_LABELS).sort()).toEqual(keys.sort());
  });

  it("shows names instead of codes, also for old keys", () => {
    expect(amenityNames(["DRINKING_WATER", "WHEELCHAIR_ACCESSIBLE", "FENCING"]))
      .toBe("Woda pitna / fontanna, Dostęp / miejsce dla wózka, Ogrodzenie");
  });
});
