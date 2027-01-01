# Smart Machine Failure Detection

Industrial machine failure scoring using the existing scikit-learn training pipeline, a FastAPI backend, and a Three.js/Vite dashboard.

**Stack:** Python, FastAPI, scikit-learn, JavaScript, Vite, Three.js, HTML, and CSS.

## Project layout

```text
backend/
  main.py
  machinefailurepredection.py
  requirements.txt
  models/
    predictive_maintenance_model.joblib
  notebooks/
dataset/                            local-only AI4I CSV (Git-ignored)
frontend/
  index.html
  src/
  test/
  vite.config.js
vercel.json                         frontend/backend Services routing
.gitignore
.venv/                              local Python environment (Git-ignored)
```

The trained model is stored at `backend/models/predictive_maintenance_model.joblib` and included in Git for deployment. The dataset is intentionally Git-ignored. To train locally when the model file is absent, place `ai4i_predictive_maintenance.csv` in `dataset/`.

## Run locally (VS Code PowerShell)

Create the Python environment once, from the project root:

```powershell
py -3.13 -m venv --system-site-packages .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

**Terminal 1 — backend**

```powershell
Set-Location "C:\Users\nikhi\Downloads\Smart Machine Failure Prediction\backend"
..\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — frontend**

```powershell
Set-Location "C:\Users\nikhi\Downloads\Smart Machine Failure Prediction\frontend"
npm.cmd install
npm.cmd run dev
```

Open the Vite URL (normally `http://127.0.0.1:5173`). The Vite `/api` proxy forwards requests to FastAPI on port 8000. Both local and deployed frontend code use the same relative API paths.

Run frontend validation and build:

```powershell
Set-Location "C:\Users\nikhi\Downloads\Smart Machine Failure Prediction\frontend"
npm.cmd test
npm.cmd run build
```

## API

* `GET /api/health` reports whether the trained model is ready.
* `POST /api/predict` accepts `type` (`L`, `M`, or `H`), `air_temperature_k`, `process_temperature_k`, `rotational_speed_rpm`, `torque_nm`, and `tool_wear_min`.
* The response contains `failure_score`, `flag`, and `threshold`. The score is the model's `predict_proba` output, not a calibrated probability. The backend decision policy is score `>= 0.5`.
* Invalid fields and sensor ranges return HTTP 422.

## Deploy as one Vercel project

Vercel Services is in beta. Import the **project root** as one Vercel project; do not set `frontend/` or `backend/` as the project root. The root [`vercel.json`](./vercel.json) builds the Vite frontend and FastAPI backend as separate services on one deployment origin, routing `/api/*` to FastAPI and other paths to Vite.

Make sure `backend/models/predictive_maintenance_model.joblib` is committed. Vercel loads that artifact and does not retrain during a serverless start. The model was saved with scikit-learn 1.7.2, which is pinned in `backend/requirements.txt`; the Python 3.13 runtime is selected by `backend/.python-version`.

After pushing the changes, redeploy from Vercel and verify:

```text
https://YOUR-PROJECT.vercel.app/api/health
https://YOUR-PROJECT.vercel.app/api/predict
```

The API and frontend share one origin, so browser CORS configuration and `VITE_API_BASE_URL` are not needed. For Vercel's local Services emulation, run `vercel dev` from the project root.

To configure the optional About-section source link, copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_GITHUB_URL` to your repository URL. Do not put credentials in frontend environment variables.

Dataset attribution: [AI4I 2020 Predictive Maintenance Dataset](https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset), UCI Machine Learning Repository.
