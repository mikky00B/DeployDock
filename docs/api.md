# API reference

Base path: `/api/v1`. Interactive docs are served by FastAPI at `/docs`
(OpenAPI JSON at `/openapi.json`) and are always authoritative for exact schemas.

## Authentication

Send the access token as a bearer header:

```http
Authorization: Bearer <access_token>
```

Every resource is scoped to its owner. Requesting someone else's resource
returns `404`, not `403` — the API does not confirm that an id exists for
another user.

### `POST /auth/register`

```json
{ "email": "owner@example.com", "password": "...", "full_name": "Deploy Owner" }
```

`201` with `{ "user": {...}, "token": { "access_token": "...", "token_type": "bearer" }, "email_verification_required": false }`.
`409` if the email is taken. Emails are normalised to lowercase. When
`REQUIRE_EMAIL_VERIFICATION=true` and SMTP is configured, `access_token` is
empty and `email_verification_required` is `true` until the 6-digit code is
confirmed.

### `POST /auth/verify-email`

```json
{ "email": "owner@example.com", "code": "123456" }
```

`200` with the same shape as register (now including a bearer token). `400` on
an invalid, expired, or already-verified address/code (non-enumerating).

### `POST /auth/resend-verification`

```json
{ "email": "owner@example.com" }
```

Always `200` (non-enumerating); emails a fresh code if the account exists, is
unverified, and SMTP is enabled.

### `POST /auth/login`

```json
{ "email": "owner@example.com", "password": "..." }
```

`200` with the same shape as register. `401` on bad credentials. `403` when
`REQUIRE_EMAIL_VERIFICATION=true` and the account is unverified (with a fresh
code sent). `429` when rate limited, with a `Retry-After` header.

### `POST /auth/logout`

`200`. Client-side only — tokens are stateless and cannot be revoked
server-side.

### `GET /auth/me`

`200` with the current user.

## Servers

### `POST /servers`

```json
{ "name": "Main VPS", "host": "203.0.113.10", "port": 22, "username": "deploy" }
```

Omit `private_key` to have DeployDock generate an ed25519 keypair; the response
carries `public_ssh_key` for you to install on the server. Supplying
`private_key` is the manual option.

Responses never include the private key or its ciphertext.

### `GET /servers`, `GET /servers/{id}`

List or fetch. Response fields include `status`
(`unknown` / `connected` / `unreachable`), `private_key_fingerprint`,
`known_host_key_fingerprint`, `known_host_key_pinned_at`,
`last_connection_check_at`, and `last_connection_error`.

### `PATCH /servers/{id}`

Partial update. Changing `host` or `port` clears the pinned host key and resets
status to `unknown`. Sending a new `private_key` re-encrypts it and resets
status.

### `DELETE /servers/{id}`

`204`. Cascades to that server's apps and their deployments.

### `POST /servers/{id}/test-connection`

Runs `echo deploydock-ok` over SSH using the pinned host key. If no host key is
pinned yet, it scans and returns the presented `host_key_fingerprint` with
`success: false` so you can verify it out of band and pin it explicitly via
`POST /servers/{id}/host-key`.

```json
{
  "success": true,
  "status": "connected",
  "message": "SSH connection succeeded",
  "host_key_fingerprint": "SHA256:..."
}
```

Returns `200` even on failure, with `success: false` and the reason in
`message` — the request succeeded, the connection did not.

### `POST /servers/{id}/host-key/scan`

Reads the server's currently presented SSH host key without pinning it.

```json
{
  "fingerprint": "SHA256:...",
  "algorithm": "ssh-ed25519",
  "previous_fingerprint": null,
  "message": "Host key scanned — nothing is trusted yet. Verify this fingerprint on the server."
}
```

`502` if the server cannot be reached.

### `POST /servers/{id}/host-key`

Explicitly pins (first time) or re-pins the host key to whatever the server
presents now. Use only after verifying the fingerprint against the server.

```json
{
  "fingerprint": "SHA256:new",
  "algorithm": "ssh-ed25519",
  "previous_fingerprint": "SHA256:old",
  "message": "Host key pinned. Verify this fingerprint against the server itself."
}
```

`502` if the server cannot be reached. Audited as `server.host_key_pinned`.

## Apps

### `POST /apps`

```json
{
  "name": "Watchdog",
  "server_id": "...",
  "repository_url": "https://github.com/example/watchdog.git",
  "branch": "main",
  "app_path": "/opt/watchdog",
  "service_name": "watchdog",
  "deploy_command": "git pull origin main\nsudo systemctl restart watchdog",
  "restart_command": "sudo systemctl restart watchdog",
  "healthcheck_url": "https://watchdog.example.com/health"
}
```

