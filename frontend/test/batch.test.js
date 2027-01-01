import test from "node:test";
import assert from "node:assert/strict";
import { batchResultsToCsv, validateBatchPredictionResponse } from "../src/batch.js";

const sampleBatch = {
  total_machines: 2,
  failures_flagged: 1,
  not_flagged: 1,
  results: [
    {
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
    },
    {
      row_number: 3,
      readings: {
        type: "L",
        air_temperature_k: 298,
        process_temperature_k: 308,
        rotational_speed_rpm: 1400,
        torque_nm: 55,
        tool_wear_min: 200,
      },
      failure_score: 0.12,
      flag: false,
      threshold: 0.5,
    },
  ],
};

test("validates batch counts and preserves backend decisions", () => {
  const result = validateBatchPredictionResponse(sampleBatch);

  assert.equal(result.total_machines, 2);
  assert.equal(result.failures_flagged, 1);
  assert.deepEqual(result.results.map((item) => item.flag), [true, false]);
  assert.throws(
    () => validateBatchPredictionResponse({ ...sampleBatch, failures_flagged: 0 }),
    /inconsistent batch prediction totals/i,
  );
});

test("exports all readings and actual batch decisions as CSV", () => {
  const csv = batchResultsToCsv(sampleBatch);

  assert.equal(
    csv.split("\r\n")[0],
    '"row_number","type","air_temperature_k","process_temperature_k","rotational_speed_rpm","torque_nm","tool_wear_min","failure_score","flag","threshold"',
  );
  assert.match(csv, /"2","M","300","310","1500","40","100","0.72","true","0.5"/);
  assert.match(csv, /"3","L","298","308","1400","55","200","0.12","false","0.5"/);
});
