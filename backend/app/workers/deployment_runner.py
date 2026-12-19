import asyncio
import itertools
import logging
import shlex
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.core.config import Settings
from app.core.redaction import redact_text
from app.core.secrets import decrypt_secret
from app.models import App, Deployment, DeploymentLog, Server
from app.models.deployment import TERMINAL_DEPLOYMENT_STATUSES, DeploymentStatus
from app.models.deployment_log import DeploymentLogStream
from app.services.audit_service import create_audit_log
from app.services.deployment_events import deployment_event_bus
from app.services.email_service import notify_deployment_result
from app.services.environment_service import merged_app_variables
from app.services.ssh_service import SSHCommandResult, SSHService


class DeploymentRunner:
    def __init__(
        self,
        *,
        sessionmaker: async_sessionmaker[AsyncSession],
        settings: Settings,
        ssh_service: SSHService,
    ) -> None:
        self.sessionmaker = sessionmaker
        self.settings = settings
        self.ssh_service = ssh_service
        # Strong references to spawned follow-up tasks: a refless task can be
        # garbage-collected mid-flight, and its exception would be invisible.
        self._spawned_tasks: set[asyncio.Task[None]] = set()

    async def run(self, deployment_id: uuid.UUID) -> None:
        # Monotonic per-deployment log counter — local to run() so two runs on
        # the same instance can never share (or reset) each other's cursor.
        sequence = itertools.count(1)
        async with self.sessionmaker() as session:
            deployment = await self._get_deployment(session, deployment_id)
            app = deployment.app
            server = deployment.server
            started_at = datetime.now(UTC)

            # Cancel checkpoint: the row may have been canceled while the
            # background task sat in the queue.
            await self._refresh_status(session, deployment)
            if self._is_canceled(deployment):
                await self._add_log(
                    session,
                    deployment,
                    DeploymentLogStream.system,
                    "Deployment canceled before start", sequence)
                await session.commit()
                return

            deployment.status = DeploymentStatus.running
            deployment.started_at = started_at
            await self._add_log(
                session,
                deployment,
                DeploymentLogStream.system,
                "Deployment started",
                sequence,
            )
            await session.commit()
            deployment_event_bus.notify(deployment.id)

            private_key = decrypt_secret(server.encrypted_private_key, self.settings)
            deploy_env: dict[str, str] = {}

            try:
                previous_commit = await self._read_current_commit(server, app, private_key)
                deployment.previous_commit_sha = previous_commit
                if previous_commit:
                    await self._add_log(
                        session,
                        deployment,
                        DeploymentLogStream.system,
                        f"Previous commit: {previous_commit}", sequence)

                deploy_env = await merged_app_variables(session, app=app, settings=self.settings)
                result = await self.ssh_service.run_command(
                    host=server.host,
                    port=server.port,
                    username=server.username,
                    private_key=private_key,
                    command=build_deploy_command(app.app_path, app.deploy_command),
                    known_host_key=server.known_host_key,
                    timeout_seconds=self.settings.deploy_timeout_seconds,
                    env=deploy_env,
                )
                await self._save_command_output(
                    session,
                    deployment,
                    result,
                    sequence,
                    secret_values=deploy_env,
                )
                await session.commit()
                deployment_event_bus.notify(deployment.id)

                deployment.exit_code = result.exit_code
                # Cancel checkpoint: the SSH bridge cannot abort a command that
                # is already executing, so a cancel that lands mid-run is
                # honoured here, after the current command has returned.
                await self._refresh_status(session, deployment)
                if self._is_canceled(deployment):
                    deployment.exit_code = None
                    await self._add_log(
                        session,
                        deployment,
                        DeploymentLogStream.system,
                        "Deployment canceled; ignoring the result of the command that was already running",
                        sequence,
                    )
                    await create_audit_log(
                        session,
                        current_user=deployment.owner,
                        action="deployment.canceled",
                        entity_type="deployment",
                        entity_id=deployment.id,
                        metadata={"app_id": str(app.id), "note": "honored after command returned"},
                    )
                elif result.exit_code == 0:
                    deployment.status = DeploymentStatus.success
                    deployment.commit_sha = await self._read_current_commit(server, app, private_key)
                    app.current_commit = deployment.commit_sha
                    app.last_successful_commit = deployment.commit_sha
                    await self._add_log(
                        session, deployment, DeploymentLogStream.system, "Deployment succeeded", sequence)
                    await create_audit_log(
                        session,
                        current_user=deployment.owner,
                        action="deployment.succeeded",
                        entity_type="deployment",
                        entity_id=deployment.id,
                        metadata={"app_id": str(app.id), "commit_sha": deployment.commit_sha},
                    )
                else:
                    # A cancel already stamped the terminal status; never
                    # overwrite it with "failed" here.
                    deployment.status = DeploymentStatus.failed
                    raw_error = result.stderr.strip() or "Deployment command failed"
                    deployment.error_message = redact_text(raw_error, deploy_env.values())
                    await self._add_log(
                        session,
                        deployment,
                        DeploymentLogStream.system,
                        "Deployment failed",
                        sequence,
                    )
                    await create_audit_log(
                        session,
                        current_user=deployment.owner,
                        action="deployment.failed",
                        entity_type="deployment",
                        entity_id=deployment.id,
                        metadata={"app_id": str(app.id), "exit_code": result.exit_code},
                    )
            except Exception as exc:
                # Never overwrite a terminal status the API already stamped
                # (e.g. a cancel that landed while the command was running).
                await self._refresh_status(session, deployment)
                if deployment.status not in TERMINAL_DEPLOYMENT_STATUSES:
                    safe_error = redact_text(str(exc), deploy_env.values())
                    deployment.status = DeploymentStatus.failed
                    deployment.error_message = f"Deployment failed: {safe_error}"
                    await self._add_log(
                        session,
                        deployment,
                        DeploymentLogStream.system,
                        deployment.error_message, sequence)
                    await create_audit_log(
                        session,
                        current_user=deployment.owner,
                        action="deployment.failed",
                        entity_type="deployment",
                        entity_id=deployment.id,
                        metadata={"app_id": str(app.id), "error": safe_error},
                    )
            finally:
                finished_at = datetime.now(UTC)
                deployment.finished_at = finished_at
                deployment.duration_seconds = max(0, int((finished_at - started_at).total_seconds()))
                await session.commit()
                deployment_event_bus.notify(deployment.id)
                await notify_deployment_result(session, deployment_id=deployment.id)
                await self._promote_next_queued(session, deployment)

    async def run_rollback(self, deployment_id: uuid.UUID) -> None:
        sequence = itertools.count(1)
        async with self.sessionmaker() as session:
            deployment = await self._get_deployment(session, deployment_id)
            app = deployment.app
            server = deployment.server
            target_commit = deployment.commit_sha
            started_at = datetime.now(UTC)

            # Cancel checkpoint: the row may have been canceled while the
            # background task sat in the queue.
            await self._refresh_status(session, deployment)
            if self._is_canceled(deployment):
                await self._add_log(
                    session,
                    deployment,
                    DeploymentLogStream.system,
                    "Rollback canceled before start", sequence)
                await session.commit()
                return

            deployment.status = DeploymentStatus.running
            deployment.started_at = started_at
            await self._add_log(session, deployment, DeploymentLogStream.system, "Rollback started", sequence)
            await session.commit()
            deployment_event_bus.notify(deployment.id)

            if target_commit is None:
                deployment.status = DeploymentStatus.failed
                deployment.error_message = "Rollback target commit is missing"
                deployment.finished_at = datetime.now(UTC)
                deployment.duration_seconds = 0
                await self._add_log(
                    session,
                    deployment,
                    DeploymentLogStream.system,
                    deployment.error_message,
                    sequence,
                )
                await session.commit()
                return

            private_key = decrypt_secret(server.encrypted_private_key, self.settings)
            rollback_env: dict[str, str] = {}

            try:
                rollback_env = await merged_app_variables(session, app=app, settings=self.settings)
                result = await self.ssh_service.run_command(
                    host=server.host,
                    port=server.port,
                    username=server.username,
                    private_key=private_key,
                    command=build_rollback_command(app, target_commit),
                    known_host_key=server.known_host_key,
                    timeout_seconds=self.settings.rollback_timeout_seconds,
                )
                await self._save_command_output(
                    session,
                    deployment,
                    result,
                    sequence,
                    secret_values=rollback_env,
                )
                await session.commit()
                deployment_event_bus.notify(deployment.id)

                deployment.exit_code = result.exit_code
                await self._refresh_status(session, deployment)
                if self._is_canceled(deployment):
                    deployment.exit_code = None
                    await self._add_log(
                        session,
                        deployment,
                        DeploymentLogStream.system,
                        "Rollback canceled; ignoring the result of the command that was already running",
                        sequence,
                    )
                elif result.exit_code == 0:
                    deployment.status = DeploymentStatus.success
                    deployment.commit_sha = target_commit
                    app.current_commit = target_commit
                    await self._add_log(
                        session,
                        deployment,
                        DeploymentLogStream.system,
                        "Rollback succeeded",
                        sequence,
                    )
                else:
                    deployment.status = DeploymentStatus.failed
                    raw_error = result.stderr.strip() or "Rollback command failed"
                    deployment.error_message = redact_text(raw_error, rollback_env.values())
                    await self._add_log(
                        session,
                        deployment,
                        DeploymentLogStream.system,
                        "Rollback failed",
                        sequence,
                    )
            except Exception as exc:
                # Never overwrite a terminal status the API already stamped
                # (e.g. a cancel that landed while the command was running).
                await self._refresh_status(session, deployment)
                if deployment.status not in TERMINAL_DEPLOYMENT_STATUSES:
                    safe_error = redact_text(str(exc), rollback_env.values())
                    deployment.status = DeploymentStatus.failed
                    deployment.error_message = f"Rollback failed: {safe_error}"
                    await self._add_log(
                        session,
                        deployment,
                        DeploymentLogStream.system,
                        deployment.error_message, sequence)
            finally:
                finished_at = datetime.now(UTC)
                deployment.finished_at = finished_at
                deployment.duration_seconds = max(0, int((finished_at - started_at).total_seconds()))
                await session.commit()
                deployment_event_bus.notify(deployment.id)
                await notify_deployment_result(session, deployment_id=deployment.id)
                await self._promote_next_queued(session, deployment)

    async def _promote_next_queued(self, session: AsyncSession, deployment: Deployment) -> None:
        """Promote (spec §42) and dispatch whatever queued behind this deploy.

        Runs after the terminal commit: the promoted deployment either goes to
        the server's agent as a command, or — on agent-less servers — back
        through this SSH runner as a follow-up task.
        """
        from app.services.agent_dispatch import (
            dispatch_deployment,
            promote_next_queued_deployment,
        )

        try:
            promoted = await promote_next_queued_deployment(session, app_id=deployment.app_id)
        except Exception:  # noqa: BLE001 - promotion must never fail the deploy
            return
        if promoted is None:
            return
        try:
            dispatched = await dispatch_deployment(session, deployment=promoted)
        except Exception:  # noqa: BLE001
            dispatched = False
        if not dispatched:
            self._spawn_follow_up(promoted.id)

    def _spawn_follow_up(self, deployment_id: uuid.UUID) -> None:
        """Spawn a follow-up run with a strong reference and visible errors.

        A bare asyncio.create_task result can be garbage-collected mid-flight
        and its exception is never retrieved — both classic asyncio footguns.
        """
        task = asyncio.create_task(self.run(deployment_id))
        self._spawned_tasks.add(task)
        task.add_done_callback(self._on_follow_up_done)

    def _on_follow_up_done(self, task: asyncio.Task[None]) -> None:
        self._spawned_tasks.discard(task)
        if task.cancelled():
            return
        exception = task.exception()
        if exception is not None:
            logging.getLogger("deploydock.runner").error(
                "Follow-up deployment task failed",
                exc_info=exception,
            )

    async def _get_deployment(self, session: AsyncSession, deployment_id: uuid.UUID) -> Deployment:
        result = await session.execute(
            select(Deployment)
            .options(
                selectinload(Deployment.app),
                selectinload(Deployment.owner),
                selectinload(Deployment.server),
                selectinload(Deployment.logs),
            )
            .where(Deployment.id == deployment_id)
        )
        deployment = result.scalar_one()
        return deployment

    async def _refresh_status(self, session: AsyncSession, deployment: Deployment) -> None:
        """Re-read the committed status onto the tracked row.

        Cancellation happens in a different transaction (the API request), so
        the runner's in-memory copy goes stale; every checkpoint must look at
        the database, not at its own last write.
        """
        await session.refresh(deployment, attribute_names=["status"])

    def _is_canceled(self, deployment: Deployment) -> bool:
        """True when the deployment row was canceled after creation.

        Strict on purpose: the checkpoints only react to an actual cancel so
        their log lines tell the truth, while the exception paths use the
        broader terminal-status guard so they never overwrite a status the API
        has already stamped.
        """
        return deployment.status is DeploymentStatus.canceled

    async def _read_current_commit(self, server: Server, app: App, private_key: str) -> str | None:
        result = await self.ssh_service.run_command(
            host=server.host,
            port=server.port,
            username=server.username,
            private_key=private_key,
            command=build_git_commit_command(app.app_path),
            known_host_key=server.known_host_key,
            timeout_seconds=30,
        )
        if result.exit_code != 0:
            return None
        commit = result.stdout.strip().splitlines()[0] if result.stdout.strip() else None
        return commit[:64] if commit else None

    async def _save_command_output(
        self,
        session: AsyncSession,
        deployment: Deployment,
        result: SSHCommandResult,
        sequence: Iterator[int],
        secret_values: dict[str, str] | None = None,
    ) -> None:
        # Audit H1: deploy output is persisted, streamed, and emailed — redact
        # the deployment's own secret values plus credential patterns before
        # any of it is stored.
        values = (secret_values or {}).values()
        for line in result.stdout.splitlines():
            redacted = redact_text(line, values)
            await self._add_log(session, deployment, DeploymentLogStream.stdout, redacted, sequence)
        for line in result.stderr.splitlines():
            redacted = redact_text(line, values)
            await self._add_log(session, deployment, DeploymentLogStream.stderr, redacted, sequence)

    async def _add_log(
        self,
        session: AsyncSession,
        deployment: Deployment,
        stream: DeploymentLogStream,
        line: str,
        sequence: Iterator[int],
    ) -> None:
        # Every observable output moves the progress forward (audit H6), so the
        # orphan sweep ages dead deployments out from their last activity.
        deployment.last_progress_at = datetime.now(UTC)
        log = DeploymentLog(
            deployment_id=deployment.id,
            stream=stream,
            line=line,
            sequence=next(sequence),
        )
        deployment.logs.append(log)
        session.add(log)


