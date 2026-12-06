"""FastAPI routes and backend-calculated analytics for the QuickBite frontend."""

import csv
import io
import logging
import os
import threading
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import date
from typing import Any

from dotenv import load_dotenv
from fastapi import BackgroundTasks, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, sessionmaker

from .ai import generate_summary
from .analysis import (
    CSVValidationError,
    feedback_statement,
    import_feedback,
    run_analysis,
    start_analysis,
    validate_csv_rows,
)
from .database import AnalysisRun, Classification, Feedback, build_database

load_dotenv()
logger = logging.getLogger(__name__)
MAX_UPLOAD_BYTES = 10 * 1024 * 1024


def _ok(data: Any):
    """Keep successful payloads consistent across every endpoint."""
    return {"data": data, "error": None}


def _serialize_feedback(feedback: Feedback, classification: Classification | None) -> dict[str, Any]:
    return {
        "feedback_id": feedback.feedback_id,
        "date": feedback.feedback_date.isoformat(),
        "city": feedback.city,
        "channel": feedback.channel,
        "rating": feedback.rating,
        "comment": feedback.comment,
        "sentiment": classification.sentiment if classification else None,
        "theme": classification.theme if classification else None,
        "classified_at": classification.classified_at.isoformat() if classification else None,
    }


def _run_payload(run: AnalysisRun) -> dict[str, Any]:
    return {
        "run_id": run.run_id,
        "status": run.status,
        "total_records": run.total_records,
        "valid_comments": run.valid_count,
        "empty_comments": run.empty_count,
        "processed": run.processed_count + run.cached_count,
        "newly_classified": run.processed_count,
        "cached": run.cached_count,
        "pending": run.pending_count,
        "error": run.error_message,
        "updated_at": run.updated_at.isoformat(),
    }


def _filter_values(
    db: Session,
    date_from: date | None,
    date_to: date | None,
    city: str | None,
    channel: str | None,
    sentiment: str | None,
    theme: str | None,
):
    statement = feedback_statement(
        date_from=date_from,
        date_to=date_to,
        city=city,
        channel=channel,
        sentiment=sentiment,
        theme=theme,
    )
    return db.execute(statement).all()


def _theme_breakdown(db: Session) -> list[dict[str, Any]]:
    """Aggregate only classifications belonging to the currently uploaded content."""
    statement = (
        select(Classification.theme, Classification.sentiment, func.count())
        .join(
            Feedback,
            and_(
                Feedback.feedback_id == Classification.feedback_id,
                Feedback.content_hash == Classification.content_hash,
            ),
        )
        .group_by(Classification.theme, Classification.sentiment)
        .order_by(Classification.theme)
    )
    grouped: dict[str, dict[str, Any]] = {}
    for theme_name, sentiment_name, count in db.execute(statement):
        item = grouped.setdefault(
            theme_name, {"theme": theme_name, "count": 0, "positive": 0, "negative": 0, "mixed": 0}
        )
        item["count"] += count
        item[sentiment_name] = count
    total = sum(item["count"] for item in grouped.values())
    for item in grouped.values():
        item["percentage"] = round(item["count"] * 100 / total, 2) if total else 0
    return sorted(grouped.values(), key=lambda item: (-item["count"], item["theme"]))


def _dashboard_data(rows) -> dict[str, Any]:
    """Calculate dashboard figures from filtered rows; unclassified rows add no sentiment."""
    total_feedback = len(rows)
    valid_rows = [(feedback, classification) for feedback, classification in rows if feedback.comment.strip()]
    sentiments = {"positive": 0, "negative": 0, "mixed": 0}
    ratings: dict[str, int] = {str(rating): 0 for rating in range(1, 6)}
    monthly: dict[str, int] = defaultdict(int)
    by_city: dict[str, dict[str, int]] = {}
    by_channel: dict[str, dict[str, int]] = {}
    analysed_ratings: list[int] = []
    analysed = 0
    for feedback, classification in valid_rows:
        ratings[str(feedback.rating)] += 1
        monthly[feedback.feedback_date.strftime("%Y-%m")] += 1
        if classification:
            analysed += 1
            sentiments[classification.sentiment] += 1
            analysed_ratings.append(feedback.rating)
        for collection, key in ((by_city, feedback.city), (by_channel, feedback.channel)):
            counts = collection.setdefault(
                key, {"positive": 0, "negative": 0, "mixed": 0, "total": 0}
            )
            if classification:
                counts[classification.sentiment] += 1
                counts["total"] += 1
    for collection in (by_city, by_channel):
        for item in collection.values():
            item["total"] = sum(item[sentiment] for sentiment in sentiments)
    return {
        "total_feedback": total_feedback,
        "valid_comments": len(valid_rows),
        "empty_comments": total_feedback - len(valid_rows),
        "analysed_comments": analysed,
        "average_rating": round(sum(analysed_ratings) / len(analysed_ratings), 2)
        if analysed_ratings
        else None,
        "sentiment_distribution": sentiments,
        "rating_distribution": ratings,
        "monthly_trend": [{"month": key, "count": monthly[key]} for key in sorted(monthly)],
        "city_sentiment": [{"city": key, **by_city[key]} for key in sorted(by_city)],
        "channel_sentiment": [{"channel": key, **by_channel[key]} for key in sorted(by_channel)],
    }


