export const EXAMPLE_READINGS = Object.freeze({
  type: "M",
  air_temperature_k: 300,
  process_temperature_k: 310,
  rotational_speed_rpm: 1500,
  torque_nm: 40,
  tool_wear_min: 100,
});

const numericFields = {
  air_temperature_k: { label: "Air temperature", min: 250, max: 350 },
  process_temperature_k: { label: "Process temperature", min: 250, max: 400 },
  rotational_speed_rpm: { label: "Rotational speed", min: 1, max: 10000 },
  torque_nm: { label: "Torque", min: 0, max: 200 },
  tool_wear_min: { label: "Tool wear", min: 0, max: 1000 },
};

export function validateReadings(value) {
  const errors = {};
  if (!value || !["L", "M", "H"].includes(value.type)) {
    errors.type = "Choose machine type L, M, or H.";
  }

  for (const [field, rules] of Object.entries(numericFields)) {
    const number = Number(value?.[field]);
    if (value?.[field] === "" || value?.[field] == null || !Number.isFinite(number)) {
      errors[field] = `${rules.label} must be a number.`;
    } else if (number < rules.min || number > rules.max) {
      errors[field] = `${rules.label} must be between ${rules.min} and ${rules.max}.`;
    }
  }

  if (
    !errors.air_temperature_k &&
    !errors.process_temperature_k &&
    Number(value.process_temperature_k) <= Number(value.air_temperature_k)
  ) {
    errors.process_temperature_k = "Process temperature must be higher than air temperature.";
  }

  if (Object.keys(errors).length) return { valid: false, errors };

  return {
    valid: true,
    errors: {},
    value: {
      type: value.type,
      air_temperature_k: Number(value.air_temperature_k),
      process_temperature_k: Number(value.process_temperature_k),
      rotational_speed_rpm: Number(value.rotational_speed_rpm),
      torque_nm: Number(value.torque_nm),
      tool_wear_min: Number(value.tool_wear_min),
    },
  };
}

export function validatePredictionResponse(data) {
  if (
    !data ||
    typeof data !== "object" ||
    !Number.isFinite(data.failure_score) ||
    data.failure_score < 0 ||
    data.failure_score > 1 ||
    typeof data.flag !== "boolean" ||
    !Number.isFinite(data.threshold) ||
    data.threshold < 0 ||
    data.threshold > 1
  ) {
    throw new Error("The backend returned an unexpected response. Expected failure_score, flag, and threshold.");
  }
  return {
    failure_score: data.failure_score,
    flag: data.flag,
    threshold: data.threshold,
  };
}
