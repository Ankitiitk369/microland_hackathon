# QuickBite data and AI backend

Python/FastAPI service for CSV ingestion, batched sentiment/theme
classification, SQLite-backed classification caching, progress reporting, and
the agreed API contract. The React frontend in `../frontend` consumes these
endpoints; the backend remains the source of truth for feedback and analysis.

## Run locally

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Add GEMINI_API_KEY and/or GROQ_API_KEY to .env
uvicorn app.main:app --reload
```

Gemini is tried first; Groq is used as fallback when configured. API keys stay
on the server. Without a configured key, analysis fails visibly and no
classification is fabricated. Batches default to 15 comments, with bounded
retries for provider errors or invalid JSON.

The SQLite database defaults to `backend/quickbite.db`; override it with
`QUICKBITE_DB_PATH`. CSV uploads are limited to 10 MB. The backend preserves
all records (including empty comments for counts) and excludes blank comments
from classification.

## API contract

All responses use `{"data": ..., "error": null}` on success and
`{"data": null, "error": {"code": ..., "message": ..., "details": ...}}` on
request errors.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/upload` | Multipart `file` CSV upload. Returns total, valid, empty, and cached counts. |
| POST | `/api/analyze` | Starts a background run; returns its ID and initial progress (HTTP 202). |
| GET | `/api/analysis/status?run_id=...` | Latest or selected run: status, total, processed, cached, pending, and error. |
| GET | `/api/dashboard` | KPIs and rating, sentiment, month, city, and channel distributions. Supports `date_from`, `date_to`, `city`, `channel`, `sentiment`, `theme`. |
| GET | `/api/themes` | Canonical theme counts, sentiment split, and percentage. |
| GET | `/api/themes/{theme}/comments` | Paginated comments for one theme. |
| GET | `/api/comments` | Paginated, filterable valid comments. |
| GET | `/api/comments/mismatches` | Five-star comments classified as negative. |
| POST | `/api/summary/generate` | Uses computed backend statistics and comments to request an executive summary. |
| GET | `/api/health` | Health check. |

Dates in CSV must be ISO `YYYY-MM-DD`; rating is an integer 1–5. Duplicate
feedback IDs, malformed dates, missing required columns, and invalid ratings
reject the upload without replacing the current dataset.

## Dataset and caching

`feedback` stores the current upload. `classifications` is a persistent cache
keyed by `(feedback_id, content_hash)`, so identical comments reuse prior
results across uploads; changed content requires a fresh classification.
`analysis_runs` stores progress and errors. Successful batches are committed
independently, so a failed run preserves completed work for retry.

Themes are normalized to the canonical taxonomy in `app/ai.py`. The
classification prompt explicitly supports Hinglish and the API's mismatch
endpoint flags a five-star rating with negative sentiment.

## Validate

```powershell
python -m pytest
```

The tests use a deterministic fake classifier to verify the complete
195-comment pipeline and cache behavior. They do not claim real AI
classifications. To analyze the supplied CSV, upload `data/customer_feedback.csv`
with `/api/upload`, then call `/api/analyze` after configuring a provider key.
