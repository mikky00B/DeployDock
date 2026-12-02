from pathlib import Path
import re

import pytest


MIGRATIONS_DIR = Path(__file__).parents[1] / "alembic" / "versions"
REVISION_PATTERN = re.compile(r'^revision:\s*str\s*=\s*["\']([^"\']+)["\']', re.MULTILINE)


def test_alembic_revision_ids_fit_version_table_column() -> None:
    """Alembic's default version_num column is VARCHAR(32)."""
    revisions: list[str] = []

    for migration_file in sorted(MIGRATIONS_DIR.glob("*.py")):
        content = migration_file.read_text(encoding="utf-8")
        match = REVISION_PATTERN.search(content)
        if match is None:
            continue

        revision = match.group(1)
        assert len(revision) <= 32, (
            f"{migration_file.name}: revision ID {revision!r} is "
            f"{len(revision)} characters; Alembic version_num supports at most 32"
        )
        revisions.append(revision)

    assert revisions, "No Alembic revision IDs were found"
    assert len(revisions) == len(set(revisions)), "Alembic revision IDs must be unique"
