import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, checkHealth, predict, predictCsv } from "../src/api.js";

test("checks health at the same-origin API path", async () => {
  const previousFetch = globalThis.fetch;
  let url;
  globalThis.fetch = async (requestUrl) => {
    url = requestUrl;
    return new Response(JSON.stringify({ status: "ok", model_ready: true }), { status: 200 });
  };
  try {
    assert.equal(await checkHealth(), true);
    assert.equal(url, "/api/health");
  } finally {
    globalThis.fetch = previousFetch;
  }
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

test("posts CSV to the same-origin batch endpoint and returns actual batch predictions", async () => {
  const previousFetch = globalThis.fetch;
  const csv = "type,air_temperature_k,process_temperature_k,rotational_speed_rpm,torque_nm,tool_wear_min\nM,300,310,1500,40,100";
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      total_machines: 1,
      failures_flagged: 1,
      not_flagged: 0,
      results: [{
        row_number: 2,
        readings: {
          type: "M",
          air_temperature_k: 300,
          process_temperature_k: 310,
          rotational_speed_rpm: 1500,
          torque_nm: 40,
          tool_wear_min: 100,
        },
        failure_score: 0.72,
        flag: true,
        threshold: 0.5,
      }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const response = await predictCsv(csv);
    assert.equal(request.url, "/api/predict-csv");
    assert.equal(request.options.method, "POST");
    assert.match(request.options.headers["Content-Type"], /^text\/csv/);
    assert.equal(request.options.body, csv);
    assert.deepEqual(response.result.results.map((item) => item.flag), [true]);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

