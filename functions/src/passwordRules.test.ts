import {describe, expect, it} from "vitest";

// Plik strony jest poza `src`, więc ścieżka w zmiennej omija sprawdzanie typów.
const path = new URL("../../public/assets/password-rules.js", import.meta.url).href;
const {checkPassword} = await import(/* @vite-ignore */ path);
const isValid = (password: string) => Object.values(checkPassword(password)).every(Boolean);

/** Te same przykłady co w `PasswordPolicyTest` aplikacji. */
describe("password rules on the reset page", () => {
  it.each(["StrongP@ss1", "Abcdef@1", "Abcdefg-", "Abcdefg`", "Ąbcdefg!", "abcdefŹ!"])("accepts %s", (password) => {
    expect(isValid(password)).toBe(true);
  });

  it.each(["", "Short@1", "ABCDEFGH@1", "abcdefgh@1", "Abcdefgh1", "Abcdefg 1", "Abcdefg+", "Abcdefg="])(
    "rejects \"%s\"",
    (password) => {
      expect(isValid(password)).toBe(false);
    },
  );

  it("reports each rule separately", () => {
    expect(checkPassword("abcdefgh")).toEqual({length: true, lowercase: true, uppercase: false, special: false});
  });
});
