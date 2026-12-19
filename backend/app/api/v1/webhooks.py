import json
import logging
import secrets
import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Request, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.core.secrets import decrypt_secret, encrypt_secret
from app.db.session import get_db_session, get_sessionmaker
from app.models import User, WebhookDeliveryResult
from app.schemas.deployment import DeploymentRead
from app.services.agent_dispatch import dispatch_deployment
from app.services.app_service import get_app_for_user
from app.services.ssh_service import SSHService, get_ssh_service
from app.services.webhook_service import (
    MAX_WEBHOOK_BODY_BYTES,
    extract_commit_sha,
    extract_push_info,
    find_candidate_apps,
    handle_push,
    reserve_delivery,
    verify_signature,
    webhook_owner_for_app,
)
from app.workers.deployment_runner import DeploymentRunner

logger = logging.getLogger("deploydock.webhooks")

router = APIRouter(tags=["webhooks"])


@router.post("/apps/{app_id}/webhook-secret", status_code=status.HTTP_201_CREATED)
async def create_webhook_secret(
    app_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict:
    """Mint the app's GitHub webhook secret (shown once, encrypted at rest)."""
    app = await get_app_for_user(session, app_id=app_id, current_user=current_user)
    secret = "whsec_" + secrets.token_urlsafe(32)
    app.encrypted_webhook_secret = encrypt_secret(secret, settings)
    await session.commit()
    return {"webhook_secret": secret, "header": "X-Hub-Signature-256"}


@router.post("/webhooks/github", status_code=status.HTTP_202_ACCEPTED)
async def github_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    sessionmaker: Annotated[async_sessionmaker[AsyncSession], Depends(get_sessionmaker)],
    settings: Annotated[Settings, Depends(get_settings)],
    ssh_service: Annotated[SSHService, Depends(get_ssh_service)],
    x_github_event: Annotated[str | None, Header()] = None,
    x_github_delivery: Annotated[str | None, Header()] = None,
    x_hub_signature_256: Annotated[str | None, Header()] = None,
) -> dict:
    """Receive GitHub events (spec §40). Always answers 202 while logging the
    outcome, so GitHub does not retry storms on rejected deliveries."""
    # Body cap (audit M1): an unauthenticated endpoint must not buffer
    # arbitrary amounts of attacker data.
    declared_length = request.headers.get("content-length")
    if declared_length and declared_length.isdigit() and int(declared_length) > MAX_WEBHOOK_BODY_BYTES:
        return {"webhook_result": "rejected", "reason": "payload too large"}
    raw_body = await request.body()
    if len(raw_body) > MAX_WEBHOOK_BODY_BYTES:
        return {"webhook_result": "rejected", "reason": "payload too large"}
    delivery_id = x_github_delivery or f"missing-{uuid.uuid4().hex[:12]}"
    event = x_github_event or "unknown"

    # Parse minimally first, verify the signature, and only then touch the
    # database (audit M1): recording deliveries for unsigned requests lets an
    # unauthenticated attacker grow the table, and a replay check run before
    # signature verification would let one poisoned delivery id silence a real
    # GitHub delivery. Nothing is recorded until the outcome is authenticated.
    try:
        payload = json.loads(raw_body)
    except json.JSONDecodeError:
        return {"webhook_result": "rejected", "reason": "invalid JSON"}

    if event == "ping":
        return {"webhook_result": "ignored", "reason": "ping"}

    full_name, branch, head_message = extract_push_info(payload)
    if not full_name or not branch:
        return {"webhook_result": "ignored", "reason": "unsupported event"}

    candidates = await find_candidate_apps(session, full_name=full_name)
    branch_match = [app for app in candidates if app.branch == branch]
    if not branch_match:
        return {"webhook_result": "ignored", "reason": "no matching app"}

    # Signature verification against each candidate's decrypted secret.
    verified_app = None
    for app in branch_match:
        if not app.encrypted_webhook_secret:
            continue
        try:
            secret = decrypt_secret(app.encrypted_webhook_secret, settings)
        except Exception:  # noqa: BLE001 - undecryptable secret = unverifiable app
            logger.warning(
                "Could not decrypt the webhook secret for app %s; skipping it",
                app.id,
            )
            continue
        if verify_signature(secret=secret, signature_header=x_hub_signature_256, raw_body=raw_body):
            verified_app = app
            break

    if verified_app is None:
        return {"webhook_result": "rejected", "reason": "signature verification failed"}

    # Authenticated from here on: atomically reserve the delivery id before
    # creating or dispatching any deployment so concurrent replays cannot race.
    delivery = await reserve_delivery(
        session,
        app_id=verified_app.id,
        delivery_id=delivery_id,
        event=event,
        action="push",
    )
    if delivery is None:
        return {"webhook_result": "ignored", "reason": "delivery already processed"}

    commit_sha = extract_commit_sha(payload)
    owner = await webhook_owner_for_app(session, app=verified_app)
    try:
        deployment = await handle_push(
            session,
            app=verified_app,
            commit_message=head_message,
            commit_sha=commit_sha,
            current_user=owner,
        )
        if deployment.status.value == "pending":
            dispatched = await dispatch_deployment(session, deployment=deployment)
            if not dispatched:
                runner = DeploymentRunner(
                    sessionmaker=sessionmaker, settings=settings, ssh_service=ssh_service
                )
                background_tasks.add_task(runner.run, deployment.id)
        # Queued deployments wait: promotion paths dispatch them later (spec §42).

        result = (
            WebhookDeliveryResult.queued
            if deployment.status.value == "queued"
            else WebhookDeliveryResult.deployed
        )
        delivery.result = result
        delivery.detail = f"deployment {deployment.id}"
        await session.commit()
    except Exception as exc:
        delivery.result = WebhookDeliveryResult.error
        delivery.detail = str(exc)[:500]
        await session.commit()
        raise
    response = DeploymentRead.model_validate(deployment).model_dump(mode="json")
    return response | {"webhook_result": result.value}
