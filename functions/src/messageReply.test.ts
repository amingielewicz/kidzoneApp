import {describe, expect, it} from "vitest";
import {
  ATTACHMENTS_MAX_BYTES, ATTACHMENTS_MAX_COUNT, REPLY_MAX_LENGTH,
  replyAttachments, replyEmail, replyLanguage, replyText,
} from "./messageReply";

describe("message reply", () => {
  it("requires a text of a sensible length", () => {
    expect(replyText("  Dzięki ")).toBe("Dzięki");
    expect(replyText("  ")).toBe("");
    expect(replyText(undefined)).toBe("");
    expect(replyText({text: "x"})).toBe("");
    expect(replyText("x".repeat(REPLY_MAX_LENGTH))).toHaveLength(REPLY_MAX_LENGTH);
    expect(replyText("x".repeat(REPLY_MAX_LENGTH + 1))).toBe("");
  });

  it("keeps line breaks and quotes the original message", () => {
    const {subject, html} = replyEmail("Ola", {subject: "Mapa", message: "Nie działa"}, "Pierwsza\nDruga");
    expect(subject).toBe("[kidZone] Re: Mapa");
    expect(html).toContain("Pierwsza<br>Druga");
    expect(html).toContain("Nie działa");
  });

  it("writes the whole frame in the chosen language", () => {
    const original = {subject: "Map", message: "Does not work"};
    const {html} = replyEmail("Ola", original, "Fixed.", "en");
    for (const text of ["Hi Ola,", "The kidZone team", "Your message:", "sent automatically", "lang=\"en\""]) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(/Cześć|Zespół|Twoja wiadomość|automatycznie/);
    expect(replyEmail("", original, "Fixed.", "en").html).toContain("<p style=\"margin:0 0 16px;\">Hi,</p>");
    expect(replyEmail("Ola", original, "Gotowe.").html).toContain("Cześć, Ola.");
    expect([replyLanguage("en"), replyLanguage("de"), replyLanguage(undefined)]).toEqual(["en", "pl", "pl"]);
  });

  it("accepts safe attachments and cleans their names", () => {
    const data = Buffer.from("abc").toString("base64");
    expect(replyAttachments(undefined)).toEqual([]);
    expect(replyAttachments([{name: "C:\\x\\zrzut\r\n ekranu.PNG", data}])).toEqual([
      {filename: "zrzut ekranu.PNG", content: Buffer.from("abc")},
    ]);
  });

  it("rejects programs, empty, too many and too large attachments", () => {
    const data = Buffer.from("abc").toString("base64");
    const half = Buffer.alloc(ATTACHMENTS_MAX_BYTES / 2 + 1).toString("base64");
    expect(replyAttachments("x")).toBeNull();
    expect(replyAttachments([{name: "a.exe", data}])).toBeNull();
    expect(replyAttachments([{name: "png", data}])).toBeNull();
    expect(replyAttachments([{name: "a.png", data: ""}])).toBeNull();
    expect(replyAttachments([{name: "a.png"}])).toBeNull();
    expect(replyAttachments(Array(ATTACHMENTS_MAX_COUNT + 1).fill({name: "a.png", data}))).toBeNull();
    expect(replyAttachments([{name: "a.png", data: half}])).toHaveLength(1);
    expect(replyAttachments([{name: "a.png", data: half}, {name: "b.png", data: half}])).toBeNull();
  });

  it("escapes HTML and removes line breaks from the subject", () => {
    const {subject, html} = replyEmail("<b>Ola</b>", {subject: "A\r\nBcc: x@y.pl", message: "<img src=x>"}, "<script>");
    expect(subject).toBe("[kidZone] Re: A Bcc: x@y.pl");
    expect(html).not.toContain("<b>Ola");
    expect(html).not.toContain("<img src=x>");
    expect(html).not.toContain("<script>");
  });
});
