/**
 * WMO OSCAR API client — fetches environmental satellite instrument data.
 * This module is self-contained and can be disabled/removed without affecting the core app.
 * API docs: https://space.oscar.wmo.int/apidoc/
 */

const OSCAR_BASE = 'https://space.oscar.wmo.int/api/v1';
const PAGE_SIZE = 30; // API maximum per page

/**
 * Fetch all satellites from OSCAR API (paged, ~35 pages for ~1025 satellites).
 * Returns an array of satellite objects with their instruments.
 */
export async function fetchAllOscarSatellites() {
  const allSatellites = [];
  let page = 1;
  let totalPages = 1;

  console.log('[oscar] Fetching satellite instrument data from WMO OSCAR...');

  while (page <= totalPages) {
    const url = `${OSCAR_BASE}/satellites?page=${page}&sort=id&order=asc`;
    const res = await fetch(url, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(30000),
    });

    if (!res.ok) {
      throw new Error(`OSCAR API returned ${res.status} on page ${page}`);
    }

    const data = await res.json();
    totalPages = data.page?.totalPages || 1;

    const satellites = data._embedded?.satellites || [];
    allSatellites.push(...satellites);

    if (page === 1) {
      console.log(`[oscar] Total: ${data.page?.totalElements || '?'} satellites across ${totalPages} pages`);
    }

    page++;

    // Be polite to the API — small delay between pages
    if (page <= totalPages) {
      await new Promise(r => setTimeout(r, 200));
    }
  }

  console.log(`[oscar] Fetched ${allSatellites.length} satellites`);
  return allSatellites;
}
