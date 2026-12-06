# QuickBite Voice of Customer

QuickBite is a React dashboard backed by a FastAPI service. The backend owns
CSV storage, AI classification, caching, and analytics; the frontend reads and
updates that data only through the `/api` endpoints.

## Run locally

Start the backend in one terminal:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Add GEMINI_API_KEY or GROQ_API_KEY to backend/.env to enable AI analysis.
python -m uvicorn app.main:app --reload
```

Start the frontend in another terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`). The frontend defaults to
the backend at `http://localhost:8000`; set `VITE_API_URL` in
`frontend/.env.local` to override it.

Use the **Data** page to upload a CSV and start analysis. Dashboard, Themes,
Explorer, and Executive Summary read their results from the backend API.
Analysis requires a configured AI provider key; without one, the backend
reports the analysis failure instead of inventing classifications.

## Validate

```powershell
cd backend
python -m pytest
```

```powershell
cd frontend
npm ci
npm run build
```
