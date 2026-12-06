import { useState } from 'react';
import { requestData } from './analyticsApi';
import './member3.css';

function summaryText(report) {
  const statistics = report.statistics;
  const sentiments = statistics.sentiment_distribution || {};
  const lines = [
    'QuickBite | Executive summary',
    `Analysed comments: ${statistics.analysed_comments}`,
    `Sentiment: ${Object.entries(sentiments).map(([name, count]) => `${name}: ${count}`).join(', ')}`,
    report.summary,
  ];

  for (const item of report.top_themes || []) {
    lines.push(
      `${item.theme}: ${item.count} comments`,
      ...(item.representative_comments || []).map((comment) => `Sample: ${comment}`),
    );
  }
  return lines.join('\n\n');
}

export default function ExecutiveSummary() {
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function generate() {
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const result = await requestData('/api/summary/generate', { method: 'POST' });
      setReport(result);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(summaryText(report));
    } catch {
      setError('Clipboard is unavailable. Use Download TXT instead.');
    }
  }

  function downloadReport() {
    const url = URL.createObjectURL(new Blob([summaryText(report)], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'quickbite-summary.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const statistics = report?.statistics;
  const themes = report?.top_themes || [];

  return (
    <section className="m3">
      <h1>Executive Summary</h1>
      <p>
        Generate a management report from the saved analysis. Summary numbers are calculated by
        the backend.
      </p>
      <button type="button" disabled={busy} onClick={generate}>
        {busy ? 'Generating with AI…' : 'Generate summary'}
      </button>
      {error && <p role="alert">{error}</p>}

      {report && statistics && (
        <>
          <div className="m3actions">
            <button type="button" onClick={copyReport}>Copy</button>
            <button type="button" onClick={downloadReport}>Download TXT</button>
          </div>
          <article className="m3report">
            <h2>QuickBite | Customer voice</h2>
            <p>
              {statistics.analysed_comments} analysed comments
              {' · '}
              {Object.entries(statistics.sentiment_distribution || {})
                .map(([name, count]) => `${name}: ${count}`)
                .join(' · ')}
            </p>
            <p>{report.summary}</p>
            <h3>Top customer issues</h3>
            {themes.map((item) => (
              <div key={item.theme}>
                <h4>{item.theme} · {item.count} comments</h4>
                <p>
                  Negative: {item.sentiment?.negative || 0}
                  {' · '}Mixed: {item.sentiment?.mixed || 0}
                  {' · '}Positive: {item.sentiment?.positive || 0}
                </p>
                {(item.representative_comments || []).map((comment, index) => (
                  <blockquote key={`${item.theme}-${index}`}>{comment}</blockquote>
                ))}
              </div>
            ))}
          </article>
        </>
      )}
    </section>
  );
}
