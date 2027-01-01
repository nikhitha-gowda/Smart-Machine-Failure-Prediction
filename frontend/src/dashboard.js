import { clearHistory, loadHistory, saveHistoryRecord, toCsv } from "./history.js";
import { batchResultsToCsv, CSV_TEMPLATE, formatFileSize, MAX_CSV_BYTES } from "./batch.js";
import { EXAMPLE_READINGS, validateReadings } from "./validation.js";
import { checkHealth, predict, predictCsv } from "./api.js";

const fields = [
  "air_temperature_k", "process_temperature_k", "rotational_speed_rpm", "torque_nm", "tool_wear_min",
];
let lastReadings = null;
let pending = false;
let historyRecords = [];

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function readForm(form) {
  const data = new FormData(form);
  return Object.fromEntries([...fields.map((field) => [field, data.get(field)]), ["type", data.get("type")]]);
}

function setConnection(connected) {
  const pill = document.querySelector("#connection-status");
  pill.classList.toggle("is-connected", connected);
  pill.classList.toggle("is-offline", !connected);
  document.querySelector("#connection-label").textContent = connected ? "Backend online" : "Backend offline";
}

async function refreshHealth() {
  try {
    await checkHealth();
    setConnection(true);
  } catch {
    setConnection(false);
  }
}

function setBusy(value) {
  pending = value;
  const button = document.querySelector("#predict-button");
  button.disabled = value;
  button.querySelector(".button-label").textContent = value ? "Waiting for model…" : "Predict machine failure";
  button.setAttribute("aria-busy", String(value));
}

function showValidation(errors) {
  document.querySelectorAll(".field-error").forEach((el) => { el.textContent = ""; });
  document.querySelectorAll(".field input").forEach((el) => el.removeAttribute("aria-invalid"));
  for (const [field, message] of Object.entries(errors)) {
    if (field === "type") continue;
    const input = document.querySelector(`[name="${field}"]`);
    const error = document.querySelector(`#error-${field}`);
    if (input && error) {
      input.setAttribute("aria-invalid", "true");
      error.textContent = message;
    }
  }
  const messages = Object.values(errors);
  document.querySelector("#form-message").textContent = messages.length
    ? `Please correct ${messages.length === 1 ? "the highlighted value" : "the highlighted values"} before submitting.`
    : "";
}

function renderSensors(readings) {
  document.querySelector("#sensor-temp").innerHTML = `${readings.process_temperature_k}<small>K</small>`;
  document.querySelector("#sensor-air").textContent = `${readings.air_temperature_k} K`;
  document.querySelector("#sensor-rpm").innerHTML = `${readings.rotational_speed_rpm}<small>RPM</small>`;
  document.querySelector("#sensor-torque").innerHTML = `${readings.torque_nm}<small>NM</small>`;
  document.querySelector("#sensor-wear").innerHTML = `${readings.tool_wear_min}<small>MIN</small>`;
  const bars = {
    "#bar-temp": (readings.process_temperature_k - 250) / 150,
    "#bar-rpm": readings.rotational_speed_rpm / 10000,
    "#bar-torque": readings.torque_nm / 200,
    "#bar-wear": readings.tool_wear_min / 1000,
  };
  for (const [selector, value] of Object.entries(bars)) {
    document.querySelector(selector).style.width = `${Math.max(3, Math.min(100, value * 100))}%`;
  }
}

