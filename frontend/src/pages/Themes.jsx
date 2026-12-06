import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import AnalyticsFilters from './AnalyticsFilters';
import {
  fetchAllComments,
  formatCount,
  loadFilterOptions,
} from './analyticsApi';
import './dashboardThemes.css';

const EMPTY_FILTERS = {
  date_from: '',
  date_to: '',
  city: '',
  channel: '',
  sentiment: '',
};
const SENTIMENT_COLORS = {
  positive: '#16866a',
  mixed: '#e0a12f',
  negative: '#d95656',
};

function isAnalysed(comment) {
  return Boolean(
    comment.comment?.trim() &&
    comment.theme &&
    ['positive', 'negative', 'mixed'].includes(comment.sentiment?.toLowerCase()),
  );
}

export default function Themes() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [options, setOptions] = useState({ cities: [], channels: [], themes: [] });
  const [comments, setComments] = useState([]);
  const [selectedTheme, setSelectedTheme] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [optionsError, setOptionsError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    loadFilterOptions(controller.signal)
      .then(setOptions)
      .catch((cause) => {
        if (cause.name !== 'AbortError') setOptionsError(cause.message);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setSelectedTheme('');
    fetchAllComments(filters, controller.signal)
      .then((items) => {
        setComments(items.filter(isAnalysed));
        setLoading(false);
      })
      .catch((cause) => {
        if (cause.name !== 'AbortError') {
          setComments([]);
          setError(cause.message);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [filters]);

  const themeStats = useMemo(() => {
    const counts = new Map();
    for (const item of comments) {
      const current = counts.get(item.theme) || {
        theme: item.theme,
        count: 0,
        positive: 0,
        mixed: 0,
        negative: 0,
      };
      current.count += 1;
      current[item.sentiment.toLowerCase()] += 1;
      counts.set(item.theme, current);
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme));
  }, [comments]);

  const selectedComments = useMemo(
    () => selectedTheme
      ? comments.filter((item) => item.theme === selectedTheme)
      : [],
    [comments, selectedTheme],
  );

  function changeFilter(key, value) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  return (
    <main className="qb-analytics">
      <header className="qb-page-header">
        <div>
          <p className="qb-eyebrow">QUICKBITE · VOICE OF CUSTOMER</p>
          <h1>Customer themes</h1>
          <p>Compare analysed themes and inspect the comments behind each one.</p>
        </div>
      </header>

      <AnalyticsFilters
        filters={filters}
        onChange={changeFilter}
        options={options}
        includeTheme={false}
        onReset={() => setFilters(EMPTY_FILTERS)}
      />
      {optionsError && <p className="qb-error" role="alert">Filter options: {optionsError}</p>}
      {error && <p className="qb-error" role="alert">{error}</p>}
      {loading && <p className="qb-status" role="status">Loading analysed comments…</p>}

      {!loading && !error && (
        <>
          <section className="qb-kpis" aria-label="Theme analysis totals">
            <article className="qb-kpi">
              <span>Analysed comments in view</span>
              <strong>{formatCount(comments.length)}</strong>
            </article>
            <article className="qb-kpi">
              <span>Themes in view</span>
              <strong>{formatCount(themeStats.length)}</strong>
            </article>
            <article className="qb-kpi">
              <span>Count across themes</span>
              <strong>{formatCount(themeStats.reduce((sum, item) => sum + item.count, 0))}</strong>
            </article>
          </section>

          {comments.length === 0 ? (
            <p className="qb-status">
              No analysed comments match these filters. Run analysis in the backend to classify uploaded feedback.
            </p>
          ) : (
            <>
              <section className="qb-panel">
                <div className="qb-panel-heading">
                  <div>
                    <h2>Theme distribution</h2>
                    <p>Counts include only comments with a saved sentiment and theme.</p>
                  </div>
                  {selectedTheme && (
                    <button
                      type="button"
                      className="qb-button qb-button-secondary"
                      onClick={() => setSelectedTheme('')}
                    >
                      Clear selection
                    </button>
                  )}
                </div>
                <div className="qb-chart-wrap">
                  <ResponsiveContainer width="100%" height={Math.max(300, themeStats.length * 52)}>
                    <BarChart
                      data={themeStats}
                      layout="vertical"
                      margin={{ top: 8, right: 18, left: 18, bottom: 8 }}
                    >
                      <CartesianGrid stroke="#e8eef4" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} />
                      <YAxis
                        type="category"
                        dataKey="theme"
                        width={150}
                        tick={{ fontSize: 12 }}
                      />
                      <Tooltip />
                      <Legend />
                      {['positive', 'mixed', 'negative'].map((sentiment) => (
                        <Bar
                          key={sentiment}
                          dataKey={sentiment}
                          stackId="sentiment"
                          fill={SENTIMENT_COLORS[sentiment]}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="qb-theme-grid" aria-label="Themes">
                {themeStats.map((item) => (
                  <button
                    type="button"
                    key={item.theme}
                    className={`qb-theme-card${selectedTheme === item.theme ? ' is-selected' : ''}`}
                    onClick={() => setSelectedTheme(
                      selectedTheme === item.theme ? '' : item.theme,
                    )}
                    aria-pressed={selectedTheme === item.theme}
                  >
                    <span className="qb-theme-card-title">{item.theme}</span>
                    <strong>{formatCount(item.count)}</strong>
                    <span className="qb-theme-card-meta">
                      {((item.count / comments.length) * 100).toFixed(1)}% of analysed comments
                    </span>
                    <span className="qb-theme-sentiments">
                      Positive {item.positive} · Mixed {item.mixed} · Negative {item.negative}
                    </span>
                  </button>
                ))}
              </section>

              {selectedTheme && (
                <section className="qb-panel qb-drilldown" aria-live="polite">
                  <h2>{selectedTheme} · {formatCount(selectedComments.length)} comments</h2>
                  <div className="qb-comment-list">
                    {selectedComments.map((item) => (
                      <article className="qb-comment" key={item.feedback_id}>
                        <div className="qb-comment-meta">
                          <strong>{item.feedback_id}</strong>
                          <span>{item.date}</span>
                          <span>{item.city}</span>
                          <span>{item.channel}</span>
                          <span>{item.rating}/5</span>
                          <span className={`qb-sentiment qb-sentiment-${item.sentiment}`}>
                            {item.sentiment}
                          </span>
                        </div>
                        <p>{item.comment}</p>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
