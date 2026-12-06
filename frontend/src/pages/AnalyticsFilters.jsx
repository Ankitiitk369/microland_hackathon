import React from 'react';

const SENTIMENTS = ['positive', 'negative', 'mixed'];

export default function AnalyticsFilters({
  filters,
  onChange,
  options,
  includeTheme = true,
  onReset,
}) {
  const fields = [
    { key: 'city', label: 'City', values: options.cities },
    { key: 'channel', label: 'Channel', values: options.channels },
    ...(includeTheme ? [{ key: 'theme', label: 'Theme', values: options.themes }] : []),
    { key: 'sentiment', label: 'Sentiment', values: SENTIMENTS },
  ];

  return (
    <div className="qb-filters" aria-label="Global dashboard filters">
      <label>
        From
        <input
          type="date"
          value={filters.date_from}
          onChange={(event) => onChange('date_from', event.target.value)}
        />
      </label>
      <label>
        To
        <input
          type="date"
          value={filters.date_to}
          onChange={(event) => onChange('date_to', event.target.value)}
        />
      </label>
      {fields.map(({ key, label, values }) => (
        <label key={key}>
          {label}
          <select
            value={filters[key]}
            onChange={(event) => onChange(key, event.target.value)}
          >
            <option value="">
              All {key === 'city' ? 'cities' : `${label.toLowerCase()}s`}
            </option>
            {values.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
      ))}
      <button type="button" className="qb-button qb-button-secondary" onClick={onReset}>
        Reset filters
      </button>
    </div>
  );
}
