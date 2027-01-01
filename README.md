# Smart Machine Failure Detection

This project contains the trained-model workflow, the AI4I dataset, a FastAPI prediction service, and a Three.js/Vite dashboard.

## Project layout

```text
backend/
  app.py                         FastAPI health and prediction endpoints
  machinefailurepredection.py    Existing feature engineering and model pipeline
  requirements.txt
  notebooks/
dataset/
  ai4i_predictive_maintenance.csv
frontend/
  index.html
  src/
  test/
  .env.example
.venv/                            Local Python environment (ignored by Git)
README.md
.gitignore
```

The notebook is retained under `backend/notebooks/`. The trained model is generated under `backend/artifacts/` on the first API startup and is ignored by Git.

## Run the backend (VS Code PowerShell terminal 1)

From the project root:

```powershell
py -3.13 -m venv --system-site-packages .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.app:app --reload --host 127.0.0.1 --port 8000
```

The first startup trains the existing Gradient Boosting pipeline from `dataset\ai4i_predictive_maintenance.csv` and saves its model artifact. Startup therefore takes longer the first time; later runs load the saved model. The API does not return a fabricated fallback if loading or training fails.

Use the already-installed Python 3.13 environment in this workspace; it has the approved scikit-learn native runtime. If the Python launcher does not list Python 3.13 on another machine, replace `3.13` with that machine's supported Python version.

## Run the frontend (VS Code PowerShell terminal 2)

```powershell
cd "C:\Users\nikhi\Downloads\Smart Machine Failure Prediction\frontend"
npm.cmd install
npm.cmd run dev
```

Open the Vite URL printed in the terminal (normally `http://127.0.0.1:5173`). The Vite proxy forwards `/api/health` and `/api/predict` to the FastAPI service on port 8000. Optional frontend settings are documented in [`frontend/.env.example`](./frontend/.env.example); copy it to `.env.local` to customize.

To run frontend tests and build:

```powershell
cd "C:\Users\nikhi\Downloads\Smart Machine Failure Prediction\frontend"
npm.cmd test
npm.cmd run build
```

## API contract and model decision

* `GET /health` reports service/model readiness.
* `POST /predict` accepts `type` (`L`, `M`, or `H`), `air_temperature_k`, `process_temperature_k`, `rotational_speed_rpm`, `torque_nm`, and `tool_wear_min`.
* The response contains `failure_score`, `flag`, and `threshold`. `failure_score` is the model's `predict_proba` output and is displayed as a model score, not a calibrated probability. The API's current explicit decision policy is score `>= 0.5`, matching the default binary classifier cutoff; it returns that threshold with the flag.
* API-side schema and range errors are returned as HTTP 422. The frontend shows the returned error and saves only successful backend predictions in local history.

The existing helper returns `failure_probability`, `risk_category`, and `recommendation`; `backend/app.py` adapts its model score to the dashboard's response shape. It leaves the existing model pipeline intact. CORS allows the local Vite development origins if direct API calls are configured.

Dataset attribution: AI4I 2020 Predictive Maintenance Dataset, UCI Machine Learning Repository.
