import { validatePredictionResponse } from "./validation.js";

export function resolveApiBaseUrl(env = import.meta.env ?? {}) {
  const configuredBase = env.VITE_API_BASE_URL?.trim();
  return (
    configuredBase || (env.DEV ? "http://127.0.0.1:8000" : "")
  ).replace(/\/+$/, "");
}

export const API_BASE = resolveApiBaseUrl();

export class ApiError extends Error {
  constructor(message, { status = 0, kind = "network", detail = "" } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.kind = kind;
    this.detail = detail;
  }
}

async function request(path, options = {}, timeoutMs = 8000, baseUrl = API_BASE) {
  const normalizedBase = baseUrl?.trim().replace(/\/+$/, "");
  if (!normalizedBase) {
    throw new ApiError("API URL is not configured. Set VITE_API_BASE_URL for this deployment.", {
      kind: "configuration",
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${normalizedBase}${path}`, {
      ...options,
      signal: controller.signal,
      headers: { Accept: "application/json", ...options.headers },
    });
    if (!response.ok) {
      let detail = "";
      const bodyText = await response.text();
      try {
        const body = JSON.parse(bodyText);
        detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? body);
      } catch {
        detail = bodyText || response.statusText;
      }
      if (response.status === 422) {
        throw new ApiError(`Input rejected by backend (422). ${detail || "Check the submitted values."}`, {
          status: response.status,
          kind: "validation",
          detail,
        });
      }
      throw new ApiError(
        response.status >= 500
          ? `Backend server error (${response.status}). Try again when the service is available.`
          : `Backend request failed (${response.status}). ${detail}`,
        { status: response.status, kind: response.status >= 500 ? "server" : "http", detail },
      );
    }
    try {
      return await response.json();
    } catch {
      throw new ApiError("The backend response was not valid JSON.", { status: response.status, kind: "response" });
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error.name === "AbortError") {
      throw new ApiError("The backend request timed out. Check the service and retry.", { kind: "timeout" });
    }
    throw new ApiError("Cannot reach the prediction backend. Start FastAPI and check the connection.", {
      kind: "network",
    });
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkHealth(baseUrl = API_BASE) {
  await request("/health", {}, 3000, baseUrl);
  return true;
}

export async function predict(readings, baseUrl = API_BASE) {
  const startedAt = performance.now();
  const data = await request(
    "/predict",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(readings),
    },
    12000,
    baseUrl,
  );
  return { result: validatePredictionResponse(data), responseMs: performance.now() - startedAt };
}
