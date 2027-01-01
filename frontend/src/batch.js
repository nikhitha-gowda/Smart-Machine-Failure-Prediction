import { validateReadings } from "./validation.js";

export const MAX_CSV_BYTES = 256 * 1024;
export const CSV_TEMPLATE = [
  "type,air_temperature_k,process_temperature_k,rotational_speed_rpm,torque_nm,tool_wear_min",
  "M,300,310,1500,40,100",
  "L,298,308,1400,55,200",
  "H,302,312,1600,35,80",
].join("\r\n");

export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function validateBatchPredictionResponse(data) {
  if (
    !data ||
    !Array.isArray(data.results) ||
    !Number.isInteger(data.total_machines) ||
    data.total_machines < 1 ||
    data.total_machines > 500 ||
    data.results.length !== data.total_machines ||
    !Number.isInteger(data.failures_flagged) ||
    !Number.isInteger(data.not_flagged)
  ) {
    throw new Error("The backend returned an unexpected batch prediction response.");
  }

  const results = data.results.map((item) => {
    const readings = validateReadings(item?.readings);
    if (
      !readings.valid ||
      !Number.isInteger(item.row_number) ||
      item.row_number < 2 ||
      !Number.isFinite(item.failure_score) ||
      item.failure_score < 0 ||
      item.failure_score > 1 ||
      typeof item.flag !== "boolean" ||
      !Number.isFinite(item.threshold) ||
      item.threshold < 0 ||
      item.threshold > 1
    ) {
      throw new Error("The backend returned an unexpected batch prediction response.");
    }
    return {
      row_number: item.row_number,
      readings: readings.value,
      failure_score: item.failure_score,
      flag: item.flag,
      threshold: item.threshold,
    };
  });

  const failuresFlagged = results.filter((item) => item.flag).length;
  if (
    data.failures_flagged !== failuresFlagged ||
    data.not_flagged !== results.length - failuresFlagged
  ) {
    throw new Error("The backend returned inconsistent batch prediction totals.");
  }

  return {
    total_machines: data.total_machines,
    failures_flagged: data.failures_flagged,
    not_flagged: data.not_flagged,
    results,
  };
}

export function batchResultsToCsv(batch) {
  const headers = [
    "row_number",
    "type",
    "air_temperature_k",
    "process_temperature_k",
    "rotational_speed_rpm",
    "torque_nm",
    "tool_wear_min",
    "failure_score",
    "flag",
    "threshold",
  ];
  const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = batch.results.map(({ row_number, readings, failure_score, flag, threshold }) => [
    row_number,
    readings.type,
    readings.air_temperature_k,
    readings.process_temperature_k,
    readings.rotational_speed_rpm,
    readings.torque_nm,
    readings.tool_wear_min,
    failure_score,
    flag,
    threshold,
  ]);
  return [headers, ...rows].map((row) => row.map(escape).join(",")).join("\r\n");
}
