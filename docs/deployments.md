# Deployments

## Deploy commands

Deploy commands are configured per app in the dashboard. DeployDock wraps what
you save:

```bash
bash -lc 'set -e
cd <app_path>
<your deploy command>'
```

`set -e` means a failing step aborts the deploy instead of continuing into a
restart of a half-updated checkout. `<app_path>` is shell-quoted. Your command
text is passed through as written.

Example:

```bash
git pull origin main
source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
sudo systemctl restart watchdog
```

A deploy records:

- the commit SHA before it started (`previous_commit_sha`)
- the commit SHA after a successful run (`commit_sha`)
- the exit code, duration, and who triggered it
- every stdout and stderr line, in order

## One deployment at a time, per app

Two concurrent deploys of the same app would fight over the same checkout, so
DeployDock allows at most one *dispatchable* deployment per app — any active
status except `queued` (pending, running, cloning, building, testing,
deploying, health_check). A second attempt returns:

```json
HTTP 409
{"detail": "Deployment <id> is already running for this app. Wait for it to finish before starting another."}
```

This is enforced twice on purpose: a service-layer check produces the friendly
message above, and a partial unique index in the database settles races between
two API workers that check at the same instant. Rollbacks are subject to the
same guard.

Automatic deploys (GitHub webhooks) are the exception: a push that arrives
while a deployment is active is **queued** (spec §42) and starts automatically
when the active one turns terminal — success, failure, cancellation, or
rollback. Different apps deploy in parallel freely, including apps on the same
server.

A deployment created while another is already **queued** supersedes the older
queued one (v3 §4.3): the old row goes terminal as `superseded` — stale code
must not run — and the newer deployment takes the queue slot. The dashboard
shows it as a neutral "superseded" badge.

## Cancel

A non-terminal deployment can be canceled from the deployment page or via
`POST /api/v1/deployments/{id}/cancel`. Canceling is immediate on the record,
idempotent while already canceled, and refused (`409`) for other terminal
states. Audited as `deployment.canceled`. The SSH bridge honors a cancel at
its next checkpoint (it cannot interrupt a command that is already executing)
and promotes any queued follower. On the agent path, the agent polls
`/commands/{id}/status`, stops before the proxy switch (the point of no
return), never overwrites a canceled status, and promotion of any queued
follower waits until the agent confirms stop via `/commands/{id}/result`.

## Execution paths

The same deployment record is served by two engines:

- **SSH bridge** (no agent installed): the backend runs your deploy command in
  the app path over SSH, as described above. Environment variables are
  delivered via a temporary `0600` file over SFTP and cleaned up via `trap`
  on shell exit so exit codes are preserved.
- **Agent** (registered via the server page): the backend enqueues a command;
  the Go agent clones the repository, builds a Docker image (auto-generating a
  Dockerfile for Go, Node, FastAPI, Django, or static sites if none exists),
  starts the new container on an internal port with env vars injected via a
  short-lived `0600` `--env-file`, probes the health check, updates its managed
  Caddy (automatic TLS when installed) or nginx config, switches traffic, and
  only then stops the old container. The deployment's status follows the
  agent's stage events, so the dashboard shows cloning → building → deploying
  → health_check as they happen.

Agent-driven deploys require the app's container **port** to be set, and
optionally CPU/memory limits.

## Interrupted deployments

SSH-bridge deployments run inside the API process (FastAPI background tasks).
If that process restarts mid-deploy, the row would otherwise stay `running`
forever — and, because of the guard above, block every future deploy of that
app.

At startup and periodically (every `AGENT_RECLAIM_SWEEP_SECONDS`), DeployDock
sweeps *dispatchable* deployments (excluding `queued`) with no progress
(`last_progress_at`) for longer than `ORPHAN_DEPLOYMENT_TIMEOUT_SECONDS`
(default 1 hour), marks them `failed`, records why, notifies SSE/email, and
promotes queued followers. A companion sweep (`promote_stuck_queued`) also
promotes and dispatches queued rows stranded behind no active deployment. The
API logs a warning naming how many it reclaimed.

