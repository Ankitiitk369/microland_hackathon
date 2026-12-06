"""CSV ingestion, cache-aware batch processing, and reusable feedback queries."""

import hashlib
import logging
import os
import uuid
from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import and_, select
from sqlalchemy.orm import Session, sessionmaker

from .ai import classify_batch
from .database import AnalysisRun, Classification, Feedback

logger = logging.getLogger(__name__)

REQUIRED_COLUMNS = {"feedback_id", "date", "city", "channel", "rating", "comment"}
ALLOWED_SENTIMENTS = {"positive", "negative", "mixed"}


class CSVValidationError(ValueError):
    def __init__(self, errors: list[str]):
        self.errors = errors
        super().__init__("CSV validation failed.")


def content_hash(comment: str) -> str:
    """Build a stable cache key so unchanged comment text is not classified twice."""
    return hashlib.sha256(comment.encode("utf-8")).hexdigest()


def validate_csv_rows(rows: list[dict[str, str | None]], fieldnames: list[str] | None) -> list[dict[str, Any]]:
    """Validate metadata for every row while retaining blank comments for accurate counts."""
    if not fieldnames:
        raise CSVValidationError(["CSV must have a header row."])
    columns = {name.strip() for name in fieldnames if name}
    missing = sorted(REQUIRED_COLUMNS - columns)
    if missing:
        raise CSVValidationError([f"Missing required column(s): {', '.join(missing)}."])

    valid_rows: list[dict[str, Any]] = []
    errors: list[str] = []
    seen_ids: set[str] = set()
    for row_number, raw in enumerate(rows, start=2):
        if not any((value or "").strip() for value in raw.values() if value is not None):
            continue
        row = {(key or "").strip(): (value or "") for key, value in raw.items() if key is not None}
        feedback_id = row.get("feedback_id", "").strip()
        if not feedback_id:
            errors.append(f"Row {row_number}: feedback_id is required.")
            continue
        if feedback_id in seen_ids:
            errors.append(f"Row {row_number}: duplicate feedback_id {feedback_id!r}.")
            continue
        seen_ids.add(feedback_id)

        try:
            feedback_date = date.fromisoformat(row.get("date", "").strip())
        except ValueError:
            errors.append(f"Row {row_number}: date must use YYYY-MM-DD.")
            continue
        city = row.get("city", "").strip()
        channel = row.get("channel", "").strip()
        if not city or not channel:
            errors.append(f"Row {row_number}: city and channel are required.")
            continue
        try:
            rating = int(row.get("rating", "").strip())
        except ValueError:
            errors.append(f"Row {row_number}: rating must be an integer from 1 to 5.")
            continue
        if not 1 <= rating <= 5:
            errors.append(f"Row {row_number}: rating must be an integer from 1 to 5.")
            continue
        comment = row.get("comment", "")
        valid_rows.append(
            {
                "feedback_id": feedback_id,
                "feedback_date": feedback_date,
                "city": city,
                "channel": channel,
                "rating": rating,
                "comment": comment,
                "content_hash": content_hash(comment),
            }
        )
    if errors:
        raise CSVValidationError(errors[:50])
    if not valid_rows:
        raise CSVValidationError(["CSV contains no data records."])
    return valid_rows


def import_feedback(session: Session, rows: list[dict[str, Any]]) -> dict[str, int]:
    """Replace the active dataset; historical classifications remain reusable by content hash."""
    session.query(Feedback).delete()
    for row in rows:
        session.add(Feedback(**row))
    session.flush()
    valid_count = sum(bool(row["comment"].strip()) for row in rows)
    return {
        "total_records": len(rows),
        "valid_comments": valid_count,
        "empty_comments": len(rows) - valid_count,
    }


def _now() -> datetime:
    return datetime.now(timezone.utc)


def start_analysis(session: Session) -> AnalysisRun:
    """Create one run and reject concurrent runs against the same active dataset."""
    active = session.scalar(
        select(AnalysisRun).where(AnalysisRun.status.in_(("queued", "running"))).limit(1)
    )
    if active:
        raise RuntimeError(f"Analysis run {active.run_id} is already {active.status}.")
    feedback = session.scalars(select(Feedback)).all()
    if not feedback:
        raise RuntimeError("Upload a CSV before starting analysis.")
    valid = [item for item in feedback if item.comment.strip()]
    empty_count = len(feedback) - len(valid)
    run = AnalysisRun(
        run_id=str(uuid.uuid4()),
        status="queued",
        total_records=len(feedback),
        valid_count=len(valid),
        empty_count=empty_count,
        processed_count=0,
        cached_count=0,
        pending_count=len(valid),
        created_at=_now(),
        updated_at=_now(),
    )
    session.add(run)
    session.commit()
    return run


