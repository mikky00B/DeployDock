import { useEffect, useState, type ReactNode } from "react";

import { getDashboard } from "../api/dashboard";
import { CodeValue, EmptyState, formatDateTime, humanizeToken, StatusBadge } from "../components/common";
import { useAuth } from "../hooks/useAuth";
import { navigateTo, type AppRoute } from "../routes";
import type { Dashboard } from "../types/dashboard";
import { deploymentStatusTone } from "./DeploymentsPage";

export function DashboardPage() {
  const { token, user } = useAuth();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setIsLoading(true);
    getDashboard(token)
      .then((loadedDashboard) => {
        if (cancelled) return;
        setDashboard(loadedDashboard);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Could not load dashboard");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  if (isLoading) {
    return <DashboardSkeleton userLabel={user?.full_name || user?.email || "Account"} />;
  }

  if (!dashboard) {
    return (
      <section className="dashboard-layout">
        <section className="dashboard-panel">
          <p className="form-error" role="alert">{error ?? "Dashboard unavailable"}</p>
          {error ? (
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                setError(null);
                setIsLoading(true);
                setReloadKey((key) => key + 1);
              }}
            >
              Retry
            </button>
          ) : null}
        </section>
      </section>
    );
  }

  const appNames = new Map(dashboard.recent_apps.map((app) => [app.id, app.name]));

  return (
    <section className="dashboard-layout">
      <section className="workspace-grid">
        <SummaryCard
          label="Latest deployment"
          value={dashboard.summary.latest_deployment_status ? humanizeToken(dashboard.summary.latest_deployment_status) : "None"}
          helper={dashboard.summary.latest_deployment_status ? "Most recent deployment result" : "No deployments yet"}
          tone={dashboard.summary.latest_deployment_status ? deploymentStatusTone(dashboard.summary.latest_deployment_status) : "neutral"}
        />
        <SummaryCard
          label="Connected servers"
          value={`${dashboard.summary.connected_servers}/${dashboard.summary.total_servers}`}
          helper="Servers passing SSH connection checks"
          tone={
            dashboard.summary.total_servers > 0 && dashboard.summary.connected_servers === dashboard.summary.total_servers
              ? "success"
              : dashboard.summary.connected_servers > 0
                ? "warning"
                : "neutral"
          }
        />
        <SummaryCard label="Apps deployed" value={`${dashboard.summary.deployed_apps}/${dashboard.summary.total_apps}`} helper="Apps with a successful deployment" />
        <SummaryCard label="Recent failures" value={String(dashboard.summary.recent_failures)} helper="In the last 7 days" tone={dashboard.summary.recent_failures > 0 ? "danger" : "success"} />
      </section>

      <section className="dashboard-panels">
        <DashboardPanel
          title="Recent deployments"
          action={<a className="link-button" href="/deployments" onClick={(event) => { event.preventDefault(); navigateTo("/deployments"); }}>View all deployments</a>}
          emptyText="No deployments yet. Trigger your first deployment from an app page."
          emptyAction={{ label: "Go to your apps", route: "/apps" }}
        >
          {dashboard.recent_deployments.map((deployment) => (
            <button className="activity-row" key={deployment.id} type="button" onClick={() => navigateTo(`/deployments/${deployment.id}`)}>
              <div>
                <strong>{appNames.get(deployment.app_id) ?? "Unknown app"}</strong>
                <span>{humanizeToken(deployment.kind)} · <CodeValue value={deployment.commit_sha} /> · {formatDateTime(deployment.created_at)}</span>
              </div>
              <StatusBadge label={deployment.status} tone={deploymentStatusTone(deployment.status)} />
              <span className="row-link">View details</span>
            </button>
          ))}
        </DashboardPanel>

        <DashboardPanel title="Recent audit events" emptyText="No audit events yet. Deploys, rollbacks, app updates, and service restarts will appear here.">
          {dashboard.recent_audit_logs.map((event) => (
            <article className="activity-row static" key={event.id}>
              <div>
                <strong>{humanizeToken(event.action)}</strong>
                <span>{humanizeToken(event.entity_type)} · {formatDateTime(event.created_at)}</span>
              </div>
            </article>
          ))}
        </DashboardPanel>

        <DashboardPanel
          title="Servers"
          emptyText="No servers yet. Connect your first VPS to start deploying."
          emptyAction={{ label: "Add your first server", route: "/servers" }}
        >
          {dashboard.recent_servers.map((server) => (
            <button className="activity-row" key={server.id} type="button" onClick={() => navigateTo(`/servers/${server.id}`)}>
              <div>
                <strong>{server.name}</strong>
                <span>{server.host}</span>
              </div>
              <StatusBadge label={server.status} tone={server.status === "connected" ? "success" : server.status === "unreachable" ? "danger" : "neutral"} />
            </button>
          ))}
        </DashboardPanel>

        <DashboardPanel
          title="Apps"
          emptyText="No apps yet. Register an existing app path on one of your servers."
          emptyAction={{ label: "Register your first app", route: "/apps" }}
        >
          {dashboard.recent_apps.map((app) => (
            <button className="activity-row" key={app.id} type="button" onClick={() => navigateTo(`/apps/${app.id}`)}>
              <div>
                <strong>{app.name}</strong>
                <span>{app.service_name ?? "No systemd service"} · <CodeValue value={app.last_successful_commit} /></span>
              </div>
            </button>
          ))}
        </DashboardPanel>
      </section>
    </section>
  );
}

function SummaryCard({
  label,
  value,
  helper,
  tone = "neutral",
}: {
  label: string;
  value: string;
  helper?: string;
  tone?: "neutral" | "success" | "danger" | "warning";
}) {
  return (
    <article className={`summary-panel ${tone}`}>
      <span className="summary-label">{label}</span>
      <strong>{value}</strong>
      {helper ? <p>{helper}</p> : null}
    </article>
  );
}

function DashboardPanel({
  title,
  emptyText,
  emptyAction,
  action,
  children,
}: {
  title: string;
  emptyText: string;
  emptyAction?: { label: string; route: AppRoute };
  action?: ReactNode;
  children: ReactNode;
}) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);

  return (
    <section className="dashboard-panel">
      <div className="panel-heading">
        <h2>{title}</h2>
        {action}
      </div>
      {hasChildren ? (
        <div className="activity-list">{children}</div>
      ) : (
        <div>
          <EmptyState title={title === "Recent deployments" ? "No deployments yet" : "Nothing to show yet"} body={emptyText} />
          {emptyAction ? (
            <button
              className="secondary-button"
              type="button"
              onClick={() => navigateTo(emptyAction.route)}
              style={{ marginTop: 12 }}
            >
              {emptyAction.label}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function DashboardSkeleton({ userLabel }: { userLabel: string }) {
  return (
    <section className="dashboard-layout">
      <section className="workspace-grid">
        <SummaryCard label="Signed in as" value={userLabel} />
        <SummaryCard label="Latest deployment" value="..." helper="Loading" />
        <SummaryCard label="Apps" value="..." helper="Loading" />
        <SummaryCard label="Recent failures" value="..." helper="Loading" />
      </section>
      <section className="dashboard-panels">
        <section className="dashboard-panel"><h2>Recent deployments</h2><p className="muted">Loading deployments...</p></section>
        <section className="dashboard-panel"><h2>Recent audit events</h2><p className="muted">Loading audit events...</p></section>
      </section>
    </section>
  );
}
