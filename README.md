# QuickBite Voice of Customer

QuickBite is a React dashboard backed by a FastAPI service. The backend accepts
customer-feedback CSV files, validates the rows, classifies non-empty comments
in batches, stores results in SQLite, and provides analytics APIs to the
frontend.

## Run locally

Use two terminals.

### Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Add a provider key to backend/.env; never put it in frontend configuration.
python -m uvicorn app.main:app --reload --port 8000
```

### Frontend

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open the frontend URL printed by Vite (normally `http://127.0.0.1:5173`) or the
backend API documentation at `http://127.0.0.1:8000/docs`. The frontend API
address is configured with `VITE_API_URL`; provider keys belong only in the
backend environment.

## User flow

1. Upload `backend/data/customer_feedback.csv` from **Upload & analyse**.
2. Confirm the row counts and start analysis.
3. Wait for the run status to become `completed`.
4. Review the dashboard, themes, comments, and executive summary.

The supplied file has 200 records, including 5 empty comments. Empty comments
are counted but not sent for classification. Classification is cached by
feedback ID and comment content so unchanged comments can reuse prior results.

## API and implementation

All success responses use a `data` field; errors use an `error` field. The
backend API contract and database behavior are documented in
[`backend/README.md`](./backend/README.md). Gemini is the preferred AI provider
and Groq is the fallback when configured. Without a provider key, the API
reports an analysis error instead of returning invented classifications.

Run backend tests from the `backend` directory:

```powershell
python -m pytest -q
```
