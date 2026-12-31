import {describe, expect, it} from "vitest";
import {
  averageRating,
  escapeHtml,
  extractBearerToken,
  farewellRecipient,
  isFirstTermsAcceptance,
  mapPhotoReason,
  mapReason,
  mapReviewReason,
  mapUserReason,
  removePhotoFields,
  renderAdminResponse,
  safePhotoUrl,
  waitUntil,
  wasPhotoDeletedByAdmin,
} from "./adminHelpers";

describe("adminHelpers", () => {
  it("cleans up only photos that an admin deleted", () => {
    expect(wasPhotoDeletedByAdmin({status: "resolved", action: "deleted"})).toBe(true);
    expect(wasPhotoDeletedByAdmin({status: "resolved"})).toBe(false);
    expect(wasPhotoDeletedByAdmin({status: "pending", action: "deleted"})).toBe(false);
  });

  describe("extractBearerToken", () => {
    it("returns token from a valid Authorization header", () => {
      expect(extractBearerToken({authorization: "Bearer abc.def"})).toBe("abc.def");
    });

    it("uses the first Authorization header when multiple are provided", () => {
      expect(extractBearerToken({authorization: ["Bearer first", "Bearer second"]})).toBe("first");
    });

    it("rejects missing, malformed, and empty bearer tokens", () => {
      expect(extractBearerToken({})).toBeNull();
      expect(extractBearerToken({authorization: "Basic abc"})).toBeNull();
      expect(extractBearerToken({authorization: "Bearer   "})).toBeNull();
    });
  });

  describe("farewellRecipient", () => {
    it("takes the address from the deleted private profile", () => {
      expect(farewellRecipient({email: " user@example.com "})).toBe("user@example.com");
    });

    it("returns nothing without an address or when an admin deleted the account", () => {
      expect(farewellRecipient(undefined)).toBe("");
      expect(farewellRecipient({email: null})).toBe("");
      expect(farewellRecipient({email: "user@example.com", deletedByAdmin: true})).toBe("");
    });
  });

  describe("waitUntil", () => {
    it("retries until the condition is met", async () => {
      let calls = 0;
      expect(await waitUntil(async () => ++calls === 3, 5, 0)).toBe(true);
      expect(calls).toBe(3);
    });

    it("gives up after the last attempt", async () => {
      let calls = 0;
      expect(await waitUntil(async () => {
        calls++;
        return false;
      }, 3, 0)).toBe(false);
      expect(calls).toBe(3);
    });
  });

  it("escapes HTML-sensitive characters", () => {
    expect(escapeHtml("<script a=\"b\">&'</script>"))
      .toBe("&lt;script a=&quot;b&quot;&gt;&amp;&#039;&lt;/script&gt;");
  });

  it("maps known report reasons and keeps unknown reason codes visible", () => {
    expect(mapReason("DUPLICATE")).toBe("Duplikat innego miejsca [DUPLICATE]");
    expect(mapReviewReason("OFFENSIVE")).toBe("Obraźliwa treść [OFFENSIVE]");
    expect(mapUserReason("SPAM")).toBe("Spam / reklama [SPAM]");
    expect(mapPhotoReason("COPYRIGHT")).toBe("Narusza prawa autorskie [COPYRIGHT]");
    expect(mapReason("CUSTOM")).toBe("CUSTOM [CUSTOM]");
  });

  it("escapes non-string values without throwing", () => {
    expect(escapeHtml(5)).toBe("5");
    expect(escapeHtml(undefined)).toBe("");
  });

  it("accepts only https photo URLs", () => {
    expect(safePhotoUrl("https://example.com/a.webp")).toBe("https://example.com/a.webp");
    expect(safePhotoUrl("javascript:alert(1)")).toBe("");
    expect(safePhotoUrl(undefined)).toBe("");
  });

  it("averages ratings to two decimals", () => {
    expect(averageRating([5, 4, 4])).toBe(4.33);
    expect(averageRating([])).toBe(0);
  });

  it("removes a photo together with its hash and uploader", () => {
    const data = {
      photoUrls: ["https://a", "https://b"],
      photoHashes: {"https://a": "h1", "https://b": "h2"},
      photoUploadedBy: {"https://a": "u1"},
    };

    expect(removePhotoFields(data, "https://a")).toEqual({
      photoUrls: ["https://b"],
      photoHashes: {"https://b": "h2"},
      photoUploadedBy: {},
    });
  });

  it("leaves the legacy photoHashes list untouched", () => {
    expect(removePhotoFields({photoUrls: ["https://a"], photoHashes: ["h1"]}, "https://a"))
      .toEqual({photoUrls: []});
  });

  it("detects only the first terms acceptance", () => {
    expect(isFirstTermsAcceptance({tosAcceptedAtMillis: 0}, {tosAcceptedAtMillis: 5})).toBe(true);
    expect(isFirstTermsAcceptance({}, {tosAcceptedAtMillis: 5})).toBe(true);
    expect(isFirstTermsAcceptance({tosAcceptedAtMillis: 0}, {tosAcceptedAtMillis: 0, name: "A"})).toBe(false);
    expect(isFirstTermsAcceptance({tosAcceptedAtMillis: 5}, {tosAcceptedAtMillis: 9})).toBe(false);
    expect(isFirstTermsAcceptance({}, {})).toBe(false);
  });

  it("renders escaped admin response HTML", () => {
    const html = renderAdminResponse("<Błąd>", "Nieprawidłowe <id>");

    expect(html).toContain("kidZone Admin Panel");
    expect(html).toContain("&lt;Błąd&gt;");
    expect(html).toContain("Nieprawidłowe &lt;id&gt;");
    expect(html).not.toContain("<Błąd>");
    expect(html).not.toContain("Nieprawidłowe <id>");
  });
});
