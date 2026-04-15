import cron from 'node-cron';
import { fetchSatelliteCatalog, fetchAllTles } from './spacetrack.js';
import { fetchAllOscarSatellites } from './oscar.js';
import { upsertSatellites, upsertTles, upsertOscarSatellites, getOscarSatelliteCount, getDbStats, removeDecayedSatellites } from '../db/database.js';

let isRefreshing = false;

export async function refreshData() {
  if (isRefreshing) {
    console.log('[scheduler] Refresh already in progress, skipping');
    return;
  }

  isRefreshing = true;
  const start = Date.now();

  try {
    console.log('[scheduler] Starting data refresh...');

    // Fetch and store satellite catalog
    const catalog = await fetchSatelliteCatalog();
    upsertSatellites(catalog);
    console.log(`[scheduler] Upserted ${catalog.length} satellites`);

    // Remove satellites that have decayed / deorbited since last refresh
    const activeIds = catalog.map(s => parseInt(s.NORAD_CAT_ID, 10));
    const removed = removeDecayedSatellites(activeIds);
    if (removed > 0) {
      console.log(`[scheduler] Pruned ${removed} decayed/deorbited satellites`);
    }

    // Fetch and store TLEs
    const tleText = await fetchAllTles();
    upsertTles(tleText);

    const stats = getDbStats();
    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    console.log(`[scheduler] Refresh complete in ${elapsed}s — ${stats.satellites} sats, ${stats.tles} TLEs`);

    // OSCAR data refresh (separate try/catch — non-critical)
    refreshOscarData().catch(err => {
      console.error('[scheduler] OSCAR refresh failed (non-critical):', err.message);
    });
  } catch (err) {
    console.error('[scheduler] Refresh failed:', err.message);
  } finally {
    isRefreshing = false;
  }
}

async function refreshOscarData() {
  console.log('[scheduler] Fetching OSCAR satellite data...');
  const oscarStart = Date.now();
  const oscarSatellites = await fetchAllOscarSatellites();

  const rows = oscarSatellites.map(sat => ({
    oscar_id: sat.id,
    acronym: sat.acronym || '',
    fullname: sat.fullname || '',
    description: sat.description || '',
    space_agency: sat.space_agency || '',
    status: sat.status || '',
    orbit: sat.orbit || '',
    launch_date: sat.launch_date || '',
    instruments_json: JSON.stringify(sat['satellite-instruments'] || []),
  }));

  upsertOscarSatellites(rows);
  const oscarElapsed = ((Date.now() - oscarStart) / 1000).toFixed(1);
  console.log(`[scheduler] OSCAR refresh done in ${oscarElapsed}s — ${rows.length} satellites`);
}

export function startScheduler() {
  // Run every 12 hours
  cron.schedule('0 */12 * * *', () => {
    console.log('[scheduler] Triggered scheduled refresh');
    refreshData();
  });

  console.log('[scheduler] Cron job scheduled (every 12 hours)');

  // Check data freshness on startup
  const stats = getDbStats();
  if (stats.tles === 0) {
    console.log('[scheduler] Database is empty, starting initial seed...');
    refreshData();
  } else {
    const tleAgeHours = stats.lastTleUpdate
      ? (Date.now() - new Date(stats.lastTleUpdate + 'Z').getTime()) / (1000 * 60 * 60)
      : Infinity;
    const ageLabel = tleAgeHours === Infinity ? 'unknown'
      : tleAgeHours < 1 ? `${Math.round(tleAgeHours * 60)}m`
      : tleAgeHours < 24 ? `${tleAgeHours.toFixed(1)}h`
      : `${(tleAgeHours / 24).toFixed(1)}d`;

    console.log(`[scheduler] Database has ${stats.satellites} sats, ${stats.tles} TLEs (last update: ${stats.lastTleUpdate}, age: ${ageLabel})`);

    if (tleAgeHours > 12) {
      console.log(`[scheduler] TLE data is stale (${ageLabel} old), refreshing...`);
      refreshData();
    } else {
      console.log(`[scheduler] TLE data is fresh (${ageLabel} old), next refresh via cron`);
    }

    // Seed OSCAR data independently if missing
    const oscarCount = getOscarSatelliteCount();
    if (oscarCount === 0) {
      console.log('[scheduler] OSCAR data missing, seeding...');
      refreshOscarData().catch(err => {
        console.error('[scheduler] OSCAR seed failed (non-critical):', err.message);
      });
    } else {
      console.log(`[scheduler] OSCAR data: ${oscarCount} satellites`);
    }
  }
}
