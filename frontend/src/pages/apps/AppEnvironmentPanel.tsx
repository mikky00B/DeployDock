import { useEffect, useState, type FormEvent } from "react";

import {
  addDomain,
  createEnvironment,
  deleteDomain,
  deleteEnvironment,
  listDomains,
  listEnvironments,
  listVariables,
  setVariable,
  unsetVariable,
  verifyDomain,
} from "../../api/environments";
import { EmptyState, StatusBadge, formatDateTime } from "../../components/common";
import { sslStatusLabel } from "../../lib/sslStatus";
import type { DeployableApp } from "../../types/app";
import type {
  AppDomain,
  AppEnvironment,
  DomainVerifyResult,
  EnvironmentVariable,
} from "../../types/environment";
import type { Server } from "../../types/server";

const VARIABLE_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

type Props = {
  token: string;
  app: DeployableApp;
  servers: Server[];
};

export function AppEnvironmentPanel({ token, app, servers }: Props) {
  const [environments, setEnvironments] = useState<AppEnvironment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [variables, setVariables] = useState<EnvironmentVariable[]>([]);
  const [domains, setDomains] = useState<AppDomain[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [name, setName] = useState("");
  const [autoDeploy, setAutoDeploy] = useState(true);
  const [healthPath, setHealthPath] = useState("");
  const [variableKey, setVariableKey] = useState("");
  const [variableValue, setVariableValue] = useState("");
  const [isSavingVariable, setIsSavingVariable] = useState(false);
  const [unsettingKey, setUnsettingKey] = useState<string | null>(null);
  const [hostname, setHostname] = useState("");
  const [isAddingDomain, setIsAddingDomain] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [deletingDomainId, setDeletingDomainId] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<DomainVerifyResult | null>(null);

  const serverName = servers.find((server) => server.id === app.server_id)?.name ?? app.server_id;
  const selected = environments.find((environment) => environment.id === selectedId) ?? null;

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    listEnvironments(token, app.id)
      .then((loaded) => {
        if (cancelled) return;
        setEnvironments(loaded);
        setSelectedId((current) => current ?? loaded[0]?.id ?? null);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Could not load environments");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [app.id, token]);

  useEffect(() => {
    if (!selectedId) {
      setVariables([]);
      setDomains([]);
      return;
    }
    let cancelled = false;
    Promise.all([listVariables(token, selectedId), listDomains(token, selectedId)])
      .then(([loadedVariables, loadedDomains]) => {
        if (cancelled) return;
        setVariables(loadedVariables);
        setDomains(loadedDomains);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Could not load environment details");
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, token]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setIsCreating(true);
    try {
      const created = await createEnvironment(token, app.id, {
        name: name.trim(),
        server_id: app.server_id,
        auto_deploy: autoDeploy,
        health_path: healthPath.trim() || null,
      });
      setEnvironments((current) => [...current, created]);
      setSelectedId(created.id);
      setName("");
      setHealthPath("");
      setNotice(`Environment "${created.name}" created`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create environment");
    } finally {
      setIsCreating(false);
    }
  }

  async function handleDelete() {
    if (!selected) return;
    const confirmed = window.confirm(
      `Delete environment "${selected.name}"? Its variables and domains go with it. This is not written to the audit log.`,
    );
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    setIsDeleting(true);
    try {
      await deleteEnvironment(token, selected.id);
      const remaining = environments.filter((environment) => environment.id !== selected.id);
      setEnvironments(remaining);
      setSelectedId(remaining[0]?.id ?? null);
      setNotice(`Environment "${selected.name}" deleted`);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete environment");
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleSetVariable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    if (!VARIABLE_KEY_PATTERN.test(variableKey)) {
      setError("Variable keys must start with a letter or underscore, then letters, digits, or underscores.");
      return;
    }
    setError(null);
    setNotice(null);
    setIsSavingVariable(true);
    try {
      const saved = await setVariable(token, selected.id, variableKey, variableValue);
      setVariables((current) => {
        const without = current.filter((item) => item.key !== saved.key);
        return [...without, saved].sort((a, b) => a.key.localeCompare(b.key));
      });
      setVariableKey("");
      setVariableValue("");
      setNotice(`${saved.key} is set. The value is stored encrypted and is never shown again.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not set variable");
    } finally {
      setIsSavingVariable(false);
    }
  }

  async function handleUnset(key: string) {
    if (!selected) return;
    setError(null);
    setNotice(null);
    setUnsettingKey(key);
    try {
      await unsetVariable(token, selected.id, key);
      setVariables((current) => current.filter((item) => item.key !== key));
      setNotice(`${key} removed`);
    } catch (unsetError) {
      setError(unsetError instanceof Error ? unsetError.message : "Could not unset variable");
    } finally {
      setUnsettingKey(null);
    }
  }

  async function handleAddDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setError(null);
    setNotice(null);
    setVerifyResult(null);
    setIsAddingDomain(true);
    try {
      const created = await addDomain(token, selected.id, hostname.trim());
      setDomains((current) => [...current, created]);
      setHostname("");
      setNotice(`${created.hostname} attached. Verify DNS next.`);
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : "Could not add domain");
    } finally {
      setIsAddingDomain(false);
    }
  }

  async function handleVerify(domain: AppDomain) {
    setError(null);
    setNotice(null);
    setVerifyingId(domain.id);
    try {
      const result = await verifyDomain(token, domain.id);
      setVerifyResult(result);
      const refreshed = await listDomains(token, domain.environment_id);
      setDomains(refreshed);
      setNotice(result.message);
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "Could not verify domain");
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleDeleteDomain(domain: AppDomain) {
    const confirmed = window.confirm(`Remove domain "${domain.hostname}" from this environment?`);
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    setDeletingDomainId(domain.id);
    try {
      await deleteDomain(token, domain.id);
      setDomains((current) => current.filter((item) => item.id !== domain.id));
      setVerifyResult(null);
      setNotice(`${domain.hostname} removed`);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not remove domain");
    } finally {
      setDeletingDomainId(null);
    }
  }

  return (
    <section className="nested-section" aria-labelledby="environments-title">
      <div className="section-heading">
        <div>
          <h2 id="environments-title">Environments</h2>
          <p className="muted">
            Names, variable keys, and domains live here. A deploy still merges variables and verified
            domains from every environment on this app until you can pick one at deploy time. There is
            one proxy file per app.
          </p>
        </div>
      </div>

      {notice ? <p className="success-message" role="status">{notice}</p> : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {isLoading ? <p className="muted">Loading environments...</p> : null}

      <form className="resource-form env-create-form" onSubmit={(event) => void handleCreate(event)}>
        <h3>Create environment</h3>
        <label>
          Name
          <input
            required
            pattern="[a-z][a-z0-9\-]{0,118}"
            placeholder="production"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <span className="field-helper">Lowercase slug, unique on this app.</span>
        </label>
        <label>
          Server
          <input readOnly value={serverName} />
          <span className="field-helper">
            Environments use this app&apos;s server. Multi-server targeting is not available yet.
          </span>
        </label>
        <label>
          Health path
          <input placeholder="/health" value={healthPath} onChange={(event) => setHealthPath(event.target.value)} />
          <span className="field-helper">
            Stored on the environment row. It does not currently override the app healthcheck URL.
          </span>
        </label>
        <label className="checkbox-row">
          <input type="checkbox" checked={autoDeploy} onChange={(event) => setAutoDeploy(event.currentTarget.checked)} />
          Auto-deploy flag
        </label>
        <p className="field-helper">
          Stored only. GitHub webhooks do not read this column today.
        </p>
        <button className="primary-button" disabled={isCreating} type="submit">
          {isCreating ? "Creating" : "Create environment"}
        </button>
      </form>

      {environments.length === 0 && !isLoading ? (
        <EmptyState title="No environments yet" body="Create one to store encrypted variable keys and attach domains." />
      ) : (
        <div className="env-picker" role="list">
          {environments.map((environment) => (
            <button
              key={environment.id}
              className={environment.id === selectedId ? "env-chip active" : "env-chip"}
              type="button"
              role="listitem"
              aria-pressed={environment.id === selectedId}
              onClick={() => {
                setSelectedId(environment.id);
                setVerifyResult(null);
                setNotice(null);
                setError(null);
              }}
            >
              {environment.name}
            </button>
          ))}
        </div>
      )}

      {selected ? (
        <>
          <dl className="detail-list">
            <div><dt>Name</dt><dd>{selected.name}</dd></div>
            <div><dt>Server</dt><dd>{serverName}</dd></div>
            <div><dt>Auto-deploy flag</dt><dd>{selected.auto_deploy ? "on" : "off"} (stored; does not gate webhooks)</dd></div>
            <div><dt>Health path</dt><dd>{selected.health_path ?? "Not set"} (stored; does not override app healthcheck)</dd></div>
            <div><dt>Updated</dt><dd>{formatDateTime(selected.updated_at)}</dd></div>
          </dl>
          <button className="danger-button" disabled={isDeleting} type="button" onClick={() => void handleDelete()}>
            {isDeleting ? "Deleting" : `Delete ${selected.name}`}
          </button>

          <h3>Variables</h3>
          <p className="muted">
            Keys only. Values are write-once from this form: they are encrypted at rest and never returned by the API.
          </p>
          {variables.length === 0 ? <p className="muted">No keys set on {selected.name}.</p> : null}
          <ul className="key-list">
            {variables.map((variable) => (
              <li key={variable.key}>
                <code className="inline-code">{variable.key}</code>
                <span className="muted">configured</span>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={unsettingKey === variable.key}
                  onClick={() => void handleUnset(variable.key)}
                >
                  {unsettingKey === variable.key ? "Removing" : "Unset"}
                </button>
              </li>
            ))}
          </ul>
          <form className="resource-form" onSubmit={(event) => void handleSetVariable(event)}>
            <label>
              Key
              <input
                required
                autoComplete="off"
                spellCheck={false}
                pattern="[A-Za-z_][A-Za-z0-9_]*"
                value={variableKey}
                onChange={(event) => setVariableKey(event.target.value)}
              />
            </label>
            <label>
              Value
              <input
                required
                autoComplete="off"
                spellCheck={false}
                value={variableValue}
                onChange={(event) => setVariableValue(event.target.value)}
              />
              <span className="field-helper">Cleared from this form after save. Never displayed again.</span>
            </label>
            <button className="primary-button" disabled={isSavingVariable} type="submit">
              {isSavingVariable ? "Saving" : "Set variable"}
            </button>
          </form>

          <h3>Domains</h3>
          <p className="muted">
            Attach a hostname, then verify DNS against this server. There is one proxy file per app, so verified
            hostnames from every environment currently share that file.
          </p>
          {domains.length === 0 ? <p className="muted">No domains on {selected.name}.</p> : null}
          <ul className="domain-list">
            {domains.map((domain) => (
              <li key={domain.id}>
                <div>
                  <strong>{domain.hostname}</strong>
                  <p className="metadata-note">
                    DNS {domain.status}
                    {domain.verified_at ? ` · verified ${formatDateTime(domain.verified_at)}` : ""}
                    {domain.last_verification_error ? ` · ${domain.last_verification_error}` : ""}
                  </p>
                  <p className="metadata-note">{sslStatusLabel(domain.ssl_status)}</p>
                </div>
                <StatusBadge
                  label={domain.status}
                  tone={domain.status === "verified" ? "success" : domain.status === "failed" ? "danger" : "warning"}
                />
                <button
                  className="secondary-button"
                  type="button"
                  disabled={verifyingId === domain.id || deletingDomainId === domain.id}
                  onClick={() => void handleVerify(domain)}
                >
                  {verifyingId === domain.id ? "Verifying" : "Verify DNS"}
                </button>
                <button
                  className="danger-button"
                  type="button"
                  disabled={deletingDomainId === domain.id || verifyingId === domain.id}
                  onClick={() => void handleDeleteDomain(domain)}
                >
                  {deletingDomainId === domain.id ? "Removing" : "Remove"}
                </button>
              </li>
            ))}
          </ul>
          {verifyResult ? (
            <dl className="detail-list">
              <div><dt>Expected IP</dt><dd>{verifyResult.expected_ip ?? "Unknown"}</dd></div>
              <div>
                <dt>Resolved IPs</dt>
                <dd>{verifyResult.resolved_ips.length > 0 ? verifyResult.resolved_ips.join(", ") : "None"}</dd>
              </div>
            </dl>
          ) : null}
          <form className="resource-form" onSubmit={(event) => void handleAddDomain(event)}>
            <label>
              Hostname
              <input
                required
                placeholder="app.example.com"
                value={hostname}
                onChange={(event) => setHostname(event.target.value)}
              />
            </label>
            <button className="primary-button" disabled={isAddingDomain} type="submit">
              {isAddingDomain ? "Adding" : "Attach domain"}
            </button>
          </form>
        </>
      ) : null}
    </section>
  );
}
