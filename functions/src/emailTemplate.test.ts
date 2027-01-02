import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import {addressChangedTemplate, authEmail, AuthEmailType, authErrorReason, emailButton, EmailLanguage, greetingName, nextSendTimes, wrapInTemplate} from "./emailTemplate";

const LINK = "https://example.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=abc&lang=en";

describe("emailTemplate", () => {
  it("shows the logo and styles plain tags inline", () => {
    const html = wrapInTemplate("Tytuł", "<p>Treść</p><table><tr><td>A</td><td>B</td></tr></table>");
    expect(html).toContain("kidzone-logo.png");
    expect(html).not.toMatch(/<(p|td|table)>/);
    expect(html).not.toContain("<style");
  });

  it("escapes the button address and label", () => {
    expect(emailButton("https://a.pl/?a=1&b=\"x", "<b>")).toContain("href=\"https://a.pl/?a=1&amp;b=&quot;x\"");
    expect(emailButton("https://a.pl", "<b>")).toContain("&lt;b&gt;");
  });

  it.each<[AuthEmailType, EmailLanguage, string]>([
    ["verify", "pl", "Potwierdź adres"],
    ["reset", "pl", "Ustaw nowe hasło"],
    ["change", "pl", "Potwierdź nowy adres"],
    ["verify", "en", "Confirm address"],
    ["reset", "en", "Set a new password"],
    ["change", "en", "Confirm new address"],
  ])("builds the %s email in %s with a button instead of a bare link", (type, language, button) => {
    const {html, text} = authEmail(type, language, "Ala", LINK);
    expect(html).toContain(`>${button}</a>`);
    expect(html.match(/oobCode=abc/g)).toHaveLength(1);
    expect(html).toContain(`lang=${language}`);
    expect(text).toContain("oobCode=abc");
  });

  it("escapes the user name and copes with a missing one", () => {
    expect(authEmail("verify", "pl", "<img src=x>", LINK).html).not.toContain("<img src=x>");
    expect(authEmail("verify", "pl", "", LINK).html).toContain("Cześć!");
  });

  it("uses the account name only for a confirmed address", () => {
    const user = {displayName: "Ala", emailVerified: true};
    expect(greetingName("reset", user)).toBe("Ala");
    expect(greetingName("change", user)).toBe("");
    expect(greetingName("verify", {...user, emailVerified: false})).toBe("");
    expect(greetingName("reset", {...user, emailVerified: false})).toBe("");
    expect(greetingName("reset", {emailVerified: true})).toBe("");
  });

  it.each<AuthEmailType>(["verify", "reset", "change"])("sends people to the kidZone page (%s)", (type) => {
    const {text} = authEmail(type, "pl", "", LINK);
    expect(text).toContain("https://example.firebaseapp.com/account-action?mode=verifyEmail&oobCode=abc&lang=pl");
    expect(text).not.toContain("/__/auth/action");
  });

  it("keeps the template pasted in the Firebase console up to date", () => {
    const file = new URL("../../docs/backend/email-address-changed.html", import.meta.url);
    expect(readFileSync(file, "utf8").replace(/\r\n/g, "\n")).toBe(addressChangedTemplate());
    expect(addressChangedTemplate()).toContain("href=\"%LINK%\"");
  });

  it("reads only the error code from a Firebase response", () => {
    const message = "An internal error has occurred. Raw server response: " +
      "\"{\"error\":{\"message\":\"TOO_MANY_ATTEMPTS_TRY_LATER\",\"email\":\"a@example.com\"}}\"";
    expect(authErrorReason({code: "auth/internal-error", message})).toBe("TOO_MANY_ATTEMPTS_TRY_LATER");
    expect(authErrorReason({code: "auth/user-not-found", message: "No user."})).toBe("auth/user-not-found");
    expect(authErrorReason(undefined)).toBe("unknown");
  });

  it("limits sends within an hour", () => {
    const now = 10_000_000;
    const limits = [{max: 2, minutes: 60}];
    expect(nextSendTimes(undefined, now, limits)).toEqual([now]);
    expect(nextSendTimes([now - 2, now - 1], now, limits)).toBeNull();
    expect(nextSendTimes([now - 3_600_001, now - 1], now, limits)).toEqual([now - 1, now]);
  });

  it("applies the short and the daily limit together", () => {
    const minute = 60_000;
    const now = 10_000 * minute;
    const limits = [{max: 2, minutes: 15}, {max: 3, minutes: 24 * 60}];
    expect(nextSendTimes([now - 14 * minute, now - minute], now, limits)).toBeNull();
    const spread = [now - 60 * minute, now - 20 * minute];
    expect(nextSendTimes(spread, now, limits)).toEqual([...spread, now]);
    expect(nextSendTimes([now - 90 * minute, ...spread], now, limits)).toBeNull();
  });
});
