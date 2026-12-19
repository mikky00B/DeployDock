import { useState, type FormEvent } from "react";

import { copyToClipboard } from "../../components/common";
import {
  applyBootstrapDefaults,
  createEmptyBootstrapForm,
  slugify,
  stackDescriptions,
  stackLabels,
  type BootstrapForm,
  type BootstrapPlanSection,
  type BootstrapStack,
} from "../../lib/bootstrap";
import type { AppPayload } from "../../types/app";
import type { Server } from "../../types/server";

export function ModeSelector({
  mode,
  onChange,
}: {
  mode: "existing" | "bootstrap";
  onChange: (mode: "existing" | "bootstrap") => void;
}) {
  return (
    <div className="mode-selector" role="group" aria-label="App creation mode">
      <button
        className={mode === "existing" ? "active" : ""}
        type="button"
        aria-pressed={mode === "existing"}
        onClick={() => onChange("existing")}
      >
        <strong>Connect existing app</strong>
        <span>The app already exists on the server.</span>
      </button>
      <button
        className={mode === "bootstrap" ? "active" : ""}
        type="button"
        aria-pressed={mode === "bootstrap"}
        onClick={() => onChange("bootstrap")}
      >
        <strong>Bootstrap new app</strong>
        <span>Generate a setup plan for a Git repo.</span>
      </button>
    </div>
  );
}