function renderResult(record) {
  const { readings, result, responseMs, timestamp } = record;
  document.querySelector("#result-empty").hidden = true;
  const content = document.querySelector("#result-content");
  content.hidden = false;
  content.classList.toggle("is-flagged", result.flag);
  document.querySelector("#failure-score").textContent = result.failure_score.toFixed(3);
  document.querySelector("#decision-label").textContent = result.flag ? "FAILURE FLAGGED" : "NO FAILURE FLAGGED";
  document.querySelector("#decision-title").textContent = result.flag ? "Flagged" : "Not flagged";
  document.querySelector("#decision-threshold").textContent = result.threshold.toFixed(3);
  document.querySelector("#response-time").textContent = `${Math.round(responseMs)} ms`;
  document.querySelector("#prediction-time").textContent = new Date(timestamp).toLocaleString();
  document.querySelector("#result-time").textContent = "LATEST RESPONSE";
  const arc = document.querySelector("#gauge-value");
  arc.style.strokeDasharray = `${Math.max(0, Math.min(1, result.failure_score)) * 251.3} 251.3`;
  document.querySelector("#risk-gauge").setAttribute(
    "aria-label",
    `Failure score ${result.failure_score.toFixed(3)} on a scale from 0 to 1`,
  );
  document.querySelector("#reading-chips").innerHTML = [
    `${readings.type} / TYPE`,
    `${readings.air_temperature_k} K AIR`,
    `${readings.process_temperature_k} K PROCESS`,
    `${readings.rotational_speed_rpm} RPM`,
    `${readings.torque_nm} NM`,
    `${readings.tool_wear_min} MIN WEAR`,
  ].map((text) => `<span>${text}</span>`).join("");
  renderSensors(readings);
  document.querySelector("#machine-state").textContent = result.flag ? "FAILURE FLAGGED" : "NO FAILURE FLAGGED";
  document.querySelector("#machine-led").classList.toggle("is-flagged", result.flag);
  window.dispatchEvent(new CustomEvent("prediction:received", { detail: { flagged: result.flag } }));
}

function renderHistory(records) {
  const body = document.querySelector("#history-body");
  document.querySelector("#history-count").textContent = `${records.length} LOCAL ${records.length === 1 ? "RECORD" : "RECORDS"}`;
  if (!records.length) {
    body.innerHTML = '<tr class="empty-row"><td colspan="6">Predictions from this device will appear here.</td></tr>';
    return;
  }
  body.innerHTML = records.map((record) => {
    const r = record.readings;
    const result = record.result;
    return `<tr>
      <td>${escapeHtml(new Date(record.timestamp).toLocaleString())}</td><td><span class="type-badge">${r.type}</span></td>
      <td class="mono">${result.failure_score.toFixed(3)}</td>
      <td><span class="history-decision ${result.flag ? "flagged" : "clear"}">${result.flag ? "FLAGGED" : "NOT FLAGGED"}</span></td>
      <td class="history-snapshot">${r.air_temperature_k} / ${r.process_temperature_k} K · ${r.rotational_speed_rpm} RPM · ${r.torque_nm} Nm · ${r.tool_wear_min} min</td>
      <td><button class="reuse-button" data-record-id="${escapeHtml(record.id)}" type="button" aria-label="Reuse readings from ${escapeHtml(new Date(record.timestamp).toLocaleString())}">REUSE ↗</button></td>
    </tr>`;
  }).join("");
}

function showRequestError(error) {
  document.querySelector("#form-message").textContent = error.message;
  if (error.kind === "configuration" || error.kind === "network" || error.kind === "timeout" || error.kind === "server") {
    setConnection(false);
  }
}

async function submit(readings) {
  if (pending) return;
  const checked = validateReadings(readings);
  showValidation(checked.errors);
  if (!checked.valid) return;

  lastReadings = checked.value;
  setBusy(true);
  document.querySelector("#form-message").textContent = "";
  try {
    const { result, responseMs } = await predict(checked.value);
    const record = {
      id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      timestamp: new Date().toISOString(),
      readings: checked.value,
      result,
      responseMs,
    };
    renderResult(record);
    try {
      historyRecords = saveHistoryRecord(record);
      renderHistory(historyRecords);
    } catch (error) {
      document.querySelector("#form-message").textContent = error.message;
    }
    setConnection(true);
  } catch (error) {
    showRequestError(error);
  } finally {
    setBusy(false);
  }
}

