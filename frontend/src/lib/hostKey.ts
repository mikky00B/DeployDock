import { repinServerHostKey, testServerConnection } from "../api/servers";
import type { ServerConnectionTest } from "../types/server";

export function confirmHostKeyPin(fingerprint: string): boolean {
  return window.confirm(
    `Host key scanned but not trusted yet. Verify this fingerprint on the server ` +
      `(ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub):\n\n${fingerprint}\n\n` +
      `Pin this host key for the deploy connection?`,
  );
}

/**
 * Test the SSH connection. If the host is unpinned, ask the operator to
 * confirm the scanned fingerprint, pin it, then test again.
 */
export async function testConnectionWithPinConfirm(
  token: string,
  serverId: string,
): Promise<ServerConnectionTest> {
  let result = await testServerConnection(token, serverId);
  if (!result.success && result.host_key_fingerprint) {
    if (!confirmHostKeyPin(result.host_key_fingerprint)) {
      return result;
    }
    await repinServerHostKey(token, serverId);
    result = await testServerConnection(token, serverId);
  }
  return result;
}
