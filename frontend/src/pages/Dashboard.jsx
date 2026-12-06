import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import AnalyticsFilters from './AnalyticsFilters';
import {
  formatCount,
  loadFilterOptions,
  queryString,
  requestData,
} from './analyticsApi';
import './dashboardThemes.css';

const EMPTY_FILTERS = {
  date_from: '',
  date_to: '',
  city: '',
  channel: '',
  sentiment: '',
  theme: '',
};
const SENTIMENT_COLORS = {
  positive: '#16866a',
  mixed: '#e0a12f',
  negative: '#d95656',
};
const RATING_COLOR = '#5276d8';

function ChartPanel({ title, children, className = '' }) {
  return (
    <section className={`qb-panel ${className}`}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function EmptyChart() {
  return <p className="qb-chart-empty">No analysed data matches these filters.</p>;
}

export default function Dashboard() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [options, setOptions] = useState({ cities: [], channels: [], themes: [] });
  const [data, setData] = useState(null);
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
    requestData(`/api/dashboard${queryString(filters)}`, { signal: controller.signal })
      .then((result) => {
        setData(result);
        setLoading(false);
      })
      .catch((cause) => {
        if (cause.name !== 'AbortError') {
          setData(null);
          setError(cause.message);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [filters]);

  const sentimentData = useMemo(() => (
    data
      ? Object.entries(data.sentiment_distribution || {})
        .map(([name, value]) => ({ name, value }))
        .filter((item) => item.value > 0)
      : []
  ), [data]);
  const ratingData = useMemo(() => (
    data
      ? Object.entries(data.rating_distribution || {})
        .map(([rating, count]) => ({ rating: `${rating} star`, count }))
      : []
  ), [data]);

  function changeFilter(key, value) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  return (
    <main className="qb-analytics">
      <header className="qb-page-header">
        <div>
          <p className="qb-eyebrow">QUICKBITE · VOICE OF CUSTOMER</p>
          <h1>Insights dashboard</h1>
          <p>Explore customer feedback, ratings and analysed sentiment.</p>
        </div>
      </header>

      <AnalyticsFilters
        filters={filters}
        onChange={changeFilter}
        options={options}
        onReset={() => setFilters(EMPTY_FILTERS)}
      />
      {optionsError && <p className="qb-error" role="alert">Filter options: {optionsError}</p>}
      {error && <p className="qb-error" role="alert">{error}</p>}
      {loading && <p className="qb-status" role="status">Loading dashboard…</p>}

      {!loading && data && (
        <>
          <section className="qb-kpis" aria-label="Key performance indicators">
            <article className="qb-kpi">
              <span>Total feedback</span>
              <strong>{formatCount(data.total_feedback)}</strong>
            </article>
            <article className="qb-kpi">
              <span>Analysed comments</span>
              <strong>{formatCount(data.analysed_comments)}</strong>
            </article>
            <article className="qb-kpi">
              <span>Empty comments</span>
              <strong>{formatCount(data.empty_comments)}</strong>
            </article>
            <article className="qb-kpi">
              <span>Average rating <small>(analysed)</small></span>
              <strong>{data.average_rating == null ? '—' : `${data.average_rating} / 5`}</strong>
            </article>
          </section>

          {data.total_feedback === 0 && (
            <p className="qb-status">No feedback matches these filters.</p>
          )}

          <div className="qb-chart-grid">
            <ChartPanel title="Sentiment distribution">
              {sentimentData.length === 0 ? <EmptyChart /> : (
                <div className="qb-chart-wrap">
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        data={sentimentData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={62}
                        outerRadius={100}
                        paddingAngle={3}
                      >
                        {sentimentData.map((item) => (
                          <Cell key={item.name} fill={SENTIMENT_COLORS[item.name] || '#7890a8'} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value) => formatCount(value)} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </ChartPanel>

            <ChartPanel title="Rating distribution">
              {ratingData.length === 0 ? <EmptyChart /> : (
                <div className="qb-chart-wrap">
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={ratingData} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid stroke="#e8eef4" vertical={false} />
                      <XAxis dataKey="rating" />
                      <YAxis allowDecimals={false} />
                      <Tooltip formatter={(value) => formatCount(value)} />
                      <Bar dataKey="count" name="Comments" fill={RATING_COLOR} radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </ChartPanel>

            <ChartPanel title="Monthly feedback trend" className="qb-chart-wide">
              {!data.monthly_trend?.length ? <EmptyChart /> : (
                <div className="qb-chart-wrap">
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={data.monthly_trend} margin={{ top: 12, right: 18, left: 0, bottom: 4 }}>
                      <CartesianGrid stroke="#e8eef4" vertical={false} />
                      <XAxis dataKey="month" />
                      <YAxis allowDecimals={false} />
                      <Tooltip formatter={(value) => formatCount(value)} />
                      <Line
                        type="monotone"
                        dataKey="count"
                        name="Feedback"
                        stroke="#5276d8"
                        strokeWidth={3}
                        dot={{ r: 4 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </ChartPanel>

            <ChartPanel title="Sentiment by city">
              {!data.city_sentiment?.length ? <EmptyChart /> : (
                <div className="qb-chart-wrap">
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={data.city_sentiment} margin={{ top: 8, right: 8, left: 0, bottom: 28 }}>
                      <CartesianGrid stroke="#e8eef4" vertical={false} />
                      <XAxis dataKey="city" interval={0} angle={-25} textAnchor="end" height={56} />
                      <YAxis allowDecimals={false} />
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
              )}
            </ChartPanel>

            <ChartPanel title="Sentiment by channel">
              {!data.channel_sentiment?.length ? <EmptyChart /> : (
                <div className="qb-chart-wrap">
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={data.channel_sentiment} margin={{ top: 8, right: 8, left: 0, bottom: 28 }}>
                      <CartesianGrid stroke="#e8eef4" vertical={false} />
                      <XAxis dataKey="channel" interval={0} angle={-25} textAnchor="end" height={56} />
                      <YAxis allowDecimals={false} />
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
              )}
            </ChartPanel>
          </div>
        </>
      )}
    </main>
  );
}