The agent path has its own failure mode: an agent that claims a command and
dies. Commands carry a lease (`AGENT_COMMAND_LEASE_SECONDS`, default 30
minutes); a periodic sweep fails expired claims and their deployments, then
promotes whatever was queued — no API restart required.

Note what this does **not** do: neither sweep can stop work already executing
on the target server. If a deploy was interrupted halfway, check the server's
actual state before re-deploying.

## Log streaming

Logs stream to the dashboard over Server-Sent Events at
`GET /api/v1/deployments/{id}/stream`. Three event types:

```text
event: log
data: {"stream":"stdout","line":"pulling","sequence":3}

event: heartbeat
data: {"status":"running"}

event: status
data: {"status":"success"}
```

The stream ends after a terminal `status` event (`success`, `failed`,
`canceled`, `rolled_back`, or `superseded`). A `heartbeat` every 15 idle
seconds keeps reverse proxies from closing the connection. Frames carry `id:`
(sequence) and a `retry:` hint so reconnecting clients can resume with
`Last-Event-ID`.

The runner signals the stream directly when it writes a line, so output appears
without waiting for a poll. A 15-second timeout acts as a backstop, so a missed
signal delays output rather than losing it. Responses set
`X-Accel-Buffering: no`; if you front the API with nginx, make sure buffering
stays off for this path or logs will arrive in bursts.

Log lines carry a monotonic `sequence`. The dashboard deduplicates by sequence,
so a reconnect that replays lines does not double them up.

## Rollback

A rollback targets the most recent *successful* commit for the app, excluding
the deployment you rolled back from.

On the SSH bridge it runs:

```bash
bash -lc 'set -e
cd <app_path>
git fetch
git cat-file -e <target_commit>^{commit}
git checkout <target_commit>
<restart command>'
```

On the agent path, rollback starts the retained previous Docker image
(`image_ref`) directly when available (skipping clone and build), or rebuilds
at the previous commit otherwise — then probes the health check, switches
traffic, and stops the old container so the current release keeps serving until
the rollback is verified.

The restart command is the app's `restart_command`, or
`sudo systemctl restart <service_name>` if only a service name is set. On the
SSH bridge, an app with neither cannot be rolled back, and the API says so
(`400`).

Rollback is recorded as its own deployment with `kind: "rollback"` (ending in
`success` or `failed`), so history shows what happened rather than silently
mutating the original record. It can itself be canceled while in flight.

Limits worth knowing:

- Rollback reverts code, not database migrations. A deploy that ran a
  destructive migration is not undone by a rollback.
- On the SSH bridge it leaves the checkout in a detached HEAD state. The next
  normal deploy's `git pull` should be a `git checkout <branch> && git pull` if
  your deploy command assumes it is on a branch.

## Service control

Per app, when a `service_name` is set:

- **Status** — `systemctl is-active <service>`
- **Restart** — the app's restart command, or `sudo systemctl restart <service>`
- **Logs** — `journalctl -u <service> -n 100 --no-pager`

These need matching sudoers entries on the target server. See
[Server onboarding](server-onboarding.md).

## Bootstrap planner

For a new app, the Apps page can generate a setup plan for Django, FastAPI, Go,
or a static React/Vite site. The plan includes server commands, environment
examples, a systemd unit, an nginx snippet, sudoers guidance, and a DeployDock
app payload.

Plans are copied into your own workflow. DeployDock does not execute them — it
still runs only the deploy and service commands you save for the app.

## Audit log

These actions are recorded with the acting user, entity, and metadata:

```text
server.created            server.connection_tested   server.host_key_pinned
app.created               app.updated
deployment.started        deployment.succeeded       deployment.failed
deployment.canceled       rollback.started
service.restarted
agent.registered          agent.token_rotated        agent.revoked
environment.created       environment.variable_set   environment.variable_unset
domain.added              domain.verified            domain.verification_failed
domain.deleted
```