function setupForm() {
  const form = document.querySelector("#prediction-form");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit(readForm(form));
  });
  form.addEventListener("input", () => {
    showValidation({});
    document.querySelector("#form-message").textContent = "";
  });
  form.addEventListener("reset", () => {
    setTimeout(() => {
      showValidation({});
      document.querySelector("#form-message").textContent = "";
      lastReadings = null;
    }, 0);
  });
  document.querySelector("#load-example").addEventListener("click", () => {
    for (const [key, value] of Object.entries(EXAMPLE_READINGS)) {
      const input = form.elements.namedItem(key);
      if (input instanceof RadioNodeList) {
        const option = form.querySelector(`[name="${key}"][value="${value}"]`);
        if (option) option.checked = true;
      } else if (input) input.value = String(value);
    }
    showValidation({});
    document.querySelector("#form-message").textContent = "Example readings loaded. Submit to request an actual backend prediction.";
  });
  document.querySelector("#retry-button").addEventListener("click", () => {
    if (lastReadings) submit(lastReadings);
  });
}

function setupHistory() {
  historyRecords = loadHistory();
  renderHistory(historyRecords);
  document.querySelector("#history-body").addEventListener("click", (event) => {
    const button = event.target.closest("[data-record-id]");
    if (!button) return;
    const record = historyRecords.find((item) => item.id === button.dataset.recordId);
    if (!record) return;
    const form = document.querySelector("#prediction-form");
    for (const [key, value] of Object.entries(record.readings)) {
      const target = form.elements.namedItem(key);
      if (target instanceof RadioNodeList) form.querySelector(`[name="${key}"][value="${value}"]`).checked = true;
      else if (target) target.value = String(value);
    }
    document.querySelector("#form-message").textContent = "Previous readings loaded. Submit to request a fresh prediction.";
    document.querySelector("#dashboard").scrollIntoView({ behavior: "smooth" });
  });
  document.querySelector("#clear-history").addEventListener("click", () => {
    try {
      clearHistory();
      historyRecords = [];
      renderHistory(historyRecords);
    } catch {
      document.querySelector("#form-message").textContent = "Local history could not be cleared in this browser.";
    }
  });
  document.querySelector("#export-history").addEventListener("click", () => {
    if (!historyRecords.length) return;
    const blob = new Blob([toCsv(historyRecords)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = Object.assign(document.createElement("a"), { href: url, download: "sentinel-prediction-history.csv" });
    anchor.click();
    URL.revokeObjectURL(url);
  });
  return () => { historyRecords = loadHistory(); renderHistory(historyRecords); };
}

function downloadCsv(filename, contents) {
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement("a"), { href: url, download: filename });
  anchor.click();
  URL.revokeObjectURL(url);
}

function renderBatchResults(batch) {
  document.querySelector("#batch-total").textContent = String(batch.total_machines);
  document.querySelector("#batch-flagged").textContent = String(batch.failures_flagged);
  document.querySelector("#batch-clear").textContent = String(batch.not_flagged);
  document.querySelector("#batch-results-body").innerHTML = batch.results.map((item) => {
    const readings = item.readings;
    return `<tr>
      <td>${item.row_number}</td><td><span class="type-badge">${readings.type}</span></td>
      <td>${readings.air_temperature_k}</td><td>${readings.process_temperature_k}</td>
      <td>${readings.rotational_speed_rpm}</td><td>${readings.torque_nm}</td><td>${readings.tool_wear_min}</td>
      <td>${item.failure_score.toFixed(3)}</td>
      <td><span class="history-decision ${item.flag ? "flagged" : "clear"}">${item.flag ? "FLAGGED" : "NOT FLAGGED"}</span></td>
      <td>${item.threshold.toFixed(3)}</td>
    </tr>`;
  }).join("");
  document.querySelector("#batch-results").hidden = false;
}

function setupBatchPrediction() {
  const fileInput = document.querySelector("#csv-file-input");
  const dropzone = document.querySelector("#csv-dropzone");
  const browseButton = document.querySelector("#browse-csv");
  const fileSummary = document.querySelector("#csv-file-summary");
  const predictButton = document.querySelector("#predict-csv-button");
  const removeButton = document.querySelector("#remove-csv");
  const loading = document.querySelector("#batch-loading");
  const message = document.querySelector("#batch-message");
  let selectedFile = null;
  let batchResults = null;
  let batchPending = false;

  function showMessage(text, kind = "error") {
    message.textContent = text;
    message.classList.toggle("is-error", kind === "error" && Boolean(text));
    message.classList.toggle("is-success", kind === "success" && Boolean(text));
  }

  function setSelectedFile(file) {
    selectedFile = file;
    batchResults = null;
    document.querySelector("#batch-results").hidden = true;
    document.querySelector("#export-batch-results").disabled = true;
    fileSummary.hidden = !file;
    if (!file) {
      fileInput.value = "";
      predictButton.disabled = true;
      showMessage("");
      return;
    }

    document.querySelector("#csv-file-name").textContent = file.name;
    document.querySelector("#csv-file-size").textContent = formatFileSize(file.size);
    const isCsv = /\.csv$/i.test(file.name);
    if (!isCsv) {
      predictButton.disabled = true;
      showMessage("Invalid file type. Please upload a CSV file.");
    } else if (file.size > MAX_CSV_BYTES) {
      predictButton.disabled = true;
      showMessage("CSV files must be 256 KB or smaller.");
    } else {
      predictButton.disabled = batchPending;
      showMessage("");
    }
  }

  function setBusy(value) {
    batchPending = value;
    predictButton.disabled = value || !selectedFile ||
      !/\.csv$/i.test(selectedFile.name) || selectedFile.size > MAX_CSV_BYTES;
    fileInput.disabled = value;
    browseButton.disabled = value;
    removeButton.disabled = value;
    loading.hidden = !value;
    predictButton.setAttribute("aria-busy", String(value));
  }

  browseButton.addEventListener("click", (event) => {
    event.stopPropagation();
    fileInput.click();
  });
  dropzone.addEventListener("click", (event) => {
    if (event.target !== browseButton) fileInput.click();
  });
  for (const eventName of ["dragenter", "dragover"]) {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("is-dragging");
    });
  }
  for (const eventName of ["dragleave", "drop"]) {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove("is-dragging");
    });
  }
  dropzone.addEventListener("drop", (event) => {
    setSelectedFile(event.dataTransfer.files[0] || null);
  });
  fileInput.addEventListener("change", () => {
    setSelectedFile(fileInput.files[0] || null);
  });
  removeButton.addEventListener("click", () => setSelectedFile(null));
  document.querySelector("#download-csv-template").addEventListener("click", () => {
    downloadCsv("machine-readings-template.csv", CSV_TEMPLATE);
  });
  predictButton.addEventListener("click", async () => {
    if (!selectedFile || batchPending) return;
    if (!/\.csv$/i.test(selectedFile.name)) {
      showMessage("Invalid file type. Please upload a CSV file.");
      return;
    }
    if (selectedFile.size > MAX_CSV_BYTES) {
      showMessage("CSV files must be 256 KB or smaller.");
      return;
    }

    showMessage("");
    setBusy(true);
    try {
      const { result } = await predictCsv(await selectedFile.text());
      batchResults = result;
      renderBatchResults(result);
      document.querySelector("#export-batch-results").disabled = false;
      showMessage(
        `Validated and predicted ${result.total_machines} machine readings using the trained backend model.`,
        "success",
      );
      setConnection(true);
    } catch (error) {
      const unavailable = ["network", "timeout", "server"].includes(error.kind);
      if (unavailable) setConnection(false);
      showMessage(
        unavailable
          ? "Prediction service unavailable. Please retry."
          : error.detail || error.message || "Invalid file or machine data.",
      );
    } finally {
      setBusy(false);
    }
  });
  document.querySelector("#export-batch-results").addEventListener("click", () => {
    if (batchResults) downloadCsv("machine-prediction-results.csv", batchResultsToCsv(batchResults));
  });
}

export function initDashboard() {
  setupForm();
  setupBatchPrediction();
  const updateHistory = setupHistory();
  window.addEventListener("storage", updateHistory);
  document.querySelector("#year").textContent = new Date().getFullYear();
  const githubUrl = import.meta.env?.VITE_GITHUB_URL;
  if (githubUrl) {
    const link = document.querySelector("#github-link");
    link.href = githubUrl;
    link.hidden = false;
    document.querySelector("#github-unset").hidden = true;
  }
  refreshHealth();
  window.setInterval(refreshHealth, 20000);
}
