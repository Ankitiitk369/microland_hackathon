import { useEffect, useMemo, useState } from 'react';
import { fetchAllComments } from './analyticsApi';
import './member3.css';

const FILTERS = ['sentiment', 'theme', 'city', 'channel', 'rating'];

export function isMismatch(row) {
  return Number(row.rating) === 5 && row.sentiment?.toLowerCase() === 'negative';
}

export function useComments() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    fetchAllComments({}, controller.signal)
      .then(setRows)
      .catch((cause) => {
        if (cause.name !== 'AbortError') setError(cause.message);
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, []);

  return { rows, error, loading };
}

export default function Explorer() {
  const { rows, error, loading } = useComments();
  const [filters, setFilters] = useState({});
  const [search, setSearch] = useState('');
  const [mismatchesOnly, setMismatchesOnly] = useState(false);

  const shown = useMemo(() => rows.filter((row) => (
    FILTERS.every((key) => !filters[key] || String(row[key]) === filters[key]) &&
    (!mismatchesOnly || isMismatch(row)) &&
    `${row.comment} ${row.feedback_id}`.toLowerCase().includes(search.toLowerCase())
  )), [filters, mismatchesOnly, rows, search]);

  function resetFilters() {
    setFilters({});
    setSearch('');
    setMismatchesOnly(false);
  }

  return (
    <section className="m3">
      <h1>Comment Explorer</h1>
      <p>Explore classified customer feedback and rating mismatches.</p>

      <div className="m3stats">
        <article>Analysed <strong>{rows.length}</strong></article>
        <article>Matching filters <strong>{shown.length}</strong></article>
        <article>Rating mismatches <strong>{rows.filter(isMismatch).length}</strong></article>
      </div>

      <div className="m3filters">
        <input
          placeholder="Search comments or ID"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {FILTERS.map((key) => (
          <label key={key}>
            {key}
            <select
              value={filters[key] || ''}
              onChange={(event) => setFilters({ ...filters, [key]: event.target.value })}
            >
              <option value="">All</option>
              {[...new Set(rows.map((row) => String(row[key])))].sort().map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
        ))}
        <label>
          <input
            type="checkbox"
            checked={mismatchesOnly}
            onChange={(event) => setMismatchesOnly(event.target.checked)}
          />
          Mismatches only
        </label>
        <button type="button" onClick={resetFilters}>Reset</button>
      </div>

      {loading && <p>Loading feedback…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && (
        <div className="m3table">
          <table>
            <thead>
              <tr>
                {['ID', 'Comment', 'Rating', 'Sentiment', 'Theme', 'City', 'Channel', 'Date']
                  .map((heading) => <th key={heading}>{heading}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.feedback_id} className={isMismatch(row) ? 'm3warn' : ''}>
                  <td>{row.feedback_id}</td>
                  <td>
                    {row.comment}
                    {isMismatch(row) && <small>Rating mismatch</small>}
                  </td>
                  <td>{row.rating}/5</td>
                  <td>{row.sentiment || 'Pending'}</td>
                  <td>{row.theme || 'Pending'}</td>
                  <td>{row.city}</td>
                  <td>{row.channel}</td>
                  <td>{row.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p>No comments match these filters.</p>}
        </div>
      )}
    </section>
  );
}
