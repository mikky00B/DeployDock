import base64

import pytest

from app.services.ssh_service import (
    HostKeyUnpinnedError,
    SSHService,
    fingerprint_host_key,
    parse_host_key,
)

RAW_KEY = b"a fake host key body"
STORED = f"ssh-ed25519 {base64.b64encode(RAW_KEY).decode()}"


def test_parse_host_key_recovers_algorithm_and_fingerprint() -> None:
    info = parse_host_key(STORED)

    assert info.algorithm == "ssh-ed25519"
    assert info.fingerprint == fingerprint_host_key(RAW_KEY)
    assert info.stored_value == STORED


def test_fingerprint_is_unpadded_sha256_base64() -> None:
    fingerprint = fingerprint_host_key(RAW_KEY)

    assert fingerprint.startswith("SHA256:")
    assert not fingerprint.endswith("=")


@pytest.mark.parametrize("value", ["", "onlyonefield", "ssh-ed25519 not-base64!!"])
def test_parse_host_key_rejects_malformed_values(value: str) -> None:
    with pytest.raises(ValueError):
        parse_host_key(value)


async def test_run_command_refuses_to_connect_without_a_pinned_host_key() -> None:
    service = SSHService()

    with pytest.raises(HostKeyUnpinnedError, match="No host key is pinned"):
        await service.run_command(
            host="203.0.113.10",
            port=22,
            username="deploy",
            private_key="unused",
            command="echo hi",
            known_host_key=None,
        )


async def test_run_command_refuses_an_empty_pinned_host_key() -> None:
    service = SSHService()

    with pytest.raises(HostKeyUnpinnedError):
        await service.run_command(
            host="203.0.113.10",
            port=22,
            username="deploy",
            private_key="unused",
            command="echo hi",
            known_host_key="",
        )


async def test_run_command_writes_env_via_sftp_client_and_preserves_exit_code(monkeypatch) -> None:
    import asyncssh

    recorded: dict[str, object] = {}

    class FakeEnvFile:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def write(self, data: str) -> None:
            recorded["env_body"] = data

    class FakeSFTPClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        def open(self, path: str, mode: str) -> FakeEnvFile:
            recorded["env_path"] = path
            recorded["env_mode"] = mode
            return FakeEnvFile()

        async def chmod(self, path: str, mode: int) -> None:
            recorded["chmod"] = (path, mode)

    class FakeRunResult:
        exit_status = 42
        stdout = "out"
        stderr = "boom"

    class FakeConnection:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        def start_sftp_client(self) -> FakeSFTPClient:
            recorded["used_start_sftp_client"] = True
            return FakeSFTPClient()

        async def run(self, command: str, check: bool = False, timeout: int = 30) -> FakeRunResult:
            recorded["command"] = command
            return FakeRunResult()

    monkeypatch.setattr(asyncssh, "import_private_key", lambda key: "priv")
    monkeypatch.setattr(asyncssh, "import_public_key", lambda key: "pub")
    monkeypatch.setattr(asyncssh, "connect", lambda *args, **kwargs: FakeConnection())

    service = SSHService()
    result = await service.run_command(
        host="203.0.113.10",
        port=22,
        username="deploy",
        private_key="fake-private-key",
        command="false",
        known_host_key=STORED,
        env={"API_KEY": "secret value"},
    )

    assert recorded["used_start_sftp_client"] is True
    env_path = str(recorded["env_path"])
    assert recorded["env_mode"] == "w"
    assert recorded["chmod"] == (env_path, 0o600)
    assert recorded["env_body"] == "export API_KEY='secret value'\n"

    executed = str(recorded["command"])
    assert f"trap 'rm -f {env_path}' EXIT" in executed
    assert executed.endswith("\nfalse")
    assert "rm -f" not in executed.splitlines()[-1]
    assert result.exit_code == 42
    assert result.stdout == "out"
    assert result.stderr == "boom"
