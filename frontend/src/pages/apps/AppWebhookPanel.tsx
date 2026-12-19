import { useState } from "react";

import { createWebhookSecret, githubWebhookUrl } from "../../api/webhooks";
import { copyToClipboard } from "../../components/common";
import type { DeployableApp } from "../../types/app";

type Props = {
  token: string;
  app: DeployableApp;
  onSecretMinted?: () => void;
};

export function AppWebhookPanel({ token, app, onSecretMinted }: Props) {
  const [secret, setSecret] = useState<string | null>(null);
  const [header, setHeader] = useState("X-Hub-Signature-256");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isMinting, setIsMinting] = useState(false);
  const [urlCopied, setUrlCopied] = useState(false);
  const [secretCopied, setSecretCopied] = useState(false);
  const webhookUrl = githubWebhookUrl();
  const hasSecret = app.webhook_secret_set || secret !== null;

  async function handleMint() {
    const confirmed = window.confirm(
      hasSecret
        ? "Rotate this app's GitHub webhook secret? The previous secret stops working immediately."
        : "Generate a GitHub webhook secret for this app? You will see it once.",
    );
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    setIsMinting(true);
    try {
      const minted = await createWebhookSecret(token, app.id);
      setSecret(minted.webhook_secret);
      setHeader(minted.header);
      onSecretMinted?.();
      setNotice("Secret shown once. Paste it into GitHub now; DeployDock will not display it again.");
    } catch (mintError) {
      setError(mintError instanceof Error ? mintError.message : "Could not mint webhook secret");
    } finally {
      setIsMinting(false);
    }
  }

  async function copyUrl() {
    const copied = await copyToClipboard(webhookUrl);
    setUrlCopied(copied);
    window.setTimeout(() => setUrlCopied(false), 1500);
  }

  async function copySecret() {
    if (!secret) return;
    const copied = await copyToClipboard(secret);
    setSecretCopied(copied);
    window.setTimeout(() => setSecretCopied(false), 1500);
  }

  return (
    <section className="nested-section" aria-labelledby="webhook-title">
      <div className="section-heading">
        <div>
          <h2 id="webhook-title">GitHub webhook</h2>
          <p className="muted">
            Point the repository at this URL. GitHub signs the body with the per-app secret; DeployDock
            matches the repo and branch, then deploys (or queues behind an in-flight release).
          </p>
        </div>
      </div>

      {notice ? <p className="success-message" role="status">{notice}</p> : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <dl className="detail-list">
        <div>
          <dt>Payload URL</dt>
          <dd>
            <code className="inline-code">{webhookUrl}</code>
            <button className="secondary-button" type="button" onClick={() => void copyUrl()}>
              {urlCopied ? "Copied" : "Copy URL"}
            </button>
          </dd>
        </div>
        <div><dt>Content type</dt><dd>application/json</dd></div>
        <div><dt>Events</dt><dd>Just the push event</dd></div>
        <div><dt>Signature header</dt><dd>{header}</dd></div>
        <div><dt>Repository</dt><dd>{app.repository_url}</dd></div>
        <div><dt>Branch</dt><dd>{app.branch}</dd></div>
        <div><dt>Secret status</dt><dd>{hasSecret ? "Configured" : "Not configured"}</dd></div>
      </dl>

      <p className="field-helper">
        The path is shared across apps. HMAC plus an exact repo match selects this app.
      </p>

      <button className="primary-inline-button" disabled={isMinting} type="button" onClick={() => void handleMint()}>
        {isMinting ? "Generating" : hasSecret ? "Rotate webhook secret" : "Generate webhook secret"}
      </button>

      {secret ? (
        <div className="secret-once">
          <p className="field-warning">This is the only time the secret is shown.</p>
          <code className="inline-code">{secret}</code>
          <button className="secondary-button" type="button" onClick={() => void copySecret()}>
            {secretCopied ? "Copied" : "Copy secret"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
