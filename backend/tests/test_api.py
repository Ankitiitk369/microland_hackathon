"""API-level tests using isolated SQLite databases and a deterministic AI double."""

import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

DATASET_ZIP = Path(__file__).resolve().parents[2] / "P4_VoiceOfCustomer_Data.zip"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("AI_BATCH_SIZE", "15")
    application = create_app(f"sqlite:///{tmp_path / 'test.db'}")
    with TestClient(application) as test_client:
        yield test_client


def dataset_csv() -> bytes:
    with zipfile.ZipFile(DATASET_ZIP) as archive:
        return archive.read("customer_feedback.csv")


def test_real_dataset_upload_and_cached_batch_analysis(client, monkeypatch):
    """The supplied 200 rows yield 195 batched classifications and cache on rerun."""
    batches = []

    def fake_classifier(comments):
        batches.append([item["feedback_id"] for item in comments])
        return [
            {
                "feedback_id": item["feedback_id"],
                "sentiment": "negative" if item["feedback_id"].endswith("001") else "mixed",
                "theme": "Delivery Delay",
            }
            for item in comments
        ]

    from app import analysis

    monkeypatch.setattr(analysis, "classify_batch", fake_classifier)
    upload = client.post(
        "/api/upload",
        files={"file": ("customer_feedback.csv", dataset_csv(), "text/csv")},
    )
    assert upload.status_code == 200
    assert upload.json()["data"] == {
        "total_records": 200,
        "valid_comments": 195,
        "empty_comments": 5,
        "cached_classifications": 0,
    }

    first = client.post("/api/analyze")
    assert first.status_code == 202
    first_status = client.get(
        "/api/analysis/status", params={"run_id": first.json()["data"]["run_id"]}
    ).json()["data"]
    assert first_status["status"] == "completed"
    assert first_status["total_records"] == 200
    assert first_status["valid_comments"] == 195
    assert first_status["empty_comments"] == 5
    assert first_status["newly_classified"] == 195
    assert first_status["cached"] == 0
    assert first_status["pending"] == 0
    assert len(batches) == 13
    assert max(map(len, batches)) == 15
    assert sum(map(len, batches)) == 195

    dashboard = client.get("/api/dashboard").json()["data"]
    assert dashboard["total_feedback"] == 200
    assert dashboard["analysed_comments"] == 195
    assert dashboard["empty_comments"] == 5
    assert sum(dashboard["sentiment_distribution"].values()) == 195
    assert sum(item["count"] for item in client.get("/api/themes").json()["data"]["items"]) == 195
    assert len(client.get("/api/comments/mismatches").json()["data"]["items"]) > 0

    second = client.post("/api/analyze")
    second_status = client.get(
        "/api/analysis/status", params={"run_id": second.json()["data"]["run_id"]}
    ).json()["data"]
    assert second_status["status"] == "completed"
    assert second_status["newly_classified"] == 0
    assert second_status["cached"] == 195
    assert len(batches) == 13


def test_upload_rejects_missing_columns_without_replacing_dataset(client):
    """Invalid uploads leave the previous active dataset intact."""
    valid_response = client.post(
        "/api/upload",
        files={
            "file": (
                "one.csv",
                b"feedback_id,date,city,channel,rating,comment\nFB1,2026-09-01,Delhi,Email,5,Great",
                "text/csv",
            )
        },
    )
    assert valid_response.status_code == 200

    invalid_response = client.post(
        "/api/upload",
        files={"file": ("invalid.csv", b"feedback_id,comment\nFB2,Hello", "text/csv")},
    )
    assert invalid_response.status_code == 422
    assert "Missing required column" in str(invalid_response.json()["error"]["details"])
    assert client.get("/api/dashboard").json()["data"]["total_feedback"] == 1


def test_analysis_failure_is_visible_and_successful_data_is_not_faked(client, monkeypatch):
    """A provider error is visible and never creates a successful-looking classification."""
    from app import analysis

    client.post(
        "/api/upload",
        files={
            "file": (
                "one.csv",
                b"feedback_id,date,city,channel,rating,comment\nFB1,2026-09-01,Delhi,Email,5,Great",
                "text/csv",
            )
        },
    )

    def fail_classifier(comments):
        raise RuntimeError("provider unavailable")

    monkeypatch.setattr(analysis, "classify_batch", fail_classifier)
    response = client.post("/api/analyze")
    status = client.get(
        "/api/analysis/status", params={"run_id": response.json()["data"]["run_id"]}
    ).json()["data"]
    assert status["status"] == "failed"
    assert status["pending"] == 1
    assert status["error"] == "provider unavailable"
    comments = client.get("/api/comments").json()["data"]
    assert comments["total"] == 1
    assert comments["items"][0]["sentiment"] is None
    assert comments["items"][0]["theme"] is None


def test_csv_rejects_duplicate_ids(client):
    """Duplicate feedback IDs reject the upload before database replacement."""
    csv_bytes = (
        b"feedback_id,date,city,channel,rating,comment\n"
        b"FB1,2026-09-01,Delhi,Email,5,Great\n"
        b"FB1,2026-09-02,Delhi,Email,4,Still great\n"
    )
    response = client.post("/api/upload", files={"file": ("duplicate.csv", csv_bytes, "text/csv")})
    assert response.status_code == 422
    assert "duplicate feedback_id" in str(response.json()["error"]["details"])


def test_partial_batch_failure_preserves_successful_results_for_retry(client, monkeypatch):
    """A later batch failure leaves prior results cached for the next run."""
    from app import analysis

    records = ["feedback_id,date,city,channel,rating,comment"]
    records.extend(
        f"FB{i:03},2026-09-01,Delhi,Email,4,Comment {i}" for i in range(20)
    )
    response = client.post(
        "/api/upload",
        files={"file": ("twenty.csv", "\n".join(records).encode(), "text/csv")},
    )
    assert response.status_code == 200

    call_sizes = []

    def fail_on_second_batch(comments):
        call_sizes.append(len(comments))
        if len(call_sizes) == 2:
            raise RuntimeError("temporary provider failure")
        return [
            {
                "feedback_id": item["feedback_id"],
                "sentiment": "positive",
                "theme": "Overall Experience",
            }
            for item in comments
        ]

    monkeypatch.setattr(analysis, "classify_batch", fail_on_second_batch)
    first = client.post("/api/analyze")
    first_status = client.get(
        "/api/analysis/status", params={"run_id": first.json()["data"]["run_id"]}
    ).json()["data"]
    assert first_status["status"] == "failed"
    assert first_status["newly_classified"] == 15
    assert first_status["pending"] == 5

    second = client.post("/api/analyze")
    second_status = client.get(
        "/api/analysis/status", params={"run_id": second.json()["data"]["run_id"]}
    ).json()["data"]
    assert second_status["status"] == "completed"
    assert second_status["newly_classified"] == 5
    assert second_status["cached"] == 15
    assert second_status["pending"] == 0
    assert call_sizes == [15, 5, 5]
