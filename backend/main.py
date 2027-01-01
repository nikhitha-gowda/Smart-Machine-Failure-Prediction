from __future__ import annotations

import csv
import io
import logging
import math
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, ValidationError

if __package__:
    from .machinefailurepredection import (
        engineer_features,
        load_dataset,
        prepare_training_data,
        predict_failure,
        save_model,
        tune_gradient_boosting,
    )
else:
    from machinefailurepredection import (
        engineer_features,
        load_dataset,
        prepare_training_data,
        predict_failure,
        save_model,
        tune_gradient_boosting,
    )

LOGGER = logging.getLogger(__name__)
BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent if BACKEND_DIR.name == "backend" else BACKEND_DIR
DATA_PATH = PROJECT_ROOT / "dataset" / "ai4i_predictive_maintenance.csv"
MODEL_PATH = BACKEND_DIR / "models" / "predictive_maintenance_model.joblib"
DECISION_THRESHOLD = 0.5
MAX_CSV_BYTES = 256 * 1024
MAX_CSV_ROWS = 500
CSV_FIELDS = (
    "type",
    "air_temperature_k",
    "process_temperature_k",
    "rotational_speed_rpm",
    "torque_nm",
    "tool_wear_min",
)
CSV_FIELD_LABELS = {
    "type": ("Machine type", "must be L, M, or H."),
    "air_temperature_k": ("Air temperature", "must be between 250 and 350 K."),
    "process_temperature_k": ("Process temperature", "must be between 250 and 400 K."),
    "rotational_speed_rpm": (
        "Rotational speed",
        "must be greater than 0 and at most 10,000 RPM.",
    ),
    "torque_nm": ("Torque", "must be between 0 and 200 Nm."),
    "tool_wear_min": ("Tool wear", "must be between 0 and 1,000 minutes."),
}


class PredictionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["L", "M", "H"]
    air_temperature_k: float = Field(ge=250, le=350)
    process_temperature_k: float = Field(ge=250, le=400)
    rotational_speed_rpm: float = Field(gt=0, le=10000)
    torque_nm: float = Field(ge=0, le=200)
    tool_wear_min: float = Field(ge=0, le=1000)


class PredictionOutput(BaseModel):
    failure_score: float = Field(ge=0, le=1)
    flag: bool
    threshold: float = Field(ge=0, le=1)


def load_or_train_model() -> tuple[object, pd.Index]:
    if MODEL_PATH.exists():
        model = joblib.load(MODEL_PATH)
        if getattr(model, "n_features_in_", None) is None:
            raise ValueError(f"Model at {MODEL_PATH} does not expose a feature count.")
        if getattr(model, "feature_names_in_", None) is not None:
            feature_columns = pd.Index(model.feature_names_in_)
        else:
            dataset = load_dataset(DATA_PATH)
            feature_frame = engineer_features(dataset)
            feature_columns = feature_frame.drop(columns=["Machine failure"]).columns
        if model.n_features_in_ != len(feature_columns):
            raise ValueError(
                f"Model at {MODEL_PATH} has an unexpected feature count. "
                "Remove the stale artifact and restart to retrain."
            )
        LOGGER.info("Loaded trained model from %s", MODEL_PATH)
        return model, feature_columns

    if os.getenv("VERCEL") == "1":
        raise FileNotFoundError(
            f"Trained model artifact is missing at {MODEL_PATH}. "
            "Include backend/models/predictive_maintenance_model.joblib in the deployment."
        )

    dataset = load_dataset(DATA_PATH)
    feature_frame = engineer_features(dataset)
    feature_columns = feature_frame.drop(columns=["Machine failure"]).columns

    LOGGER.info("No trained model artifact found; training Gradient Boosting from %s", DATA_PATH)
    _, _, X_train, _, y_train, _ = prepare_training_data(feature_frame)
    model = tune_gradient_boosting(X_train, y_train)
    save_model(model, MODEL_PATH)
    return model, feature_columns


@asynccontextmanager
async def lifespan(app: FastAPI):
    model, feature_columns = load_or_train_model()
    app.state.model = model
    app.state.feature_columns = feature_columns
    LOGGER.info("Prediction model is ready")
    yield


app = FastAPI(
    title="Smart Machine Failure Detection API",
    description="Model-backed prediction API for the AI4I predictive maintenance project.",
    version="1.0.0",
    lifespan=lifespan,
)

origins = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,https://smart-machine-failure-prediction.vercel.app",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health", include_in_schema=False)
@app.get("/api/health")
def health(request: Request) -> dict[str, str | bool]:
    return {"status": "ok", "model_ready": hasattr(request.app.state, "model")}


@app.post("/predict", response_model=PredictionOutput, include_in_schema=False)
@app.post("/api/predict", response_model=PredictionOutput)
def predict(payload: PredictionInput, request: Request) -> PredictionOutput:
    if payload.process_temperature_k <= payload.air_temperature_k:
        raise HTTPException(
            status_code=422,
            detail="process_temperature_k must be higher than air_temperature_k",
        )

    try:
        prediction = predict_failure(
            model=request.app.state.model,
            feature_columns=request.app.state.feature_columns,
            machine_type=payload.type,
            air_temp=payload.air_temperature_k,
            process_temp=payload.process_temperature_k,
            rotational_speed=payload.rotational_speed_rpm,
            torque=payload.torque_nm,
            tool_wear=payload.tool_wear_min,
        )
    except (ValueError, KeyError) as error:
        LOGGER.exception("Prediction input could not be processed")
        raise HTTPException(status_code=422, detail=str(error)) from error

    score = float(prediction["failure_probability"])
    return PredictionOutput(
        failure_score=score,
        flag=score >= DECISION_THRESHOLD,
        threshold=DECISION_THRESHOLD,
    )