`deploy_command` is executed as shell on the target server. See
[Security model](security.md#deploy-commands-are-arbitrary-shell).

`healthcheck_url` is recorded and surfaced in the dashboard. Agent-driven
deployments probe it (or the configured health path) after starting the new
container and only mark the deployment successful when it passes; the SSH
bridge records it for reference.

Optional agent-deployment fields: `port` (the TCP port the app listens on
inside its container — required for agent-driven deploys), `cpu_limit`
(Docker `--cpus`, e.g. `1.5`), and `memory_limit` (Docker `--memory`, e.g.
`512m`).

### `GET /apps`, `GET /apps/{id}`, `PATCH /apps/{id}`, `DELETE /apps/{id}`

Standard CRUD. Responses include `webhook_secret_set` (boolean; the secret
itself is never returned). Delete cascades to the app's deployments.

### `GET /apps/{id}/status`

`systemctl is-active` for the app's service. Returns `"unknown"` when no
`service_name` is set.

### `POST /apps/{id}/restart`

Runs the restart command. `400` when the app has neither `restart_command` nor
`service_name`. Audited as `service.restarted`.

### `GET /apps/{id}/logs`

Last 100 `journalctl` lines for the service. `400` without a `service_name`,
`502` if the command fails.

## Deployments

### `POST /apps/{id}/deploy`

`202` with the created deployment in `pending`. Execution is asynchronous.

`409` when a dispatchable deployment for that app is already in flight — any
active status except `queued` (pending, running, cloning, building, testing,
deploying, health_check). GitHub webhook pushes queue instead of conflicting;
see [Deployments](deployments.md).

If the app's server has a registered agent, the deployment is handed to it as a
command; otherwise it falls back to the SSH bridge runner.

### `GET /apps/{id}/deployments`

Newest first.

### `GET /deployments/{id}`

Deployment detail including logs. Fields: `status`, `kind`, `commit_sha`,
`previous_commit_sha`, `commit_message`, `image_ref`, `exit_code`,
`error_message`, `started_at`, `finished_at`, `duration_seconds`,
`triggered_by`, and the health-check result columns (`healthcheck_url`,
`healthcheck_status_code`, `healthcheck_ok`, `healthcheck_error`) reported by
the agent engine.

Statuses (13-state pipeline): `pending`, `queued`, `cloning`, `building`,
`testing`, `deploying`, `health_check`, `running`, `success`, `failed`,
`canceled`, `rolled_back`, `superseded`. The active group is everything before
`success`; agent-driven deployments advance through the pipeline stages as the
agent reports them.

### `POST /deployments/{id}/cancel`

Cancels a non-terminal deployment. `200` with the canceled deployment;
idempotent if it is already `canceled`; `409` when the deployment is in another
terminal state. Audited as `deployment.canceled`. For SSH-bridge deploys, any
queued follower is promoted immediately; for agent-driven deploys, promotion
waits until the agent confirms it has stopped via `/commands/{id}/result`.

### `GET /deployments/{id}/logs`

Log lines ordered by `sequence`, each with `stream`
(`stdout` / `stderr` / `system`).

### `GET /deployments/{id}/stream`

Server-Sent Events. Content type `text/event-stream`.

```text
event: log
data: {"stream":"stdout","line":"pulling","sequence":3}

event: heartbeat
data: {"status":"running"}

event: status
data: {"status":"success"}
```

Terminates after a terminal `status` event. Heartbeats every 15 idle seconds.
Frames include `id:` (the log sequence) and a `retry:` reconnect hint so clients
can resume with the `Last-Event-ID` header without replaying earlier lines.
Because SSE cannot send custom headers from `EventSource`, the dashboard reads
this endpoint with `fetch` and a bearer header.

### `POST /deployments/{id}/rollback`

`202` with a new deployment of `kind: "rollback"`, targeting the app's most
recent successful commit before this one (and carrying its retained `image_ref`
when built by an agent).

- `400` when no previous successful commit exists.
- `400` on the SSH bridge when the app has no restart command or service name.
- `409` when another deployment for that app is in flight.

## Agents

Agents are the Go daemons that execute deployments on a server. Full details,
including the token model, are in [Agent protocol](agent-protocol.md).

### `POST /agents/registration-tokens`

Mints a single-use registration token (shown once, stored hashed). Body:
`{"server_id": "<uuid or null>", "ttl_seconds": 900}`. `201` with
`{"token": "dck_rt_...", "expires_at": "..."}`.

### `POST /agents/register`

Called once by the agent with the registration token as the bearer credential.
Body: `{"name", "agent_version", "os", "arch"}`. `201` with
`{"agent_id", "agent_token": "dck_at_...", "heartbeat_interval_seconds"}`.
`401` when the token is unknown, expired, or already used.

### `GET /agents`

Lists the caller's agents with derived `status` (`online` when a heartbeat
arrived within `AGENT_OFFLINE_AFTER_SECONDS`, else `offline`), reported
metrics, and version information.

### `POST /agents/{id}/heartbeat`

Agent-authenticated liveness report with optional CPU/memory/disk metrics.
Returns the heartbeat interval the server wants.

### `POST /agents/{id}/rotate-token`

User-authenticated. Revokes the current agent token and returns a new one
(shown once). Audited as `agent.token_rotated`.

### `POST /agents/{id}/revoke`

User-authenticated. Immediately retires the agent so its token stops
authenticating (`409`) and dispatch skips it. Audited as `agent.revoked`.

