/**
 * Backend API client
 */

const BASE = '/api';
const cache = new Map();

async function request(path, options = {}) {
  const url = `${BASE}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `API error: ${res.status}`);
  }

  return res.json();
}

export async function getStatus() {
  return request('/status');
}

export async function getSatellites({ search, type, country, page = 1, limit = 100 } = {}) {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (type) params.set('type', type);
  if (country) params.set('country', country);
  params.set('page', page);
  params.set('limit', limit);

  return request(`/satellites?${params}`);
}

export async function getSatelliteCatalog() {
  return request('/satellites/catalog');
}

export async function getSatellite(noradId) {
  const key = `sat_${noradId}`;
  if (cache.has(key)) return cache.get(key);

  const data = await request(`/satellites/${noradId}`);
  cache.set(key, data);
  return data;
}

export async function getOscarData(noradId) {
  const key = `oscar_${noradId}`;
  if (cache.has(key)) return cache.get(key);

  const data = await request(`/satellites/${noradId}/oscar`);
  cache.set(key, data);
  return data;
}

export async function getTle(noradId) {
  return request(`/tle/${noradId}`);
}

export async function getAllTles() {
  return request('/tle/all');
}

export async function getTlesBulk(ids) {
  return request(`/tle/bulk?ids=${ids.join(',')}`);
}

export async function getPasses({ noradId, lat, lng, alt = 0, hours = 24 }) {
  const params = new URLSearchParams({ noradId, lat, lng, alt, hours });
  return request(`/passes?${params}`);
}

export function clearCache() {
  cache.clear();
}
