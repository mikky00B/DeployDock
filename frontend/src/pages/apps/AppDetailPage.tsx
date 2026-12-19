import { useEffect, useState, type FormEvent } from "react";

import {
  checkAppServiceStatus,
  getApp,
  getAppServiceLogs,
  restartAppService,
  updateApp,
} from "../../api/apps";
import { listAppDeployments, triggerDeployment } from "../../api/deployments";
import { listServers } from "../../api/servers";
import { CodeValue, EmptyState, formatDateTime, StatusBadge } from "../../components/common";
import { useAuth } from "../../hooks/useAuth";
import { useResourceLoad } from "../../hooks/useResourceLoad";
import { navigateTo } from "../../routes";
import type { AppPayload } from "../../types/app";
import { DeploymentTable } from "../DeploymentsPage";
import { AppEnvironmentPanel } from "./AppEnvironmentPanel";
import { AppForm } from "./AppForm";
import { AppWebhookPanel } from "./AppWebhookPanel";
import { appToForm, emptyAppForm, serviceStatusTone } from "./helpers";

type DetailTab = "operations" | "environments" | "webhook";

export function AppDetailPage({ appId }: { appId: string }) {
  const { token } = useAuth();
  const [form, setForm] = useState<AppPayload>(emptyAppForm);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [serviceStatus, setServiceStatus] = useState<string | null>(null);
  const [serviceLogs, setServiceLogs] = useState<string | null>(null);
  const [isDeploying, setIsDeploying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [tab, setTab] = useState<DetailTab>("operations");

  const { data, error, isLoading, reload, setData } = useResourceLoad(
    Boolean(token),
    async () => {
      const [loadedApp, loadedServers, loadedDeployments] = await Promise.all([
        getApp(token!, appId),
        listServers(token!),
        listAppDeployments(token!, appId),
      ]);
      return { app: loadedApp, servers: loadedServers, deployments: loadedDeployments };
    },
    [token, appId],
  );

  const deployableApp = data?.app ?? null;
  const servers = data?.servers ?? [];
  const deployments = data?.deployments ?? [];

  useEffect(() => {
    if (data?.app) setForm(appToForm(data.app));
  }, [data?.app]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !deployableApp) return;
    setNotice(null);
    setActionError(null);
    setIsSaving(true);
    try {
      const updated = await updateApp(token, deployableApp.id, form);
      setData((current) => (current ? { ...current, app: updated } : current));
      setForm(appToForm(updated));
      setNotice("App updated");
    } catch (submitError) {
      setActionError(submitError instanceof Error ? submitError.message : "Could not update app");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeploy() {
    if (!token || !deployableApp) return;
    setNotice(null);
    setActionError(null);
    setIsDeploying(true);
    try {
      const deployment = await triggerDeployment(token, deployableApp.id);
      setData((current) =>
        current ? { ...current, deployments: [deployment, ...current.deployments] } : current,
      );
      navigateTo(`/deployments/${deployment.id}`);
    } catch (deployError) {
      setActionError(deployError instanceof Error ? deployError.message : "Could not start deployment");
    } finally {
      setIsDeploying(false);
    }
  }

  async function handleCheckStatus() {
    if (!token || !deployableApp) return;
    setNotice(null);
    setActionError(null);
    setIsCheckingStatus(true);
    try {
      const result = await checkAppServiceStatus(token, deployableApp.id);
      setServiceStatus(result.status);
      setNotice(`Service status: ${result.status}`);
    } catch (statusError) {
      setActionError(statusError instanceof Error ? statusError.message : "Could not check service status");
    } finally {
      setIsCheckingStatus(false);
    }
  }

  async function handleRestart() {
    if (!token || !deployableApp) return;
    const confirmed = window.confirm("Restart this app service on the remote server?");
    if (!confirmed) return;
    setNotice(null);
    setActionError(null);
    setIsRestarting(true);
    try {
      const result = await restartAppService(token, deployableApp.id);
      setNotice(result.message);
      setServiceStatus(result.success ? "restarted" : "restart failed");
    } catch (restartError) {
      setActionError(restartError instanceof Error ? restartError.message : "Could not restart service");
    } finally {
      setIsRestarting(false);
    }
  }

  async function handleLoadLogs() {
    if (!token || !deployableApp) return;
    setNotice(null);
    setActionError(null);
    setIsLoadingLogs(true);
    try {
      const result = await getAppServiceLogs(token, deployableApp.id);
      setServiceLogs(result.logs);
      setNotice("Recent service logs loaded");
    } catch (logsError) {
      setActionError(logsError instanceof Error ? logsError.message : "Could not load service logs");
    } finally {
      setIsLoadingLogs(false);
    }
  }

  if (isLoading) {
    return <p className="muted">Loading app...</p>;
  }

  if (!deployableApp) {
    return (
      <section className="detail-layout">
        <section className="detail-panel">
          <a className="link-button" href="/apps" onClick={(event) => { event.preventDefault(); navigateTo("/apps"); }}>
            Back to apps
          </a>
          <p className="form-error" role="alert">{error ?? "App not found"}</p>
          {error ? (
            <button className="secondary-button" type="button" onClick={reload}>
              Retry
            </button>
          ) : null}
        </section>
      </section>
    );
  }

  const serverName = servers.find((server) => server.id === deployableApp.server_id)?.name ?? "Unknown server";
  const hasAppService = Boolean(deployableApp.service_name);
  const canRestart = Boolean(deployableApp.restart_command || deployableApp.service_name);
  const appNames = new Map([[deployableApp.id, deployableApp.name]]);
  const shownError = actionError ?? (tab === "operations" ? error : null);

  return (
    <section className="detail-layout">
      <section className="detail-panel">
        <a className="link-button" href="/apps" onClick={(event) => { event.preventDefault(); navigateTo("/apps"); }}>
          Back to apps
        </a>
        <div className="detail-header">
          <div>
            <p className="eyebrow">App operations</p>
            <h2>{deployableApp.name}</h2>
            <p>{serverName} · {deployableApp.branch} · {deployableApp.app_path}</p>
          </div>
          <StatusBadge label={deployableApp.service_name ?? "no service"} />
        </div>
        <div className="detail-tabs" role="tablist" aria-label="App sections">
          <TabButton id="operations" label="Operations" selected={tab === "operations"} onSelect={setTab} />
          <TabButton id="environments" label="Environments" selected={tab === "environments"} onSelect={setTab} />
          <TabButton id="webhook" label="GitHub webhook" selected={tab === "webhook"} onSelect={setTab} />
        </div>
        {notice ? <p className="success-message" role="status">{notice}</p> : null}
        {shownError ? <p className="form-error" role="alert">{shownError}</p> : null}

        {tab === "operations" ? (
          <>
            <section className="operation-banner">
              <div>
                <h3>Deploy this app</h3>
                <p>Dispatches to the server&apos;s agent (Docker build + health-gated switch) or runs your deploy command over SSH, streaming logs live.</p>
              </div>
              <button className="primary-inline-button" disabled={isDeploying} type="button" onClick={() => void handleDeploy()}>
                {isDeploying ? "Starting deployment" : "Deploy app"}
              </button>
            </section>
            <section className="nested-section" aria-labelledby="app-overview-title">
              <h2 id="app-overview-title">Overview</h2>
              <dl className="detail-list">
                <div><dt>Repository</dt><dd>{deployableApp.repository_url}</dd></div>
                <div><dt>Current commit</dt><dd><CodeValue value={deployableApp.current_commit} /></dd></div>
                <div><dt>Last successful commit</dt><dd><CodeValue value={deployableApp.last_successful_commit} /></dd></div>
                <div>
                  <dt>Healthcheck URL</dt>
                  <dd>
                    {deployableApp.healthcheck_url ? (
                      /^https?:\/\//.test(deployableApp.healthcheck_url) ? (
                        <a href={deployableApp.healthcheck_url} target="_blank" rel="noreferrer">{deployableApp.healthcheck_url}</a>
                      ) : (
                        <code className="inline-code">{deployableApp.healthcheck_url}</code>
                      )
                    ) : (
                      "Not configured"
                    )}
                  </dd>
                </div>
                <div><dt>Updated</dt><dd>{formatDateTime(deployableApp.updated_at)}</dd></div>
              </dl>
            </section>
            <section className="nested-section" aria-labelledby="service-controls-title">
              <div className="section-heading">
                <div>
                  <h2 id="service-controls-title">Service controls</h2>
                  <p className="muted">SSH operations against the remote server&apos;s systemd service.</p>
                </div>
                {serviceStatus ? <StatusBadge label={serviceStatus} tone={serviceStatusTone(serviceStatus)} /> : null}
              </div>
              <div className="detail-actions">
                <button className="secondary-button" disabled={isCheckingStatus || !hasAppService} type="button" onClick={() => void handleCheckStatus()}>
                  {isCheckingStatus ? "Checking" : "Check status"}
                </button>
                <button className="danger-button" disabled={isRestarting || !canRestart} type="button" onClick={() => void handleRestart()}>
                  {isRestarting ? "Restarting" : "Restart service"}
                </button>
                <button className="secondary-button" disabled={isLoadingLogs || !hasAppService} type="button" onClick={() => void handleLoadLogs()}>
                  {isLoadingLogs ? "Loading logs" : "View recent logs"}
                </button>
              </div>
              {!hasAppService ? <p className="muted">No app service configured. Static apps can still use a restart command such as an Nginx reload.</p> : null}
              {serviceLogs !== null ? (
                <pre className="service-log-viewer">
                  <code>{serviceLogs || "No recent service logs returned."}</code>
                </pre>
              ) : null}
            </section>
            <section className="nested-section" aria-labelledby="app-deployments-title">
              <h2 id="app-deployments-title">Deployment history</h2>
              {deployments.length === 0 ? <EmptyState title="No deployments yet" body="Trigger your first deployment from this app page." /> : null}
              <DeploymentTable deployments={deployments} appNames={appNames} />
            </section>
          </>
        ) : null}

        {tab === "environments" && token ? (
          <AppEnvironmentPanel token={token} app={deployableApp} servers={servers} />
        ) : null}

        {tab === "webhook" && token ? (
          <AppWebhookPanel
            token={token}
            app={deployableApp}
            onSecretMinted={() => {
              setData((current) =>
                current ? { ...current, app: { ...current.app, webhook_secret_set: true } } : current,
              );
            }}
          />
        ) : null}
      </section>
      {tab === "operations" ? (
        <aside className="form-panel">
          <h2>Edit app</h2>
          <p className="form-helper">
            Store secrets in the Environments tab (encrypted, write-only) or on the server — never in deploy commands.
          </p>
          <AppForm
            form={form}
            isSubmitting={isSaving}
            servers={servers}
            submitLabel="Save app"
            onChange={setForm}
            onSubmit={handleSubmit}
          />
        </aside>
      ) : null}
    </section>
  );
}

function TabButton({
  id,
  label,
  selected,
  onSelect,
}: {
  id: DetailTab;
  label: string;
  selected: boolean;
  onSelect: (tab: DetailTab) => void;
}) {
  return (
    <button
      className={selected ? "detail-tab active" : "detail-tab"}
      type="button"
      role="tab"
      aria-selected={selected}
      id={`app-tab-${id}`}
      onClick={() => onSelect(id)}
    >
      {label}
    </button>
  );
}
