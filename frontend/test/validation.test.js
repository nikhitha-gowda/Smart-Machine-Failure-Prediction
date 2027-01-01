import test from "node:test";
import assert from "node:assert/strict";
import { EXAMPLE_READINGS, validatePredictionResponse, validateReadings } from "../src/validation.js";

test("accepts and normalizes the documented example readings", () => {
  const checked = validateReadings({ ...EXAMPLE_READINGS, air_temperature_k: "300" });
  assert.equal(checked.valid, true);
  assert.equal(checked.value.air_temperature_k, 300);
  assert.equal(checked.value.type, "M");
});

test("rejects values outside supported input bounds and invalid machine types", () => {
  const checked = validateReadings({ ...EXAMPLE_READINGS, type: "X", torque_nm: 201 });
  assert.equal(checked.valid, false);
  assert.match(checked.errors.type, /L, M, or H/);
  assert.match(checked.errors.torque_nm, /between 0 and 200/);
});

test("requires process temperature to exceed air temperature", () => {
  const checked = validateReadings({ ...EXAMPLE_READINGS, process_temperature_k: 300 });
  assert.equal(checked.errors.process_temperature_k, "Process temperature must be higher than air temperature.");
});

test("accepts only a well-formed backend decision response", () => {
  assert.deepEqual(validatePredictionResponse({ failure_score: 0.72, flag: true, threshold: 0.67 }), {
    failure_score: 0.72, flag: true, threshold: 0.67,
  });
  assert.throws(() => validatePredictionResponse({ failure_score: 0.72, flag: 1, threshold: 0.67 }), /unexpected response/i);
  assert.throws(() => validatePredictionResponse({ failure_score: 1.2, flag: true, threshold: 0.67 }), /unexpected response/i);
});
