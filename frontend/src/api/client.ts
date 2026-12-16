// Empty default = same-origin requests. In dev, Vite's proxy forwards /api to
// the backend (see vite.config.ts); behind a reverse proxy, /api lands on the
// API host. Set VITE_API_BASE_URL to an absolute URL when the API lives on a
// different origin (this is what the Docker build does).
const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "";
const baseUrl = configuredBaseUrl.replace(/\/+$/, "");

type RequestOptions = Omit<RequestInit, "body"> & {
  token?: string | null;
  body?: unknown;
};

// Invoked when an authenticated request comes back 401 (expired or revoked
// token). Login and register calls attach no token, so bad credentials on
// those never trip it. useAuth registers the handler that clears the session.
type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

/** Call the session-clear handler (JSON 401s and SSE 401s share this). */
export function notifyUnauthorized(): void {
  unauthorizedHandler?.();
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { token, body, headers, ...init } = options;
  const url = `${baseUrl}${path}`;
  let response: Response;

  try {
    response = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(
        `Could not reach the API at ${baseUrl || "the same origin (proxied)"}. ` +
          "Check that the backend is running" +
          (baseUrl ? " and CORS allows this frontend" : " (the dev proxy targets http://127.0.0.1:8000)") +
          ".",
        { cause: error },
      );
    }
    throw error;
  }

  if (response.status === 401 && token) {
    // The session is no longer valid; surface it to the auth layer before the
    // caller turns the 401 into a page-level error string.
    notifyUnauthorized();
  }

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    throw new Error(formatErrorMessage(errorBody));
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export const apiClient = {
  baseUrl,
  request,
};

function formatErrorMessage(errorBody: unknown) {
  if (!errorBody || typeof errorBody !== "object") {
    return "Request failed";
  }

  const detail = "detail" in errorBody ? errorBody.detail : undefined;
  if (typeof detail === "string") {
    return detail;
  }

  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const location = "loc" in item && Array.isArray(item.loc) ? item.loc.join(".") : null;
        const message = "msg" in item && typeof item.msg === "string" ? item.msg : null;
        if (location && message) return `${location}: ${message}`;
        return message;
      })
      .filter(Boolean);
    return messages.length > 0 ? messages.join("; ") : "Request validation failed";
  }

  return "Request failed";
}
