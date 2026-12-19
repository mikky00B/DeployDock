import { apiClient } from "./client";
import type {
  AppDomain,
  AppEnvironment,
  DomainVerifyResult,
  EnvironmentCreatePayload,
  EnvironmentVariable,
} from "../types/environment";

export function listEnvironments(token: string, appId: string) {
  return apiClient.request<AppEnvironment[]>(`/api/v1/apps/${appId}/environments`, {
    method: "GET",
    token,
  });
}

export function createEnvironment(token: string, appId: string, payload: EnvironmentCreatePayload) {
  return apiClient.request<AppEnvironment>(`/api/v1/apps/${appId}/environments`, {
    method: "POST",
    token,
    body: payload,
  });
}

export function deleteEnvironment(token: string, environmentId: string) {
  return apiClient.request<void>(`/api/v1/environments/${environmentId}`, {
    method: "DELETE",
    token,
  });
}

export function listVariables(token: string, environmentId: string) {
  return apiClient.request<EnvironmentVariable[]>(`/api/v1/environments/${environmentId}/variables`, {
    method: "GET",
    token,
  });
}

export function setVariable(token: string, environmentId: string, key: string, value: string) {
  return apiClient.request<EnvironmentVariable>(
    `/api/v1/environments/${environmentId}/variables/${encodeURIComponent(key)}`,
    {
      method: "PUT",
      token,
      body: { key, value },
    },
  );
}

export function unsetVariable(token: string, environmentId: string, key: string) {
  return apiClient.request<void>(
    `/api/v1/environments/${environmentId}/variables/${encodeURIComponent(key)}`,
    { method: "DELETE", token },
  );
}

export function listDomains(token: string, environmentId: string) {
  return apiClient.request<AppDomain[]>(`/api/v1/environments/${environmentId}/domains`, {
    method: "GET",
    token,
  });
}

export function addDomain(token: string, environmentId: string, hostname: string) {
  return apiClient.request<AppDomain>(`/api/v1/environments/${environmentId}/domains`, {
    method: "POST",
    token,
    body: { hostname },
  });
}

export function verifyDomain(token: string, domainId: string) {
  return apiClient.request<DomainVerifyResult>(`/api/v1/domains/${domainId}/verify`, {
    method: "POST",
    token,
  });
}

export function deleteDomain(token: string, domainId: string) {
  return apiClient.request<void>(`/api/v1/domains/${domainId}`, {
    method: "DELETE",
    token,
  });
}
