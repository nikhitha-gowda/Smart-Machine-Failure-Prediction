from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field

from backend.machinefailurepredection import (
    engineer_features,
    load_dataset,
    prepare_training_data,
    predict_failure,
    save_model,
    tune_gradient_boosting,
)

LOGGER = logging.getLogger(__name__)
PROJECT_ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = PROJECT_ROOT / "dataset" / "ai4i_predictive_maintenance.csv"
MODEL_PATH = Path(__file__).resolve().parent / "artifacts" / "predictive_maintenance_model.joblib"
DECISION_THRESHOLD = 0.5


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
    dataset = load_dataset(DATA_PATH)
    feature_frame = engineer_features(dataset)
    feature_columns = feature_frame.drop(columns=["Machine failure"]).columns

    if MODEL_PATH.exists():
        model = joblib.load(MODEL_PATH)
        if getattr(model, "n_features_in_", None) != len(feature_columns):
            raise ValueError(
                f"Model at {MODEL_PATH} has an unexpected feature count. "
                "Remove the stale artifact and restart to retrain."
            )
        LOGGER.info("Loaded trained model from %s", MODEL_PATH)
        return model, feature_columns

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

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.get("/health")
def health(request: Request) -> dict[str, str | bool]:
    return {"status": "ok", "model_ready": hasattr(request.app.state, "model")}


@app.post("/predict", response_model=PredictionOutput)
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