### `GET /agents/{id}/commands`

Agent-authenticated. Atomically claims the agent's oldest queued command and
returns it with a self-contained payload (including decrypted env vars at claim
time only) and a one-time claim token. Empty list when idle.

### `GET /agents/{id}/commands/{command_id}/status`

Agent-authenticated cancellation check polled while a command runs. Returns
`{"cancel_requested": bool}`.

### `POST /agents/{id}/commands/{command_id}/result`

Agent-authenticated close-out of a claimed command; the claim token must
match. `409` on a wrong or stale token. If terminal events were dropped in
transit, `/result` also reconciles non-terminal deployments to `success` or
`failed` (redacting error text) and promotes any queued follower.

### `POST /agents/{id}/events`

Agent-authenticated batch of deployment events (`deployment_started`,
`stage_started`, `stage_completed`, `log`, `health_check_passed`,
`health_check_failed`, `dockerfile_generated`, `deployment_completed`,
`deployment_failed`). Returns `{"accepted": N, "rejected": M}`; rejected events
are logged server-side. Event text and errors are redacted against the app's
environment secrets, incoming events renew the claimed command's lease, and
terminal deployment statuses are never overwritten.

## Environments

Each app can have named environments (production, staging, …), each with its
own server, auto-deploy flag, variables, and domains.

### `POST /apps/{id}/environments`

`{"name": "production", "server_id": "...", "auto_deploy": true,
"health_path": "/health"}` → `201`. The server must be the app's own server
for now. `409` on a duplicate name.

### `GET /apps/{id}/environments`, `GET /environments/{id}`,
`DELETE /environments/{id}`

Standard CRUD.

### `PUT /environments/{id}/variables/{key}`

`{"key": "DATABASE_URL", "value": "..."}`. The value is encrypted at rest with
the control-plane key. `204`/`200` responses never contain the value.

### `GET /environments/{id}/variables`

Masked reads: a list of `{ "key": "...", "set": true }` — presence only, never
values.

### `DELETE /environments/{id}/variables/{key}`

Removes the variable. `404` when unset.

### `POST /environments/{id}/domains`

`{"hostname": "app.example.com"}` → `201` with the domain in `pending`.

### `GET /environments/{id}/domains`

Lists domains attached to the environment with DNS `status`, `ssl_status`,
`verified_at`, and `last_verification_error`.

### `POST /domains/{id}/verify`

Verifies by DNS: the hostname must resolve to the server's IP. Returns
`{"verified": bool, "message", "expected_ip", "resolved_ips"}` and updates the
domain's `status`. Audited.

### `DELETE /domains/{id}`

`204`. Removes the domain from its environment. Audited as `domain.deleted`.

Note: deployments currently merge environment variables and verified domains
across all environments on an app until scoped `deploy --env NAME` targeting
ships.

## Webhooks

### `POST /apps/{id}/webhook-secret`

Mints or rotates the app's GitHub webhook signing secret. Shown once; stored
encrypted. `201` with `{"webhook_secret": "whsec_...", "header": "X-Hub-Signature-256"}`.

### `POST /webhooks/github`

Public GitHub webhook receiver (1 MiB body cap). Matches exact repository
owner/name and branch, verifies the `X-Hub-Signature-256` HMAC against the
candidate app's secret, and rejects unsigned/unverified deliveries without
writing to the database. Verified deliveries are atomically reserved by
`X-GitHub-Delivery` (replay protection) before creating a deployment carrying
the push's commit SHA and message. Pushes arriving while another deployment is
active are queued (spec §42) rather than rejected. Always answers `202` with a
`webhook_result` of `deployed`, `queued`, `ignored`, or `rejected`.

## Dashboard

### `GET /dashboard`

Aggregated counts and recent activity for the current user.

## Metrics

- `GET /metrics` — Prometheus text format: deployment totals per status,
  deployment duration sum/count, server and app gauges, and agent
  online/total counts. Open in development; returns `404` in production unless
  `METRICS_TOKEN` is set, and requires `Authorization: Bearer <METRICS_TOKEN>`
  (`401` otherwise).

## Health

Unauthenticated, outside `/api/v1`:

- `GET /health` — `{"status":"ok","service":"deploydock-api"}`
- `GET /health/ready` — `{"status":"ok","database":"reachable"}`, or `503` with
  a remediation hint

## Error shape

FastAPI's standard envelope:

```json
{ "detail": "Deployment not found" }
```

Validation errors return `422` with `detail` as an array of
`{ "loc": [...], "msg": "...", "type": "..." }`.

| Status | Meaning here |
| --- | --- |
| `400` | The request is valid but the operation is not possible (no rollback target, no restart command) |
| `401` | Missing, malformed, or expired token (user JWT, agent token, or registration token) |
| `404` | Not found, or owned by another user |
| `409` | A deployment is already in flight, a host key is unpinned/mismatched, or a stale command claim was submitted |
| `422` | Request body failed validation |
| `429` | Login or registration rate limit tripped; see `Retry-After` |
| `502` | An SSH command or host key scan failed |
| `503` | The database is unreachable |