export function BootstrapFormPanel({
  form,
  isSubmitting,
  servers,
  onChange,
  onSubmit,
}: {
  form: BootstrapForm;
  isSubmitting: boolean;
  servers: Server[];
  onChange: (form: BootstrapForm) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  function update(updates: Partial<BootstrapForm>) {
    onChange({ ...form, ...updates } as BootstrapForm);
  }

  function changeStack(stack: BootstrapStack) {
    const nextForm = resetDerivedStackDefaults(createEmptyBootstrapForm(stack, form.server_id));
    onChange(applyBootstrapDefaults({
      ...nextForm,
      app_name: form.app_name,
      repository_url: form.repository_url,
      branch: form.branch,
      domain_or_ip: form.domain_or_ip,
      app_path: form.app_path,
    } as BootstrapForm));
  }

  function updateAppName(appName: string) {
    const oldSlug = slugify(form.app_name) || "example-app";
    const nextSlug = slugify(appName) || "example-app";
    const updates: Partial<BootstrapForm> = {
      app_name: appName,
      app_path: form.app_path === `/opt/${oldSlug}` ? `/opt/${nextSlug}` : form.app_path,
    };

    if (form.stack === "django") {
      Object.assign(updates, {
        systemd_service_name: form.systemd_service_name === oldSlug ? nextSlug : form.systemd_service_name,
        celery_service_name: form.celery_service_name === `${oldSlug}-celery` ? `${nextSlug}-celery` : form.celery_service_name,
        static_files_directory:
          form.static_files_directory === `/opt/${oldSlug}/staticfiles`
            ? `/opt/${nextSlug}/staticfiles`
            : form.static_files_directory,
      });
    }
    if (form.stack === "fastapi" || form.stack === "go") {
      Object.assign(updates, {
        systemd_service_name: form.systemd_service_name === oldSlug ? nextSlug : form.systemd_service_name,
      });
    }
    if (form.stack === "go") {
      Object.assign(updates, {
        binary_name: form.binary_name === oldSlug ? nextSlug : form.binary_name,
        build_command: form.build_command === `go build -o bin/${oldSlug} ./cmd/server` ? `go build -o bin/${nextSlug} ./cmd/server` : form.build_command,
        run_command: form.run_command === `${form.app_path}/bin/${oldSlug}` ? `${updates.app_path ?? form.app_path}/bin/${nextSlug}` : form.run_command,
      });
    }
    if (form.stack === "static") {
      Object.assign(updates, {
        nginx_site_name: form.nginx_site_name === oldSlug ? nextSlug : form.nginx_site_name,
      });
    }

    update(updates);
  }

  return (
    <>
      <p className="form-helper">
        Bootstrap mode helps you prepare a new VPS-hosted app for DeployDock. It generates setup commands and config files,
        but you stay in control of what runs on your server.
      </p>
      <p className="field-warning">
        Bootstrap Mode generates a setup plan only. Review commands before running them on your server.
      </p>
      <form className="resource-form" onSubmit={onSubmit}>
        <label>
          Choose stack
          <select value={form.stack} onChange={(event) => changeStack(event.target.value as BootstrapStack)}>
            <option value="django">{stackLabels.django}</option>
            <option value="fastapi">{stackLabels.fastapi}</option>
            <option value="go">{stackLabels.go}</option>
            <option value="static">{stackLabels.static}</option>
          </select>
          <span className="field-helper">{stackDescriptions[form.stack]}</span>
        </label>
        <label>
          Server
          <select required value={form.server_id} onChange={(event) => update({ server_id: event.target.value })}>
            <option value="">Select server</option>
            {servers.map((server) => (
              <option key={server.id} value={server.id}>{server.name} ({server.username})</option>
            ))}
          </select>
          {servers.length === 0 ? (
            <span className="field-warning">Connect a server first. Apps must be assigned to a server.</span>
          ) : null}
        </label>
        <label>App name<input required value={form.app_name} onChange={(event) => updateAppName(event.target.value)} /></label>
        <label>Repository URL<input required placeholder="https://github.com/org/repo.git" value={form.repository_url} onChange={(event) => update({ repository_url: event.target.value })} /></label>
        <label>Branch<input required value={form.branch} onChange={(event) => update({ branch: event.target.value })} /></label>
        <label>Domain or server IP<input required placeholder="app.example.com" value={form.domain_or_ip} onChange={(event) => update({ domain_or_ip: event.target.value })} /></label>
        <label>
          App path
          <input required value={form.app_path} onChange={(event) => update({ app_path: event.target.value })} />
          <span className="field-helper">Default: /opt/&lt;slugified-app-name&gt;. Review ownership before running setup commands.</span>
        </label>
        <label>Healthcheck path<input required value={form.healthcheck_path} onChange={(event) => update({ healthcheck_path: event.target.value })} /></label>

        {form.stack === "django" ? <DjangoBootstrapFields form={form} update={update} /> : null}
        {form.stack === "fastapi" ? <FastApiBootstrapFields form={form} update={update} /> : null}
        {form.stack === "go" ? <GoBootstrapFields form={form} update={update} /> : null}
        {form.stack === "static" ? <StaticBootstrapFields form={form} update={update} /> : null}

        <button className="secondary-button" type="button" onClick={() => onChange(applyBootstrapDefaults(form))}>
          Apply recommended defaults
        </button>
        <button className="primary-button" disabled={isSubmitting || servers.length === 0} type="submit">
          {isSubmitting ? "Saving" : "Save app to DeployDock"}
        </button>
      </form>
    </>
  );
}

function resetDerivedStackDefaults(form: BootstrapForm): BootstrapForm {
  if (form.stack === "django") {
    return { ...form, systemd_service_name: "", celery_service_name: "", static_files_directory: "" };
  }
  if (form.stack === "fastapi") {
    return { ...form, systemd_service_name: "", environment_file_path: "" };
  }
  if (form.stack === "go") {
    return { ...form, binary_name: "", build_command: "", run_command: "", systemd_service_name: "", environment_file_path: "" };
  }
  return { ...form, nginx_site_name: "" };
}

function DjangoBootstrapFields({ form, update }: { form: Extract<BootstrapForm, { stack: "django" }>; update: (updates: Partial<BootstrapForm>) => void }) {
  return (
    <>
      <label>Python version label<input required value={form.python_version_label} onChange={(event) => update({ python_version_label: event.target.value })} /></label>
      <label>Virtualenv path/name<input required value={form.virtualenv_path} onChange={(event) => update({ virtualenv_path: event.target.value })} /></label>
      <label>Django settings module<input placeholder="config.settings.production" value={form.django_settings_module} onChange={(event) => update({ django_settings_module: event.target.value })} /></label>
      <label>
        WSGI application
        <input required value={form.wsgi_application} onChange={(event) => update({ wsgi_application: event.target.value })} />
        <span className="field-helper">Example: config.wsgi:application. Adjust this for your Django project layout.</span>
      </label>
      <label>systemd service name<input required value={form.systemd_service_name} onChange={(event) => update({ systemd_service_name: event.target.value })} /></label>
      <label>
        Gunicorn bind
        <input required value={form.gunicorn_bind} onChange={(event) => update({ gunicorn_bind: event.target.value })} />
        <span className="field-helper">Default placeholder: 127.0.0.1:8010. Change it if another app already uses that port.</span>
      </label>
      <label>Static files directory<input value={form.static_files_directory} onChange={(event) => update({ static_files_directory: event.target.value })} /></label>
      <label>Environment mode<input required value={form.environment_mode} onChange={(event) => update({ environment_mode: event.target.value })} /></label>
      <label>Requirements file<input required value={form.requirements_file} onChange={(event) => update({ requirements_file: event.target.value })} /></label>
      <label>Optional post-migrate command<input placeholder="seed_roles" value={form.post_migrate_command} onChange={(event) => update({ post_migrate_command: event.target.value })} /></label>
      <div className="toggle-group">
        <label><input type="checkbox" checked={form.use_postgresql} onChange={(event) => update({ use_postgresql: event.currentTarget.checked })} /> Use PostgreSQL</label>
        <label><input type="checkbox" checked={form.use_redis} onChange={(event) => update({ use_redis: event.currentTarget.checked })} /> Use Redis</label>
        <label><input type="checkbox" checked={form.use_celery} onChange={(event) => update({ use_celery: event.currentTarget.checked })} /> Use Celery worker</label>
        <label><input type="checkbox" checked={form.serve_static_files} onChange={(event) => update({ serve_static_files: event.currentTarget.checked })} /> Serve static files through Nginx</label>
      </div>
      {form.use_celery ? (
        <>
          <label>Celery app module<input required value={form.celery_app_module} onChange={(event) => update({ celery_app_module: event.target.value })} /></label>
          <label>Celery service name<input required value={form.celery_service_name} onChange={(event) => update({ celery_service_name: event.target.value })} /></label>
        </>
      ) : null}
    </>
  );
}

function FastApiBootstrapFields({ form, update }: { form: Extract<BootstrapForm, { stack: "fastapi" }>; update: (updates: Partial<BootstrapForm>) => void }) {
  return (
    <>
      <label>Python version label<input required value={form.python_version_label} onChange={(event) => update({ python_version_label: event.target.value })} /></label>
      <label>Virtualenv name/path<input required value={form.virtualenv_path} onChange={(event) => update({ virtualenv_path: event.target.value })} /></label>
      <label>Requirements file<input required value={form.requirements_file} onChange={(event) => update({ requirements_file: event.target.value })} /></label>
      <label>ASGI app import path<input required value={form.asgi_app} onChange={(event) => update({ asgi_app: event.target.value })} /></label>
      <label>systemd service name<input required value={form.systemd_service_name} onChange={(event) => update({ systemd_service_name: event.target.value })} /></label>
      <label>Bind host<input required value={form.bind_host} onChange={(event) => update({ bind_host: event.target.value })} /></label>
      <label>Bind port<input required value={form.bind_port} onChange={(event) => update({ bind_port: event.target.value })} /></label>
      <label>Environment file path<input required value={form.environment_file_path} onChange={(event) => update({ environment_file_path: event.target.value })} /></label>
      <label>
        Start command mode
        <select value={form.start_command_mode} onChange={(event) => update({ start_command_mode: event.target.value as "gunicorn" | "uvicorn" })}>
          <option value="gunicorn">Gunicorn + Uvicorn worker</option>
          <option value="uvicorn">Pure Uvicorn</option>
        </select>
      </label>
      <label>Migration command<input placeholder="alembic upgrade head" value={form.migration_command} onChange={(event) => update({ migration_command: event.target.value })} /></label>
      <div className="toggle-group">
        <label><input type="checkbox" checked={form.use_postgresql} onChange={(event) => update({ use_postgresql: event.currentTarget.checked })} /> Use PostgreSQL</label>
        <label><input type="checkbox" checked={form.use_redis} onChange={(event) => update({ use_redis: event.currentTarget.checked })} /> Use Redis</label>
      </div>
    </>
  );
}

function GoBootstrapFields({ form, update }: { form: Extract<BootstrapForm, { stack: "go" }>; update: (updates: Partial<BootstrapForm>) => void }) {
  return (
    <>
      <label>Go binary name<input required value={form.binary_name} onChange={(event) => update({ binary_name: event.target.value })} /></label>
      <label>Build command<textarea className="command-textarea" required rows={3} value={form.build_command} onChange={(event) => update({ build_command: event.target.value })} /></label>
      <label>Run command or binary path<input required value={form.run_command} onChange={(event) => update({ run_command: event.target.value })} /></label>
      <label>systemd service name<input required value={form.systemd_service_name} onChange={(event) => update({ systemd_service_name: event.target.value })} /></label>
      <label>Bind host<input required value={form.bind_host} onChange={(event) => update({ bind_host: event.target.value })} /></label>
      <label>Bind port<input required value={form.bind_port} onChange={(event) => update({ bind_port: event.target.value })} /></label>
      <label>Environment file path<input required value={form.environment_file_path} onChange={(event) => update({ environment_file_path: event.target.value })} /></label>
      <div className="toggle-group">
        <label><input type="checkbox" checked={form.use_nginx} onChange={(event) => update({ use_nginx: event.currentTarget.checked })} /> Use Nginx reverse proxy</label>
      </div>
    </>
  );
}

function StaticBootstrapFields({ form, update }: { form: Extract<BootstrapForm, { stack: "static" }>; update: (updates: Partial<BootstrapForm>) => void }) {
  return (
    <>
      <label>
        Package manager
        <select value={form.package_manager} onChange={(event) => update({ package_manager: event.target.value as "npm" | "yarn" | "pnpm" })}>
          <option value="npm">npm</option>
          <option value="yarn">yarn</option>
          <option value="pnpm">pnpm</option>
        </select>
      </label>
      <label>Install command<input required value={form.install_command} onChange={(event) => update({ install_command: event.target.value })} /></label>
      <label>Build command<input required value={form.build_command} onChange={(event) => update({ build_command: event.target.value })} /></label>
      <label>Build output directory<input required value={form.build_output_dir} onChange={(event) => update({ build_output_dir: event.target.value })} /></label>
      <label>Node version label<input required value={form.node_version_label} onChange={(event) => update({ node_version_label: event.target.value })} /></label>
      <label>Nginx site name<input required value={form.nginx_site_name} onChange={(event) => update({ nginx_site_name: event.target.value })} /></label>
      <div className="toggle-group">
        <label><input type="checkbox" checked={form.spa_fallback} onChange={(event) => update({ spa_fallback: event.currentTarget.checked })} /> SPA fallback</label>
      </div>
    </>
  );
}

export function BootstrapPlanPreview({
  sections,
  appPayload,
  stackLabel,
  stackDescription,
}: {
  sections: BootstrapPlanSection[];
  appPayload: AppPayload;
  stackLabel: string;
  stackDescription: string;
}) {
  return (
    <section className="nested-section bootstrap-plan" aria-labelledby="bootstrap-plan-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Bootstrap new app</p>
          <h2 id="bootstrap-plan-title">{stackLabel} setup plan</h2>
          <p className="muted">
            {stackDescription} Bootstrap Mode generates a setup plan only. Review commands before running them on your server.
          </p>
        </div>
      </div>
      <div className="bootstrap-summary">
        <div><span>Name</span><strong>{appPayload.name || "Not set"}</strong></div>
        <div><span>App path</span><strong>{appPayload.app_path}</strong></div>
        <div><span>Service</span><strong>{appPayload.service_name || "No app service configured"}</strong></div>
        <div><span>Healthcheck</span><strong>{appPayload.healthcheck_url}</strong></div>
      </div>
      <div className="plan-section-list">
        {sections.map((section) => (
          <PlanSection key={section.id} section={section} />
        ))}
      </div>
    </section>
  );
}

function PlanSection({ section }: { section: BootstrapPlanSection }) {
  const [copyLabel, setCopyLabel] = useState("Copy");

  async function handleCopy() {
    const copied = await copyToClipboard(section.content);
    setCopyLabel(copied ? "Copied" : "Copy failed");
    window.setTimeout(() => setCopyLabel("Copy"), 1500);
  }

  return (
    <article className="plan-section">
      <div className="plan-section-heading">
        <div>
          <h3>{section.title}</h3>
          {section.helper ? <p>{section.helper}</p> : null}
        </div>
        <button className="secondary-button" type="button" onClick={() => void handleCopy()}>
          {copyLabel}
        </button>
      </div>
      <pre className="command-snippet">
        <code>{section.content}</code>
      </pre>
    </article>
  );
}