def create_app(database_url: str | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Keep database resources scoped to the app so tests can supply isolated databases.
        engine, factory = build_database(database_url)
        app.state.engine = engine
        app.state.session_factory = factory
        yield
        engine.dispose()

    app = FastAPI(title="QuickBite Data & AI API", version="1.0.0", lifespan=lifespan)
    app.state.analysis_start_lock = threading.Lock()
    allowed_origins = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if origin.strip()
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(HTTPException)
    async def http_error_handler(request: Request, exc: HTTPException):
        detail = exc.detail
        message = detail if isinstance(detail, str) else "Request validation failed."
        return JSONResponse(
            status_code=exc.status_code,
            content={"data": None, "error": {"code": exc.status_code, "message": message, "details": detail}},
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def request_validation_error_handler(request: Request, exc: RequestValidationError):
        return JSONResponse(
            status_code=422,
            content={
                "data": None,
                "error": {
                    "code": 422,
                    "message": "Request validation failed.",
                    "details": jsonable_encoder(exc.errors()),
                },
            },
        )

    @app.exception_handler(Exception)
    async def unexpected_error_handler(request: Request, exc: Exception):
        logger.exception("Unhandled API error")
        return JSONResponse(
            status_code=500,
            content={"data": None, "error": {"code": 500, "message": "Internal server error."}},
        )

    def session_for(request: Request) -> Session:
        return request.app.state.session_factory()

    @app.get("/api/health")
    def health():
        """Report API availability without exposing provider configuration."""
        return _ok({"status": "ok"})

    @app.post("/api/upload")
    async def upload_csv(request: Request, file: UploadFile = File(...)):
        """Validate the complete CSV before atomically replacing the active feedback set."""
        contents = await file.read(MAX_UPLOAD_BYTES + 1)
        if len(contents) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="CSV exceeds the 10 MB upload limit.")
        try:
            text = contents.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise HTTPException(status_code=422, detail="CSV must be UTF-8 encoded.") from exc
        try:
            reader = csv.DictReader(io.StringIO(text, newline=""))
            rows = validate_csv_rows(list(reader), reader.fieldnames)
        except CSVValidationError as exc:
            raise HTTPException(status_code=422, detail=exc.errors) from exc
        db = session_for(request)
        try:
            # Serialize upload and analysis startup so an active run cannot change datasets.
            with request.app.state.analysis_start_lock:
                active = db.scalar(
                    select(AnalysisRun)
                    .where(AnalysisRun.status.in_(("queued", "running")))
                    .limit(1)
                )
                if active:
                    raise HTTPException(
                        status_code=409,
                        detail="Cannot replace the dataset while analysis is running.",
                    )
                counts = import_feedback(db, rows)
                db.commit()
            cached_count = sum(
                1
                for row in rows
                if row["comment"].strip()
                and db.get(Classification, (row["feedback_id"], row["content_hash"])) is not None
            )
            return _ok({**counts, "cached_classifications": cached_count})
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    @app.post("/api/analyze", status_code=202)
    def analyze(background_tasks: BackgroundTasks, request: Request):
        """Queue background processing and return an ID the client can poll for progress."""
        db = session_for(request)
        try:
            with request.app.state.analysis_start_lock:
                try:
                    run = start_analysis(db)
                except RuntimeError as exc:
                    status_code = 409 if "already" in str(exc) else 400
                    raise HTTPException(status_code=status_code, detail=str(exc)) from exc
            background_tasks.add_task(run_analysis, request.app.state.session_factory, run.run_id)
            return _ok(_run_payload(run))
        finally:
            db.close()

    @app.get("/api/analysis/status")
    def analysis_status(request: Request, run_id: str | None = None):
        db = session_for(request)
        try:
            if run_id:
                run = db.get(AnalysisRun, run_id)
            else:
                run = db.scalar(select(AnalysisRun).order_by(AnalysisRun.created_at.desc()).limit(1))
            if run is None:
                raise HTTPException(status_code=404, detail="No analysis run was found.")
            return _ok(_run_payload(run))
        finally:
            db.close()

    @app.get("/api/dashboard")
    def dashboard(
        request: Request,
        date_from: date | None = None,
        date_to: date | None = None,
        city: str | None = None,
        channel: str | None = None,
        sentiment: str | None = None,
        theme: str | None = None,
    ):
        """Apply one shared filter set before calculating every KPI and chart series."""
        if date_from and date_to and date_from > date_to:
            raise HTTPException(status_code=422, detail="date_from must not be after date_to.")
        db = session_for(request)
        try:
            rows = _filter_values(db, date_from, date_to, city, channel, sentiment, theme)
            return _ok(_dashboard_data(rows))
        finally:
            db.close()

    @app.get("/api/themes")
    def themes(request: Request):
        db = session_for(request)
        try:
            return _ok({"items": _theme_breakdown(db)})
        finally:
            db.close()

    @app.get("/api/themes/{theme}/comments")
    def theme_comments(
        theme: str,
        request: Request,
        limit: int = Query(default=200, ge=1, le=500),
        offset: int = Query(default=0, ge=0),
    ):
        db = session_for(request)
        try:
            rows = db.execute(feedback_statement(theme=theme)).all()
            items = [
                _serialize_feedback(feedback, classification)
                for feedback, classification in rows
                if classification is not None
            ]
            return _ok({"items": items[offset : offset + limit], "total": len(items)})
        finally:
            db.close()

    @app.get("/api/comments")
    def comments(
        request: Request,
        sentiment: str | None = None,
        theme: str | None = None,
        city: str | None = None,
        channel: str | None = None,
        rating: int | None = Query(default=None, ge=1, le=5),
        date_from: date | None = None,
        date_to: date | None = None,
        limit: int = Query(default=200, ge=1, le=500),
        offset: int = Query(default=0, ge=0),
    ):
        if date_from and date_to and date_from > date_to:
            raise HTTPException(status_code=422, detail="date_from must not be after date_to.")
        db = session_for(request)
        try:
            statement = feedback_statement(
                date_from=date_from,
                date_to=date_to,
                city=city,
                channel=channel,
                sentiment=sentiment,
                theme=theme,
            )
            if rating:
                statement = statement.where(Feedback.rating == rating)
            statement = statement.order_by(Feedback.feedback_date, Feedback.feedback_id)
            rows = db.execute(statement).all()
            items = [
                _serialize_feedback(feedback, classification)
                for feedback, classification in rows
                if feedback.comment.strip()
            ]
            return _ok({"items": items[offset : offset + limit], "total": len(items)})
        finally:
            db.close()

    @app.get("/api/comments/mismatches")
    def mismatches(request: Request):
        db = session_for(request)
        try:
            rows = db.execute(
                feedback_statement(sentiment="negative").where(Feedback.rating == 5)
            ).all()
            return _ok({"items": [_serialize_feedback(feedback, classification) for feedback, classification in rows]})
        finally:
            db.close()

    @app.post("/api/summary/generate")
    def summary(request: Request):
        """Supply computed counts and samples to AI; the model writes narrative, not metrics."""
        db = session_for(request)
        try:
            all_rows = db.execute(feedback_statement()).all()
            statistics = _dashboard_data(all_rows)
            if not statistics["analysed_comments"]:
                raise HTTPException(status_code=409, detail="Analyse feedback before generating a summary.")
            themes_data = _theme_breakdown(db)
            representative = []
            for item in themes_data[:3]:
                theme_rows = db.execute(feedback_statement(theme=item["theme"])).all()
                samples = [
                    feedback.comment
                    for feedback, classification in theme_rows
                    if classification is not None
                ][:2]
                representative.append(
                    {
                        "theme": item["theme"],
                        "count": item["count"],
                        "sentiment": {
                            "positive": item["positive"],
                            "negative": item["negative"],
                            "mixed": item["mixed"],
                        },
                        "representative_comments": samples,
                    }
                )
            summary_input = {"statistics": statistics, "top_themes": representative}
        finally:
            db.close()
        try:
            text = generate_summary(summary_input)
        except (RuntimeError, ValueError) as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return _ok({"summary": text, "statistics": statistics, "top_themes": representative})

    return app


app = create_app()
