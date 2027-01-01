import test from "node:test";
import assert from "node:assert/strict";
import { API_BASE, ApiError, checkHealth, predict } from "../src/api.js";

test("uses a same-origin API base for deployed Vercel services", () => {
  assert.equal(API_BASE, "/api");
});

test("posts readings and returns the actual validated response with timing", async () => {
  const previousFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ failure_score: 0.72, flag: true, threshold: 0.67 }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const readings = { type: "M", air_temperature_k: 300, process_temperature_k: 310, rotational_speed_rpm: 1500, torque_nm: 40, tool_wear_min: 100 };
    const response = await predict(readings);
    assert.equal(request.url, "/api/predict");
    assert.equal(request.options.method, "POST");
    assert.deepEqual(JSON.parse(request.options.body), readings);
    assert.deepEqual(response.result, { failure_score: 0.72, flag: true, threshold: 0.67 });
    assert.ok(response.responseMs >= 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("checks backend health on the same-origin API path", async () => {
  const previousFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (url) => {
    requestUrl = url;
    return new Response(JSON.stringify({ status: "ok", model_ready: true }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const response = await checkHealth();
    assert.equal(requestUrl, "/api/health");
    assert.deepEqual(response, { status: "ok", model_ready: true });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("surfaces backend validation errors without converting them into predictions", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "invalid field" }), {
    status: 422, headers: { "Content-Type": "application/json" },
  });
  try {
    await assert.rejects(
      predict({}),
      (error) => error instanceof ApiError && error.status === 422 && error.kind === "validation" && /invalid field/.test(error.message),
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("surfaces backend server errors distinctly", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "model unavailable" }), {
    status: 503, headers: { "Content-Type": "application/json" },
  });
  try {
    await assert.rejects(
      predict({}),
      (error) => error instanceof ApiError && error.status === 503 && error.kind === "server" && /server error \(503\)/i.test(error.message),
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});
