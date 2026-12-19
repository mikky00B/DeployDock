import { apiClient } from "./client";
import type { WebhookSecret } from "../types/webhook";

export function createWebhookSecret(token: string, appId: string) {
  return apiClient.request<WebhookSecret>(`/api/v1/apps/${appId}/webhook-secret`, {
    method: "POST",
    token,
  });
}

/** Payload URL GitHub should POST to. Same path for every app; HMAC selects the app. */
export function githubWebhookUrl() {
  const origin = apiClient.baseUrl || (typeof window !== "undefined" ? window.location.origin : "");
  return `${origin.replace(/\/+$/, "")}/api/v1/webhooks/github`;
}
