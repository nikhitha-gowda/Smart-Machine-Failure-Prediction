const STORAGE_KEY = "sentinel.machine-failure.history.v1";
const MAX_RECORDS = 100;

export function loadHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(stored) ? stored.filter(isHistoryRecord).slice(0, MAX_RECORDS) : [];
  } catch {
    return [];
  }
}

function isHistoryRecord(item) {
  return item && typeof item.id === "string" && item.readings && item.result &&
    ["L", "M", "H"].includes(item.readings.type) &&
    Number.isFinite(item.result.failure_score) && item.result.failure_score >= 0 && item.result.failure_score <= 1 &&
    Number.isFinite(item.result.threshold) && item.result.threshold >= 0 && item.result.threshold <= 1 &&
    typeof item.result.flag === "boolean" && Number.isFinite(Date.parse(item.timestamp)) &&
    ["air_temperature_k", "process_temperature_k", "rotational_speed_rpm", "torque_nm", "tool_wear_min"]
      .every((field) => Number.isFinite(item.readings[field]));
}

export function saveHistoryRecord(record) {
  const history = loadHistory();
  const updated = [record, ...history].slice(0, MAX_RECORDS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    throw new Error("Prediction succeeded, but local history could not be saved in this browser.");
  }
  return updated;
}

export function clearHistory() {
  localStorage.removeItem(STORAGE_KEY);
}

export function toCsv(records) {
  const headers = [
    "timestamp", "machine_type", "failure_score", "flag", "threshold",
    "air_temperature_k", "process_temperature_k", "rotational_speed_rpm", "torque_nm", "tool_wear_min",
  ];
  const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = records.map(({ timestamp, readings, result }) => [
    timestamp, readings.type, result.failure_score, result.flag, result.threshold,
    readings.air_temperature_k, readings.process_temperature_k, readings.rotational_speed_rpm,
    readings.torque_nm, readings.tool_wear_min,
  ]);
  return [headers, ...rows].map((row) => row.map(escape).join(",")).join("\r\n");
}
