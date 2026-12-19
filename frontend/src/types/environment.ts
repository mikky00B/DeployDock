export type DomainStatus = "pending" | "verified" | "failed";
export type SSLStatus = "none" | "pending" | "active" | "error";

export type AppEnvironment = {
  id: string;
  app_id: string;
  server_id: string;
  name: string;
  auto_deploy: boolean;
  health_path: string | null;
  created_at: string;
  updated_at: string;
};

export type EnvironmentCreatePayload = {
  name: string;
  server_id: string;
  auto_deploy: boolean;
  health_path?: string | null;
};

export type EnvironmentVariable = {
  key: string;
  set: boolean;
};

export type AppDomain = {
  id: string;
  environment_id: string;
  hostname: string;
  status: DomainStatus;
  ssl_status: SSLStatus;
  last_verification_error: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
};

export type DomainVerifyResult = {
  verified: boolean;
  message: string;
  expected_ip: string | null;
  resolved_ips: string[];
};
