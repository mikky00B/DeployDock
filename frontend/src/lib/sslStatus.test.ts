import { describe, expect, it } from "vitest";

import { sslStatusLabel } from "./sslStatus";

describe("sslStatusLabel", () => {
  it("labels active as Caddy accepting the site block, not a certificate", () => {
    expect(sslStatusLabel("active")).toBe("Caddy accepted the site block");
  });

  it("labels none as no Caddy apply recorded", () => {
    expect(sslStatusLabel("none")).toBe("No Caddy apply recorded");
  });
});
