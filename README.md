# Smart Machine Failure Detection

This project contains the trained-model workflow, the AI4I dataset, a FastAPI prediction service, and a Three.js/Vite dashboard.

## Project layout

```text
backend/
  main.py                        FastAPI health and prediction endpoints
  machinefailurepredection.py    Existing feature engineering and model pipeline
  models/
    predictive_maintenance_model.joblib
  requirements.txt
  notebooks/
dataset/
  ai4i_predictive_maintenance.csv
frontend/
  index.html
  vite.config.js
  src/
  test/
  .env.example
.venv/                            Local Python environment (ignored by Git)
vercel.json                       Vercel frontend/backend service routing
README.md
.gitignore
```

The notebook is retained under `backend/notebooks/`. The trained model is stored at `backend/models/predictive_maintenance_model.joblib` and must be included in Git for Vercel deployment.
The source dataset under `dataset/` is intentionally excluded from Git. If you need to train locally without the model artifact, place the AI4I CSV at `dataset/ai4i_predictive_maintenance.csv`.

## Run the backend (VS Code PowerShell terminal 1)

From the project root:

```powershell
py -3.13 -m venv --system-site-packages .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

Then run the backend from VS Code PowerShell terminal 1:

```powershell
cd "C:\Users\nikhi\Downloads\Smart Machine Failure Prediction\backend"
..\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

The existing trained model is loaded from `backend\models\predictive_maintenance_model.joblib`. If the artifact is absent during local development, the API trains the existing Gradient Boosting pipeline from `dataset\ai4i_predictive_maintenance.csv`; the Vercel deployment requires the trained artifact and does not retrain during startup.

Use the already-installed Python 3.13 environment in this workspace; it has the approved scikit-learn native runtime. If the Python launcher does not list Python 3.13 on another machine, replace `3.13` with that machine's supported Python version.

## Run the frontend (VS Code PowerShell terminal 2)

```powershell
cd "C:\Users\nikhi\Downloads\Smart Machine Failure Prediction\frontend"
npm.cmd install
npm.cmd run dev
```

Open `http://127.0.0.1:5173`. The frontend calls the relative `/api` path; Vite proxies it to FastAPI on port 8000. Optional frontend settings are documented in [`frontend/.env.example`](./frontend/.env.example).

To run frontend tests and build:

```powershell
cd "C:\Users\nikhi\Downloads\Smart Machine Failure Prediction\frontend"
npm.cmd test
npm.cmd run build
```

Run the backend API tests from the project root in PowerShell:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py"
```

The tests load the committed trained model artifact; they do not train or replace it.

## API contract and model decision

* `GET /api/health` reports service/model readiness.
* `POST /api/predict` accepts `type` (`L`, `M`, or `H`), `air_temperature_k`, `process_temperature_k`, `rotational_speed_rpm`, `torque_nm`, and `tool_wear_min`.
* `POST /api/predict-csv` accepts UTF-8 data with `Content-Type: text/csv`. Its header must contain exactly `type`, `air_temperature_k`, `process_temperature_k`, `rotational_speed_rpm`, `torque_nm`, and `tool_wear_min`, in any order. It accepts up to 500 readings and 256 KB. Every row is validated before inference; a single invalid row rejects the complete file with HTTP 422. Oversized files return HTTP 413 and other content types return HTTP 415. Uploads are processed in memory and are not stored.
* The response contains `failure_score`, `flag`, and `threshold`. `failure_score` is the model's `predict_proba` output and is displayed as a model score, not a calibrated probability. The API's current explicit decision policy is score `>= 0.5`, matching the default binary classifier cutoff; it returns that threshold with the flag.
* API-side schema and range errors are returned as HTTP 422. The frontend shows the returned error and saves only successful backend predictions in local history.

The existing helper returns `failure_probability`, `risk_category`, and `recommendation`; `backend/main.py` adapts its model score to the dashboard's response shape. It leaves the existing model pipeline intact.

The batch CSV template is available in the dashboard. Its schema and value checks establish that the submitted data has the expected shape and ranges; they cannot prove that plausible readings originated from a real machine.

## Deploy frontend and API together on Vercel

The root [`vercel.json`](./vercel.json) declares Vercel Services: the frontend is the Vite service and the backend is the FastAPI service. `/api/*` is rewritten to the backend first; all other paths go to the frontend. Both services share the same origin, so browser CORS configuration is not needed for dashboard requests.

Import the repository into Vercel with the **project root set to the repository root** so it can read `vercel.json`, `frontend/`, and `backend/`. Confirm the project has Vercel Services enabled, then deploy. Keep the model file committed; the dataset is excluded from Git.

Dataset attribution: AI4I 2020 Predictive Maintenance Dataset, UCI Machine Learning Repository.
