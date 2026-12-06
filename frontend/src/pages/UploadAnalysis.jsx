import { useEffect, useState } from 'react';
import { requestData } from './analyticsApi';

const ACTIVE_STATUSES = new Set(['queued', 'running']);

export default function UploadAnalysis() {
  const [file, setFile] = useState(null);
  const [upload, setUpload] = useState(null);
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!run?.run_id || !ACTIVE_STATUSES.has(run.status)) return undefined;

    const controller = new AbortController();
    let timer;

    async function checkProgress() {
      try {
        const latest = await requestData(
          `/api/analysis/status?run_id=${encodeURIComponent(run.run_id)}`,
          { signal: controller.signal },
        );
        setRun(latest);
        if (ACTIVE_STATUSES.has(latest.status)) {
          timer = setTimeout(checkProgress, 1000);
        }
      } catch (cause) {
        if (cause.name !== 'AbortError') setError(cause.message);
      }
    }

    timer = setTimeout(checkProgress, 500);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [run?.run_id, run?.status]);

  async function uploadFile(event) {
    event.preventDefault();
    if (!file) {
      setError('Choose a CSV file first.');
      return;
    }

    setBusy(true);
    setError('');
    setRun(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const result = await requestData('/api/upload', { method: 'POST', body: form });
      setUpload(result);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  async function startAnalysis() {
    setBusy(true);
    setError('');
    try {
      const result = await requestData('/api/analyze', { method: 'POST' });
      setRun(result);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  const progress = run?.valid_comments
    ? Math.min(100, Math.round((run.processed / run.valid_comments) * 100))
    : 0;

  return (
    <main className="qb-upload-page">
      <header>
        <p className="qb-eyebrow">QUICKBITE · VOICE OF CUSTOMER</p>
        <h1>Upload and analyse feedback</h1>
        <p>Upload a CSV, review the row counts, then classify valid comments in batches.</p>
      </header>

      <section className="qb-upload-card">
        <h2>1. Choose a feedback CSV</h2>
        <form onSubmit={uploadFile}>
          <div className="qb-upload-controls">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => {
                setFile(event.target.files?.[0] || null);
                setUpload(null);
                setRun(null);
                setError('');
              }}
              aria-label="Choose feedback CSV"
            />
            <button className="qb-primary-button" type="submit" disabled={busy || !file}>
              {busy ? 'Please wait…' : 'Upload CSV'}
            </button>
          </div>
        </form>
        <p className="qb-upload-hint">
          Required columns: feedback_id, date, city, channel, rating, comment. Blank comments
          are counted and skipped during AI analysis.
        </p>
        {upload && (
          <div className="qb-upload-counts" aria-label="Upload totals">
            <article><span>Total records</span><strong>{upload.total_records}</strong></article>
            <article><span>Valid comments</span><strong>{upload.valid_comments}</strong></article>
            <article><span>Empty comments</span><strong>{upload.empty_comments}</strong></article>
            <article><span>Already cached</span><strong>{upload.cached_classifications}</strong></article>
          </div>
        )}
      </section>

      <section className="qb-upload-card">
        <h2>2. Run AI analysis</h2>
        <p className="qb-upload-hint">
          The backend reuses saved results for unchanged comments and sends only new or changed
          comments to the configured AI provider.
        </p>
        <button
          className="qb-primary-button"
          type="button"
          disabled={busy || !upload || Boolean(run && ACTIVE_STATUSES.has(run.status))}
          onClick={startAnalysis}
        >
          {run && ACTIVE_STATUSES.has(run.status) ? 'Analysis running…' : 'Start analysis'}
        </button>

        {run && (
          <div className="qb-upload-status" aria-live="polite">
            <p>
              Status: <strong>{run.status}</strong>
              {' · '}Processed: {run.processed}
              {' · '}Cached: {run.cached}
              {' · '}Pending: {run.pending}
            </p>
            <div
              className="qb-progress-track"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <span style={{ width: `${progress}%` }} />
            </div>
            <p>{progress}% complete ({run.processed} of {run.valid_comments})</p>
            {run.status === 'failed' && (
              <p className="qb-upload-error" role="alert">
                Analysis failed: {run.error || 'The AI provider could not complete this run.'}
              </p>
            )}
            {run.status === 'completed' && (
              <p role="status">Analysis finished. Open Insights or Comment Explorer to review results.</p>
            )}
          </div>
        )}
      </section>

      {error && <p className="qb-upload-error" role="alert">{error}</p>}
    </main>
  );
}
