import {describe, expect, it} from "vitest";
import {
  averageRating,
  banEndText,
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
  leftoverPhotoPath,
  photoStoragePath,
  safePhotoUrl,
  waitUntil,
} from "./adminHelpers";

describe("adminHelpers", () => {
  it("shows the end of a ban in Polish time, in winter and in summer", () => {
    expect(banEndText(Date.UTC(2027, 0, 9, 19, 30))).toMatch(/09\.01\.2027.*20:30/);
    expect(banEndText(Date.UTC(2027, 6, 9, 22, 30))).toMatch(/10\.07\.2027.*00:30/);
  });

  it("cleans up only files left by adminDeletePhoto", () => {
    const leftoverFile = "places/u/p/photos/a.webp";
    expect(leftoverPhotoPath({action: "deleted", leftoverFile})).toBe(leftoverFile);
    expect(leftoverPhotoPath({action: "deleted", photoUrl: "https://example.com/a"})).toBe("");
    expect(leftoverPhotoPath({leftoverFile})).toBe("");
  });

  describe("photoStoragePath", () => {
    const bucket = "app.firebasestorage.app";
    const url = (path: string, name = bucket) =>
      `https://firebasestorage.googleapis.com/v0/b/${name}/o/${encodeURIComponent(path)}?alt=media&token=x`;

    it.each(["places/u/p/photos/a.webp", "reviews/u/r/photos/ż 1.webp", "places/old/a.jpg"])("accepts %s", (path) => {
      expect(photoStoragePath(url(path), bucket)).toBe(path);
    });

    it.each([
      url("avatars/u/a.webp"),
      url("other/a.webp"),
      url("places/"),
      url("places/u/a.webp", "another-bucket"),
      url("places/u/a.webp").replace("https:", "http:"),
      url("places/u/a.webp").replace("firebasestorage.googleapis.com", "example.com"),
      `https://example.com/?u=${url("places/u/a.webp")}`,
      "https://firebasestorage.googleapis.com/v0/b/app.firebasestorage.app/o/places%2",
      "not a url",
      "",
      undefined,
    ])("rejects %s", (photoUrl) => {
      expect(photoStoragePath(photoUrl, bucket)).toBe("");
    });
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

  it("maps known report reasons without codes and keeps unknown reasons visible", () => {
    expect(mapReason("DUPLICATE")).toBe("Duplikat innego miejsca");
    expect(mapReviewReason("OFFENSIVE")).toBe("Obraźliwa treść");
    expect(mapUserReason("SPAM")).toBe("Spam / reklama");
    expect(mapPhotoReason("COPYRIGHT")).toBe("Narusza prawa autorskie");
    expect(mapReason("CUSTOM")).toBe("CUSTOM");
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
