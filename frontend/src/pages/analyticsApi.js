export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000';

export async function requestData(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, options);
  let payload;

  try {
    payload = await response.json();
  } catch {
    throw new Error(`The API returned an invalid response (HTTP ${response.status}).`);
  }

  if (!response.ok || payload?.error) {
    const error = payload?.error;
    const message = error?.message || `Request failed (HTTP ${response.status}).`;
    const details = error?.details;
    const detailMessage = Array.isArray(details)
      ? details.map((detail) => (
        typeof detail === 'string' ? detail : JSON.stringify(detail)
      )).join(' ')
      : typeof details === 'string'
        ? details
        : details && typeof details === 'object'
          ? JSON.stringify(details)
          : '';
    throw new Error([message, detailMessage === message ? '' : detailMessage]
      .filter(Boolean)
      .join(' '));
  }

  if (!payload || !Object.prototype.hasOwnProperty.call(payload, 'data')) {
    throw new Error('The API response is missing its data field.');
  }

  return payload.data;
}

export function queryString(filters, extra = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, ...extra })) {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export async function loadFilterOptions(signal) {
  const [dashboard, themes] = await Promise.all([
    requestData('/api/dashboard', { signal }),
    requestData('/api/themes', { signal }),
  ]);

  if (!Array.isArray(dashboard.city_sentiment) ||
      !Array.isArray(dashboard.channel_sentiment) ||
      !Array.isArray(themes.items)) {
    throw new Error('The API returned invalid filter options.');
  }

  return {
    cities: dashboard.city_sentiment.map((item) => item.city).sort(),
    channels: dashboard.channel_sentiment.map((item) => item.channel).sort(),
    themes: themes.items.map((item) => item.theme).sort(),
  };
}

export async function fetchAllComments(filters, signal) {
  const limit = 500;
  const comments = [];
  let offset = 0;
  let total = 0;

  do {
    const data = await requestData(
      `/api/comments${queryString(filters, { limit, offset })}`,
      { signal },
    );
    if (!Array.isArray(data.items) || !Number.isInteger(data.total) || data.total < 0) {
      throw new Error('The API returned an invalid comments page.');
    }

    comments.push(...data.items);
    total = data.total;
    if (data.items.length === 0) break;
    offset += data.items.length;
  } while (offset < total);

  return comments;
}

export function formatCount(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat().format(value) : '—';
}