def _batch_size() -> int:
    try:
        value = int(os.getenv("AI_BATCH_SIZE", "15"))
    except ValueError as exc:
        raise ValueError("AI_BATCH_SIZE must be an integer from 1 to 50.") from exc
    if not 1 <= value <= 50:
        raise ValueError("AI_BATCH_SIZE must be an integer from 1 to 50.")
    return value


def run_analysis(session_factory: sessionmaker, run_id: str) -> None:
    """Classify only cache misses and commit each batch so completed work survives failures."""
    session = session_factory()
    try:
        run = session.get(AnalysisRun, run_id)
        if run is None:
            raise RuntimeError(f"Analysis run {run_id} no longer exists.")
        run.status = "running"
        run.updated_at = _now()
        session.commit()

        rows = session.scalars(select(Feedback).where(Feedback.comment != "")).all()
        rows = [item for item in rows if item.comment.strip()]
        uncached: list[Feedback] = []
        cached_count = 0
        # Match both the ID and exact comment hash; a changed comment must be reclassified.
        for item in rows:
            cached = session.get(Classification, (item.feedback_id, item.content_hash))
            if cached:
                cached_count += 1
            else:
                uncached.append(item)
        run.cached_count = cached_count
        run.pending_count = len(uncached)
        run.updated_at = _now()
        # Per-batch commits preserve successful classifications if a later request fails.
        session.commit()

        batch_size = _batch_size()
        for offset in range(0, len(uncached), batch_size):
            batch = uncached[offset : offset + batch_size]
            input_batch = [
                {"feedback_id": item.feedback_id, "comment": item.comment} for item in batch
            ]
            classifications = classify_batch(input_batch)
            by_id = {item["feedback_id"]: item for item in classifications}
            if set(by_id) != {item.feedback_id for item in batch}:
                raise RuntimeError("AI response did not match the requested feedback batch.")
            for feedback in batch:
                result = by_id[feedback.feedback_id]
                sentiment = result["sentiment"].strip().lower()
                if sentiment not in ALLOWED_SENTIMENTS:
                    raise RuntimeError(f"Invalid AI sentiment for {feedback.feedback_id}.")
                session.add(
                    Classification(
                        feedback_id=feedback.feedback_id,
                        content_hash=feedback.content_hash,
                        sentiment=sentiment,
                        theme=result["theme"],
                    )
                )
            run.processed_count += len(batch)
            run.pending_count -= len(batch)
            run.updated_at = _now()
            session.commit()

        run.status = "completed"
        run.pending_count = 0
        run.updated_at = _now()
        run.finished_at = _now()
        session.commit()
    except Exception as exc:
        session.rollback()
        logger.exception("Analysis run %s failed", run_id)
        failed_run = session.get(AnalysisRun, run_id)
        if failed_run is not None:
            failed_run.status = "failed"
            failed_run.error_message = str(exc)
            failed_run.updated_at = _now()
            failed_run.finished_at = _now()
            session.commit()
    finally:
        session.close()


def feedback_statement(
    *,
    date_from: date | None = None,
    date_to: date | None = None,
    city: str | None = None,
    channel: str | None = None,
    sentiment: str | None = None,
    theme: str | None = None,
):
    """Build a shared filter query, joining only the classification for current content."""
    statement = select(Feedback, Classification).outerjoin(
        Classification,
        and_(
            Classification.feedback_id == Feedback.feedback_id,
            Classification.content_hash == Feedback.content_hash,
        ),
    )
    if date_from:
        statement = statement.where(Feedback.feedback_date >= date_from)
    if date_to:
        statement = statement.where(Feedback.feedback_date <= date_to)
    if city:
        statement = statement.where(Feedback.city == city)
    if channel:
        statement = statement.where(Feedback.channel == channel)
    if sentiment:
        statement = statement.where(Classification.sentiment == sentiment.lower())
    if theme:
        statement = statement.where(Classification.theme == theme)
    return statement
