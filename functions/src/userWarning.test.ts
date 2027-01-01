import {describe, expect, it} from "vitest";
import {WARNING_REASON_MAX_LENGTH, warningEmail, warningPush, warningReason} from "./userWarning";

describe("user warning", () => {
  it("requires a reason of a sensible length", () => {
    expect(warningReason("  Spam ")).toBe("Spam");
    expect(warningReason("   ")).toBe("");
    expect(warningReason(undefined)).toBe("");
    expect(warningReason(["Spam"])).toBe("");
    expect(warningReason("x".repeat(WARNING_REASON_MAX_LENGTH + 1))).toBe("");
  });

  it("says that the next violation blocks the account", () => {
    expect(warningPush("Spam").body).toBe("Kolejne naruszenie regulaminu spowoduje blokadę konta. Powód: Spam");
    expect(warningEmail("Ola", "Spam").html).toContain("Kolejne naruszenie regulaminu spowoduje blokadę konta.");
  });

  it("escapes the name and the reason", () => {
    const {html} = warningEmail("<b>Ola</b>", "<script>x</script>");
    expect(html).not.toContain("<b>Ola");
    expect(html).not.toContain("<script>");
  });
});