def build_git_commit_command(app_path: str) -> str:
    return f"cd {shlex.quote(app_path)} && git rev-parse HEAD"


def build_deploy_command(app_path: str, deploy_command: str) -> str:
    """Wrap the user's deploy command with quoting.

    Environment variables are delivered by SSHService as a remote 0600 env
    file sourced inside this shell (audit H1) — never exported inline, which
    would put the values into the remote process list and shell audit logs.
    """
    script = f"set -e\ncd {shlex.quote(app_path)}\n{deploy_command}"
    return "bash -lc " + shlex.quote(script)


def build_rollback_command(app: App, target_commit: str) -> str:
    restart_command = app.restart_command
    if restart_command is None and app.service_name:
        restart_command = f"sudo systemctl restart {shlex.quote(app.service_name)}"

    script_lines = [
        "set -e",
        f"cd {shlex.quote(app.app_path)}",
        "git fetch",
        # Preflight (audit H4): fail before mutating anything if the target
        # commit no longer exists (force-push, GC) — never leave a partial
        # checkout behind.
        f"git cat-file -e {shlex.quote(target_commit + '^{{commit}}')} || "
        f"(echo 'rollback target {target_commit} no longer exists in the repository' >&2 && exit 1)",
        f"git checkout {shlex.quote(target_commit)}",
    ]
    if restart_command:
        script_lines.append(restart_command)

    return "bash -lc " + shlex.quote("\n".join(script_lines))
