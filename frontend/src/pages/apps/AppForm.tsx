import type { FormEvent } from "react";

import type { AppPayload } from "../../types/app";
import type { Server } from "../../types/server";

export function AppForm({
  form,
  isSubmitting,
  servers,
  submitLabel,
  lockServer,
  onChange,
  onSubmit,
}: {
  form: AppPayload;
  isSubmitting: boolean;
  servers: Server[];
  submitLabel: string;
  lockServer?: boolean;
  onChange: (form: AppPayload) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form className="resource-form" onSubmit={onSubmit}>
      <label>
        Server
        <select
          disabled={lockServer}
          required
          value={form.server_id}
          onChange={(event) => onChange({ ...form, server_id: event.target.value })}
        >
          <option value="">Select server</option>
          {servers.map((server) => (
            <option key={server.id} value={server.id}>{server.name}</option>
          ))}
        </select>
        {servers.length === 0 ? (
          <span className="field-warning">Connect a server first. Apps must be assigned to a server.</span>
        ) : null}
      </label>
      <label>Name<input required value={form.name} onChange={(event) => onChange({ ...form, name: event.target.value })} /></label>
      <label>
        Repository URL
        <input required placeholder="https://github.com/org/repo.git" value={form.repository_url} onChange={(event) => onChange({ ...form, repository_url: event.target.value })} />
        <span className="field-helper">Use an https://, ssh://, or git:// remote URL without embedded credentials.</span>
      </label>
      <label>Branch<input required placeholder="main" value={form.branch} onChange={(event) => onChange({ ...form, branch: event.target.value })} /></label>
      <label>
        App path
        <input required placeholder="/opt/my-app" value={form.app_path} onChange={(event) => onChange({ ...form, app_path: event.target.value })} />
        <span className="field-helper">Example: /opt/watchdog. Deploy commands run here on SSH; the agent checks out the repo here.</span>
      </label>
      <label>
        systemd service name
        <input placeholder="my-app.service" value={form.service_name ?? ""} onChange={(event) => onChange({ ...form, service_name: event.target.value })} />
        <span className="field-helper">Optional (SSH workflow). Used for service status, restart, and journal logs.</span>
      </label>
      <label>
        Healthcheck URL
        <input placeholder="/health or https://app.example.com/health" value={form.healthcheck_url ?? ""} onChange={(event) => onChange({ ...form, healthcheck_url: event.target.value })} />
        <span className="field-helper">
          On agent deployments, enter a path such as /health (probed against the new container before switching traffic).
          On SSH deployments, a full URL is stored for reference.
        </span>
      </label>
      <label>
        Deploy command
        <textarea className="command-textarea" required rows={10} placeholder={`git pull origin main\nsource .venv/bin/activate\npython manage.py migrate\nsudo systemctl restart my-app`} value={form.deploy_command} onChange={(event) => onChange({ ...form, deploy_command: event.target.value })} />
        <span className="field-helper">Runs from the app path. Whitespace and line breaks are preserved.</span>
      </label>
      <label>
        Restart command
        <textarea className="command-textarea" rows={4} placeholder="sudo systemctl restart my-app" value={form.restart_command ?? ""} onChange={(event) => onChange({ ...form, restart_command: event.target.value })} />
        <span className="field-helper">Optional (SSH workflow). Used by Restart service and SSH rollback; defaults to sudo systemctl restart &lt;service&gt;.</span>
      </label>
      <label>
        Container port
        <input
          type="number"
          min={1}
          max={65535}
          placeholder="8080"
          value={form.port ?? ""}
          onChange={(event) => onChange({ ...form, port: event.target.value === "" ? null : Number(event.target.value) })}
        />
        <span className="field-helper">
          The TCP port your app listens on inside its container. Required for agent-driven deployments; ignored by the SSH
          workflow.
        </span>
      </label>
      <label>
        CPU limit
        <input placeholder="1.5" value={form.cpu_limit ?? ""} onChange={(event) => onChange({ ...form, cpu_limit: event.target.value })} />
        <span className="field-helper">Optional, agent deployments only. Docker --cpus value, e.g. 1.5.</span>
      </label>
      <label>
        Memory limit
        <input placeholder="512m" value={form.memory_limit ?? ""} onChange={(event) => onChange({ ...form, memory_limit: event.target.value })} />
        <span className="field-helper">Optional, agent deployments only. Docker --memory value, e.g. 512m or 1g.</span>
      </label>
      <button className="primary-button" disabled={isSubmitting || servers.length === 0} type="submit">
        {isSubmitting ? "Saving" : submitLabel}
      </button>
    </form>
  );
}
