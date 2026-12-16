import { useEffect, useMemo, useState, type FormEvent } from "react";

import { createApp, deleteApp } from "../../api/apps";
import { listApps } from "../../api/apps";
import { listServers } from "../../api/servers";
import { CodeValue, EmptyState, StatusBadge } from "../../components/common";
import { useAuth } from "../../hooks/useAuth";
import { useResourceLoad } from "../../hooks/useResourceLoad";
import {
  createEmptyBootstrapForm,
  generateBootstrapPlan,
  type BootstrapForm,
} from "../../lib/bootstrap";
import { navigateTo } from "../../routes";
import type { AppPayload, DeployableApp } from "../../types/app";
import type { Server } from "../../types/server";
import { AppForm } from "./AppForm";

const EMPTY_SERVERS: Server[] = [];
import { BootstrapFormPanel, BootstrapPlanPreview, ModeSelector } from "./BootstrapWizard";
import { emptyAppForm } from "./helpers";

export function AppsPage() {
  const { token } = useAuth();
  const [form, setForm] = useState<AppPayload>(emptyAppForm);
  const [addMode, setAddMode] = useState<"existing" | "bootstrap">("existing");
  const [bootstrapForm, setBootstrapForm] = useState<BootstrapForm>(() => createEmptyBootstrapForm());
  const [notice, setNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data, error, isLoading, reload, setData, setError } = useResourceLoad(
    Boolean(token),
    async () => {
      const [loadedApps, loadedServers] = await Promise.all([listApps(token!), listServers(token!)]);
      return { apps: loadedApps, servers: loadedServers };
    },
    [token],
  );

  const apps = data?.apps ?? [];
  const servers = data?.servers ?? EMPTY_SERVERS;

  useEffect(() => {
    if (!data) return;
    setForm((current) => ({ ...current, server_id: current.server_id || data.servers[0]?.id || "" }));
    setBootstrapForm((current) =>
      current.server_id ? current : createEmptyBootstrapForm(current.stack, data.servers[0]?.id ?? ""),
    );
  }, [data]);

  const serverNames = useMemo(() => new Map(servers.map((server) => [server.id, server.name])), [servers]);
  const bootstrapPlan = useMemo(() => generateBootstrapPlan(bootstrapForm, servers), [bootstrapForm, servers]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      const created = await createApp(token, form);
      setData({ apps: [created, ...apps], servers });
      setForm({ ...emptyAppForm, server_id: form.server_id });
      setNotice("App saved");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not create app");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleBootstrapSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      const created = await createApp(token, bootstrapPlan.appPayload);
      setData({ apps: [created, ...apps], servers });
      setBootstrapForm(createEmptyBootstrapForm(bootstrapForm.stack, bootstrapForm.server_id));
      setNotice("Bootstrapped app saved to DeployDock");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not save bootstrapped app");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete(app: DeployableApp) {
    if (!token) return;
    const confirmed = window.confirm(
      `Delete app "${app.name}"? Its deployment history goes with it; the server is never modified.`,
    );
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    setDeletingId(app.id);
    try {
      await deleteApp(token, app.id);
      setData({ apps: apps.filter((item) => item.id !== app.id), servers });
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete app");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="resource-layout">
      <section className="resource-main" aria-labelledby="apps-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Projects</p>
            <h2 id="apps-title">Apps</h2>
          </div>
        </div>
        {notice ? <p className="success-message" role="status">{notice}</p> : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {isLoading ? <p className="muted">Loading apps...</p> : null}
        {error && !isLoading && apps.length === 0 ? (
          <button className="secondary-button" type="button" onClick={reload}>
            Retry
          </button>
        ) : null}
        {!isLoading && apps.length === 0 && !error ? (
          <EmptyState title="No apps yet" body="Connect an existing app or generate a setup plan for a new VPS app." />
        ) : null}
        <div className="resource-list">
          {apps.map((deployableApp) => (
            <article className="resource-row" key={deployableApp.id}>
              <div>
                <a
                  className="link-button title-link"
                  href={`/apps/${deployableApp.id}`}
                  onClick={(event) => {
                    event.preventDefault();
                    navigateTo(`/apps/${deployableApp.id}`);
                  }}
                >
                  {deployableApp.name}
                </a>
                <p>{serverNames.get(deployableApp.server_id) ?? "Unknown server"} · {deployableApp.branch} · {deployableApp.app_path}</p>
                <p className="metadata-note">Last successful commit: <CodeValue value={deployableApp.last_successful_commit} /></p>
              </div>
              <StatusBadge label={deployableApp.service_name ?? "no service"} />
              <div className="row-actions">
                <button
                  className="danger-button"
                  type="button"
                  disabled={deletingId === deployableApp.id}
                  onClick={() => void handleDelete(deployableApp)}
                >
                  {deletingId === deployableApp.id ? "Deleting" : "Delete"}
                </button>
              </div>
            </article>
          ))}
        </div>
        {addMode === "bootstrap" ? (
          <BootstrapPlanPreview
            sections={bootstrapPlan.sections}
            appPayload={bootstrapPlan.appPayload}
            stackLabel={bootstrapPlan.stackLabel}
            stackDescription={bootstrapPlan.stackDescription}
          />
        ) : null}
      </section>
      <aside className="form-panel" aria-labelledby="add-app-title">
        <h2 id="add-app-title">Add app</h2>
        <ModeSelector mode={addMode} onChange={setAddMode} />
        {addMode === "existing" ? (
          <>
            <p className="form-helper">
              Register an app that already lives on your server. DeployDock runs your existing deploy command in the app path.
            </p>
            <AppForm
              form={form}
              isSubmitting={isSubmitting}
              servers={servers}
              submitLabel="Add app"
              onChange={setForm}
              onSubmit={handleSubmit}
            />
          </>
        ) : (
          <BootstrapFormPanel
            form={bootstrapForm}
            isSubmitting={isSubmitting}
            servers={servers}
            onChange={setBootstrapForm}
            onSubmit={handleBootstrapSave}
          />
        )}
      </aside>
    </section>
  );
}
