import type { SSLStatus } from "../types/environment";

/** Panel labels from spec §1.1 / §1.3. `active` is not "certificate issued". */
export function sslStatusLabel(status: SSLStatus): string {
  if (status === "active") return "Caddy accepted the site block";
  if (status === "none") return "No Caddy apply recorded";
  if (status === "pending") return "TLS pending";
  return "TLS error";
}
