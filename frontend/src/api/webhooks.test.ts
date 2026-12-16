import { describe, expect, it } from "vitest";

import { githubWebhookUrl } from "./webhooks";

describe("githubWebhookUrl", () => {
  it("points at the shared GitHub webhook path, not a per-app suffix", () => {
    expect(githubWebhookUrl()).toMatch(/\/api\/v1\/webhooks\/github$/);
  });
});
