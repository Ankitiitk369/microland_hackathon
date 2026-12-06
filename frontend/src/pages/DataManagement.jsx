import React, { useEffect, useState } from 'react';
import { formatCount, requestData } from './analyticsApi';
import './dashboardThemes.css';

const ACTIVE_STATUSES = new Set(['queued', 'running']);

export default function DataManagement() {
  const [file, setFile] = useState(null);
  const [upload, setUpload] = useState(null);
  const [run, setRun] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!run?.run_id || !ACTIVE_STATUSES.has(run.status)) return undefined;

    const controller = new AbortController();
    let timer;
    let cancelled = false;

    async function refreshStatus() {
      try {
        const status = await requestData(
          `/api/analysis/status?run_id=${encodeURIComponent(run.run_id)}`,
          { signal: controller.signal },
        );
        if (cancelled) return;
        setRun(status);
        if (ACTIVE_STATUSES.has(status.status)) {
          timer = setTimeout(refreshStatus, 1500);
        }
      } catch (cause) {
        if (!cancelled && cause.name !== 'AbortError') setError(cause.message);
      }
    }

    timer = setTimeout(refreshStatus, 500);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [run?.run_id, run?.status]);

  async function uploadFile(event) {
    event.preventDefault();
    if (!file) {
      setError('Choose a CSV file to upload.');
      return;
    }

    setUploading(true);
    setError('');
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await requestData('/api/upload', { method: 'POST', body });
      setUpload(result);
      setRun(null);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setUploading(false);
    }
  }

  async function startAnalysis() {
    setStarting(true);
    setError('');
    try {
      setRun(await requestData('/api/analyze', { method: 'POST' }));
    } catch (cause) {
      setError(cause.message);
    } finally {
      setStarting(false);
    }
  }

  const progress = run?.valid_comments
    ? Math.min(100, Math.round((run.processed / run.valid_comments) * 100))
    : run?.status === 'completed'
      ? 100
      : 0;
  const active = run && ACTIVE_STATUSES.has(run.status);

  return (
    <main className="qb-analytics">
      <header className="qb-page-header">
        <div>
          <p className="qb-eyebrow">QUICKBITE · DATA PIPELINE</p>
          <h1>Upload and analyze feedback</h1>
          <p>Upload a CSV, run backend classification, and monitor analysis progress.</p>
        </div>
      </header>

      {error && <p className="qb-error" role="alert">{error}</p>}

      <section className="qb-panel qb-data-panel">
        <h2>Upload feedback CSV</h2>
        <p>Expected columns: feedback_id, date, city, channel, rating, comment.</p>
        <form className="qb-upload-form" onSubmit={uploadFile}>
          <label>
            CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => setFile(event.target.files?.[0] || null)}
            />
          </label>
          <button className="qb-button" type="submit" disabled={!file || uploading || active}>
            {uploading ? 'Uploading…' : 'Upload CSV'}
          </button>
        </form>
        {upload && (
          <p className="qb-status" role="status">
            Uploaded {formatCount(upload.total_records)} records: {formatCount(upload.valid_comments)} valid
            comments, {formatCount(upload.empty_comments)} empty comments, and
            {' '}{formatCount(upload.cached_classifications)} cached classifications.
          </p>
        )}
      </section>

      <section className="qb-panel qb-data-panel">
        <h2>Classification</h2>
        <p>
          Analysis uses the configured backend AI provider. Configure a provider key in
          {' '}<code>backend/.env</code>; no classifications are fabricated when a provider is unavailable.
        </p>
        <button
          type="button"
          className="qb-button"
          onClick={startAnalysis}
          disabled={starting || active}
        >
          {starting ? 'Starting…' : active ? 'Analysis running…' : 'Start analysis'}
        </button>

        {run && (
          <div className="qb-run-status" aria-live="polite">
            <div className="qb-run-heading">
              <strong>Analysis {run.status}</strong>
              <span>{formatCount(run.processed)} / {formatCount(run.valid_comments)} comments</span>
            </div>
            <progress value={progress} max="100" aria-label="Analysis progress">
              {progress}%
            </progress>
            <p>
              {formatCount(run.cached)} cached · {formatCount(run.newly_classified)} newly classified
              · {formatCount(run.pending)} pending
            </p>
            {run.error && <p className="qb-error" role="alert">{run.error}</p>}
          </div>
        )}
      </section>
    </main>
  );
}
