import type { AppPayload, DeployableApp } from "../../types/app";

export const emptyAppForm: AppPayload = {
  name: "",
  server_id: "",
  repository_url: "",
  branch: "main",
  app_path: "",
  service_name: "",
  deploy_command: "",
  restart_command: "",
  healthcheck_url: "",
  port: null,
  cpu_limit: "",
  memory_limit: "",
};

export function appToForm(deployableApp: DeployableApp): AppPayload {
  return {
    name: deployableApp.name,
    server_id: deployableApp.server_id,
    repository_url: deployableApp.repository_url,
    branch: deployableApp.branch,
    app_path: deployableApp.app_path,
    service_name: deployableApp.service_name ?? "",
    deploy_command: deployableApp.deploy_command,
    restart_command: deployableApp.restart_command ?? "",
    healthcheck_url: deployableApp.healthcheck_url ?? "",
    port: deployableApp.port ?? null,
    cpu_limit: deployableApp.cpu_limit ?? "",
    memory_limit: deployableApp.memory_limit ?? "",
  };
}

export function serviceStatusTone(status: string) {
  if (status === "active" || status === "restarted") return "success" as const;
  if (status === "failed" || status === "restart failed" || status === "unknown") return "danger" as const;
  if (status === "inactive") return "warning" as const;
  return "neutral" as const;
}
