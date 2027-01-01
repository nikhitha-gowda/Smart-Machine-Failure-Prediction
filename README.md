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

The notebook is retained under `backend/notebooks/`. The trained model is stored under `backend/artifacts/` and must be included in Git for Vercel deployment; other generated artifacts are ignored.
The source dataset under `dataset/` is intentionally excluded from Git. If you need to train locally without the model artifact, place the AI4I CSV at `dataset/ai4i_predictive_maintenance.csv`.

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

Open the Vite URL printed in the terminal (normally `http://127.0.0.1:5173`). In development the frontend calls FastAPI directly at `http://127.0.0.1:8000`. Optional frontend settings are documented in [`frontend/.env.example`](./frontend/.env.example); copy it to `.env.local` to customize.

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

## Deploy frontend and API to Vercel

Deploy these as **two Vercel projects** from the same Git repository. The frontend is a Vite static site; the backend is a FastAPI Python application. A frontend-only Vercel project does not provide `/api/predict`, which causes the browser's 404.

1. Make sure `backend/artifacts/predictive_maintenance_model.joblib` is included in the repository. This trained artifact is required in Vercel; serverless startup does not retrain the model.
2. Import the repository as the **API project**. Set **Root Directory** to `backend` and use the Python/FastAPI framework preset. Vercel detects `app.py` and `requirements.txt`; endpoints are `/health` and `/predict` on the API project's domain. The model loads directly from `backend/artifacts/`.
3. Make the API deployment publicly accessible. Vercel SSO/deployment protection redirects browser requests and cannot be used as a public prediction API. Use a public production deployment URL, not a protected preview deployment URL.
4. Import the same repository as the **frontend project**. Set **Root Directory** to `frontend` and use Vite. `frontend/.env.production` sets `VITE_API_BASE_URL` to the backend URL supplied for this deployment. Change that value to the backend project's public production origin if it differs; alternatively set `VITE_API_BASE_URL` in Vercel's frontend environment variables. The value is read during the Vite build, so redeploy the frontend after changing it.
5. If the frontend uses a different domain, set `ALLOWED_ORIGINS` on the API project's Vercel environment variables to its exact origin (comma-separated, no trailing slash), for example `https://your-dashboard.vercel.app,http://localhost:5173`.
6. Redeploy both projects. Check `https://your-api.vercel.app/health` for `{"status":"ok","model_ready":true}`, then submit a prediction from the frontend.

For local development, leave `VITE_API_BASE_URL` unset: only Vite development mode falls back to `http://127.0.0.1:8000`. Production has no localhost fallback and requires a configured public API origin. The local API may train the model when the artifact is absent; the Vercel deployment instead requires the artifact to be committed so cold starts do not train.

Dataset attribution: AI4I 2020 Predictive Maintenance Dataset, UCI Machine Learning Repository.
