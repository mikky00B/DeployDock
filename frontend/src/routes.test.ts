import { describe, expect, it } from "vitest";

import { getCurrentRoute, isKnownPathname } from "./routes";

describe("isKnownPathname", () => {
  it("accepts app, server, and deployment detail paths", () => {
    expect(isKnownPathname("/apps/abc")).toBe(true);
    expect(isKnownPathname("/servers/abc")).toBe(true);
    expect(isKnownPathname("/deployments/abc")).toBe(true);
  });

  it("rejects unknown paths instead of treating them as dashboard", () => {
    expect(isKnownPathname("/nope")).toBe(false);
    expect(isKnownPathname("/apps/abc/extra")).toBe(false);
  });
});

describe("getCurrentRoute", () => {
  it("maps an unknown path to the 404 route without rewriting it", () => {
    window.history.replaceState({}, "", "/nope");
    expect(getCurrentRoute()).toEqual({ route: "/404" });
    expect(window.location.pathname).toBe("/nope");
  });
});
