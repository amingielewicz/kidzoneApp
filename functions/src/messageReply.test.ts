import {describe, expect, it} from "vitest";
import {REPLY_MAX_LENGTH, replyEmail, replyText} from "./messageReply";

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

  it("escapes HTML and removes line breaks from the subject", () => {
    const {subject, html} = replyEmail("<b>Ola</b>", {subject: "A\r\nBcc: x@y.pl", message: "<img src=x>"}, "<script>");
    expect(subject).toBe("[kidZone] Re: A Bcc: x@y.pl");
    expect(html).not.toContain("<b>Ola");
    expect(html).not.toContain("<img src=x>");
    expect(html).not.toContain("<script>");
  });
});