def csv_error(line_number: int, field: str, message: str) -> HTTPException:
    return HTTPException(
        status_code=422,
        detail=f"Line {line_number}: {field}: {message}",
    )


def validate_csv_row(values: list[str], field_indexes: dict[str, int], line_number: int) -> PredictionInput:
    if len(values) != len(CSV_FIELDS):
        raise csv_error(line_number, "row", "Each reading must contain exactly six values.")

    raw = {field: values[field_indexes[field]] for field in CSV_FIELDS}
    for field in CSV_FIELDS[1:]:
        try:
            number = float(raw[field])
        except ValueError as error:
            label, _ = CSV_FIELD_LABELS[field]
            raise csv_error(line_number, field, f"{label} must be a valid number.") from error
        if not math.isfinite(number):
            label, _ = CSV_FIELD_LABELS[field]
            raise csv_error(line_number, field, f"{label} must be a finite number.")
        raw[field] = number

    try:
        reading = PredictionInput.model_validate(raw)
    except ValidationError as error:
        field = str(error.errors()[0]["loc"][0])
        label, message = CSV_FIELD_LABELS.get(field, (field, "is invalid."))
        raise csv_error(line_number, field, f"{label} {message}") from error

    if reading.process_temperature_k <= reading.air_temperature_k:
        raise csv_error(
            line_number,
            "process_temperature_k",
            "Process temperature must exceed air temperature.",
        )
    return reading


@app.post("/api/predict-csv")
async def predict_csv(request: Request) -> dict[str, object]:
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if content_type != "text/csv":
        raise HTTPException(status_code=415, detail="Content-Type must be text/csv.")

    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > MAX_CSV_BYTES:
            raise HTTPException(status_code=413, detail="CSV files must be 256 KB or smaller.")
        content.extend(chunk)

    if not content:
        raise HTTPException(status_code=422, detail="Invalid file or machine data.")
    try:
        text = bytes(content).decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise HTTPException(status_code=422, detail="Invalid file or machine data. Use UTF-8 CSV.") from error

    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    try:
        headers = next(reader, None)
        if headers is None:
            raise HTTPException(status_code=422, detail="Invalid file or machine data.")

        seen_headers: set[str] = set()
        duplicate_headers: set[str] = set()
        for field in headers:
            if field in seen_headers:
                duplicate_headers.add(field)
            seen_headers.add(field)
        duplicates = sorted(duplicate_headers)
        if duplicates:
            raise HTTPException(
                status_code=422,
                detail=f"Duplicate CSV columns detected: {', '.join(duplicates)}.",
            )
        unexpected = [field for field in headers if field not in CSV_FIELDS]
        if unexpected:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Invalid file or machine data. Unrelated CSV columns detected. "
                    "Download the machine readings template."
                ),
            )
        missing = [field for field in CSV_FIELDS if field not in headers]
        if missing:
            raise HTTPException(
                status_code=422,
                detail=f"Missing CSV columns: {', '.join(missing)}.",
            )

        field_indexes = {field: headers.index(field) for field in CSV_FIELDS}
        readings: list[tuple[int, PredictionInput]] = []
        for values in reader:
            line_number = reader.line_num
            if len(readings) >= MAX_CSV_ROWS:
                raise HTTPException(
                    status_code=422,
                    detail=f"CSV files may contain no more than {MAX_CSV_ROWS} readings.",
                )
            if not values:
                raise csv_error(line_number, "row", "Blank rows are not allowed.")
            readings.append((line_number, validate_csv_row(values, field_indexes, line_number)))
    except csv.Error as error:
        raise HTTPException(
            status_code=422,
            detail=f"Line {reader.line_num}: CSV is malformed.",
        ) from error

    if not readings:
        raise HTTPException(status_code=422, detail="CSV must contain at least one machine reading.")

    results: list[dict[str, object]] = []
    for line_number, reading in readings:
        try:
            prediction = predict_failure(
                model=request.app.state.model,
                feature_columns=request.app.state.feature_columns,
                machine_type=reading.type,
                air_temp=reading.air_temperature_k,
                process_temp=reading.process_temperature_k,
                rotational_speed=reading.rotational_speed_rpm,
                torque=reading.torque_nm,
                tool_wear=reading.tool_wear_min,
            )
        except (ValueError, KeyError) as error:
            LOGGER.exception("CSV prediction could not be processed")
            raise HTTPException(
                status_code=422,
                detail=f"Line {line_number}: Prediction input could not be processed.",
            ) from error

        score = float(prediction["failure_probability"])
        results.append(
            {
                "row_number": line_number,
                "readings": reading.model_dump(),
                "failure_score": score,
                "flag": score >= DECISION_THRESHOLD,
                "threshold": DECISION_THRESHOLD,
            }
        )

    flagged_count = sum(1 for result in results if result["flag"])
    return {
        "total_machines": len(results),
        "failures_flagged": flagged_count,
        "not_flagged": len(results) - flagged_count,
        "results": results,
    }
