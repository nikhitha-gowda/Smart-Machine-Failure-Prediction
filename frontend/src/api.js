import { validateBatchPredictionResponse } from "./batch.js";
import { validatePredictionResponse } from "./validation.js";

const API_BASE = "/api";

export class ApiError extends Error {
  constructor(message, { status = 0, kind = "network", detail = "" } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.kind = kind;
    this.detail = detail;
  }
}

async function request(path, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_BASE}${path}`, {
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
      if (response.status === 413) {
        throw new ApiError(detail || "CSV files must be 256 KB or smaller.", {
          status: response.status,
          kind: "size",
          detail,
        });
      }
      if (response.status === 415) {
        throw new ApiError("Invalid file type. Please upload a CSV file.", {
          status: response.status,
          kind: "file-type",
          detail,
        });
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

export async function checkHealth() {
  await request("/health", {}, 3000);
  return true;
}

export async function predict(readings) {
  const startedAt = performance.now();
  const data = await request(
    "/predict",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(readings),
    },
    12000,
  );
  return { result: validatePredictionResponse(data), responseMs: performance.now() - startedAt };
}

export async function predictCsv(csvText) {
  const startedAt = performance.now();
  const data = await request(
    "/predict-csv",
    {
      method: "POST",
      headers: { "Content-Type": "text/csv; charset=utf-8" },
      body: csvText,
    },
    60000,
  );
  return { result: validateBatchPredictionResponse(data), responseMs: performance.now() - startedAt };
}
