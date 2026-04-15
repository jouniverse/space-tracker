import Database from 'better-sqlite3';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { mkdirSync, existsSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', '..', 'data');
const DB_PATH = join(DATA_DIR, 'space-tracker.db');

let db;

export function getDb() {
  if (!db) {
    if (!existsSync(DATA_DIR)) {
      mkdirSync(DATA_DIR, { recursive: true });
    }
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');
    db.exec(schema);

    // Migrate: add launch_date column if missing (added after initial release)
    try {
      db.prepare('SELECT launch_date FROM oscar_satellites LIMIT 1').get();
    } catch {
      try { db.exec('ALTER TABLE oscar_satellites ADD COLUMN launch_date TEXT'); } catch { /* already exists or table missing */ }
    }
  }
  return db;
}

export function upsertSatellites(satellites) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO satellites (norad_id, name, intl_des, object_type, country, launch_date, launch_site, period, inclination, apogee, perigee, comment, updated_at)
    VALUES (@norad_id, @name, @intl_des, @object_type, @country, @launch_date, @launch_site, @period, @inclination, @apogee, @perigee, @comment, datetime('now'))
    ON CONFLICT(norad_id) DO UPDATE SET
      name=excluded.name, intl_des=excluded.intl_des, object_type=excluded.object_type,
      country=excluded.country, launch_date=excluded.launch_date, launch_site=excluded.launch_site,
      period=excluded.period, inclination=excluded.inclination, apogee=excluded.apogee,
      perigee=excluded.perigee, comment=excluded.comment, updated_at=datetime('now')
  `);

  const upsertMany = db.transaction((rows) => {
    for (const row of rows) {
      stmt.run({
        norad_id: parseInt(row.NORAD_CAT_ID, 10),
        name: row.SATNAME || '',
        intl_des: row.INTLDES || null,
        object_type: row.OBJECT_TYPE || null,
        country: row.COUNTRY || null,
        launch_date: row.LAUNCH || null,
        launch_site: row.SITE || null,
        period: row.PERIOD ? parseFloat(row.PERIOD) : null,
        inclination: row.INCLINATION ? parseFloat(row.INCLINATION) : null,
        apogee: row.APOGEE ? parseFloat(row.APOGEE) : null,
        perigee: row.PERIGEE ? parseFloat(row.PERIGEE) : null,
        comment: row.COMMENT || null,
      });
    }
  });

  upsertMany(satellites);
}

export function upsertTles(tleText) {
  const db = getDb();
  const lines = tleText.trim().split('\n').map(l => l.trim()).filter(Boolean);
  const stmt = db.prepare(`
    INSERT INTO tles (norad_id, line1, line2, epoch, updated_at)
    VALUES (@norad_id, @line1, @line2, @epoch, datetime('now'))
    ON CONFLICT(norad_id) DO UPDATE SET
      line1=excluded.line1, line2=excluded.line2, epoch=excluded.epoch, updated_at=datetime('now')
  `);

  const upsertMany = db.transaction(() => {
    for (let i = 0; i < lines.length - 1; i += 2) {
      const line1 = lines[i];
      const line2 = lines[i + 1];
      if (!line1.startsWith('1 ') || !line2.startsWith('2 ')) continue;

      const noradId = parseInt(line1.substring(2, 7).trim(), 10);
      const epochYear = parseInt(line1.substring(18, 20).trim(), 10);
      const epochDay = parseFloat(line1.substring(20, 32).trim());
      const fullYear = epochYear < 57 ? 2000 + epochYear : 1900 + epochYear;
      const epoch = new Date(fullYear, 0, 1);
      epoch.setDate(epoch.getDate() + epochDay - 1);

      stmt.run({
        norad_id: noradId,
        line1,
        line2,
        epoch: epoch.toISOString(),
      });
    }
  });

  upsertMany();
}

/**
 * Remove satellites (and their TLEs) that are no longer in the active catalog.
 * Also cleans up orphaned TLEs with no matching satellite record.
 * Called after upserting fresh data so that decayed/deorbited objects are pruned.
 */
export function removeDecayedSatellites(activeNoradIds) {
  const db = getDb();
  const activeSet = new Set(activeNoradIds);
  const allLocal = db.prepare('SELECT norad_id FROM satellites').all();
  const toRemove = allLocal.filter(r => !activeSet.has(r.norad_id)).map(r => r.norad_id);

  const removeMany = db.transaction((ids) => {
    const delSat = db.prepare('DELETE FROM satellites WHERE norad_id = ?');
    const delTle = db.prepare('DELETE FROM tles WHERE norad_id = ?');
    for (const id of ids) {
      delSat.run(id);
      delTle.run(id);
    }
    // Also clean up orphaned TLEs (no matching satellite record)
    db.exec('DELETE FROM tles WHERE norad_id NOT IN (SELECT norad_id FROM satellites)');
  });

  removeMany(toRemove);
  return toRemove.length;
}

export function getSatellites({ search, type, country, page = 1, limit = 100 }) {
  const db = getDb();
  const conditions = [];
  const params = {};

  if (search) {
    conditions.push("(s.name LIKE @search OR CAST(s.norad_id AS TEXT) LIKE @search)");
    params.search = `%${search}%`;
  }
  if (type) {
    conditions.push("s.object_type = @type");
    params.type = type;
  }
  if (country) {
    conditions.push("s.country = @country");
    params.country = country;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const rows = db.prepare(`
    SELECT s.*, t.line1, t.line2, t.epoch as tle_epoch
    FROM satellites s
    LEFT JOIN tles t ON s.norad_id = t.norad_id
    ${where}
    ORDER BY s.name
    LIMIT @limit OFFSET @offset
  `).all({ ...params, limit, offset });

  const countRow = db.prepare(`SELECT COUNT(*) as total FROM satellites s ${where}`).get(params);

  return { satellites: rows, total: countRow.total, page, limit };
}

export function getAllSatellitesCatalog() {
  const db = getDb();
  return db.prepare('SELECT norad_id, name, object_type, country FROM satellites ORDER BY name').all();
}

export function getSatelliteById(noradId) {
  const db = getDb();
  return db.prepare(`
    SELECT s.*, t.line1, t.line2, t.epoch as tle_epoch
    FROM satellites s
    LEFT JOIN tles t ON s.norad_id = t.norad_id
    WHERE s.norad_id = ?
  `).get(noradId);
}

export function getTle(noradId) {
  const db = getDb();
  return db.prepare('SELECT * FROM tles WHERE norad_id = ?').get(noradId);
}

export function getTlesBulk(noradIds) {
  const db = getDb();
  const placeholders = noradIds.map(() => '?').join(',');
  return db.prepare(`SELECT * FROM tles WHERE norad_id IN (${placeholders})`).all(...noradIds);
}

export function getAllTles() {
  const db = getDb();
  return db.prepare('SELECT norad_id, line1, line2 FROM tles').all();
}

export function getDbStats() {
  const db = getDb();
  const satCount = db.prepare('SELECT COUNT(*) as count FROM satellites').get();
  const tleCount = db.prepare('SELECT COUNT(*) as count FROM tles').get();
  const lastUpdate = db.prepare('SELECT MAX(updated_at) as last FROM tles').get();
  // OSCAR stats (safe — table may not exist on very old DBs)
  let oscarCount = 0;
  try {
    oscarCount = db.prepare('SELECT COUNT(*) as count FROM oscar_satellites').get().count;
  } catch { /* table doesn't exist yet */ }
  return {
    satellites: satCount.count,
    tles: tleCount.count,
    lastTleUpdate: lastUpdate.last,
    oscarSatellites: oscarCount,
  };
}

// ── OSCAR (WMO) instrument data ─────────────────────────────────────────

export function upsertOscarSatellites(satellites) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO oscar_satellites (oscar_id, acronym, fullname, description, space_agency, status, orbit, launch_date, instruments_json, updated_at)
    VALUES (@oscar_id, @acronym, @fullname, @description, @space_agency, @status, @orbit, @launch_date, @instruments_json, datetime('now'))
    ON CONFLICT(oscar_id) DO UPDATE SET
      acronym=excluded.acronym, fullname=excluded.fullname, description=excluded.description,
      space_agency=excluded.space_agency, status=excluded.status, orbit=excluded.orbit,
      launch_date=excluded.launch_date, instruments_json=excluded.instruments_json, updated_at=datetime('now')
  `);

  const upsertMany = db.transaction((rows) => {
    for (const row of rows) {
      stmt.run(row);
    }
  });

  upsertMany(satellites);
}

export function getOscarSatelliteCount() {
  const db = getDb();
  try {
    return db.prepare('SELECT COUNT(*) as count FROM oscar_satellites').get().count;
  } catch {
    return 0;
  }
}

/**
 * Look up OSCAR instrument data by matching satellite name.
 * Normalises names: uppercase, strips hyphens/underscores/spaces for fuzzy matching.
 */
export function getOscarDataByName(satName, satLaunchDate) {
  const db = getDb();
  if (!satName) return null;

  const normName = normaliseOscarName(satName);
  const all = db.prepare('SELECT * FROM oscar_satellites').all();

  // Pass 1: Exact normalised match on primary acronym
  for (const row of all) {
    if (normaliseOscarName(row.acronym) === normName) {
      return parseOscarRow(row);
    }
  }

  // Pass 2: Exact match on name extracted before parentheses
  //   e.g. "ALOS-4 (DAICHI-4)" → try matching just "ALOS4"
  for (const row of all) {
    const beforeParen = row.acronym.replace(/\s*\(.*\)$/, '');
    if (beforeParen !== row.acronym && normaliseOscarName(beforeParen) === normName) {
      return parseOscarRow(row);
    }
  }

  // Pass 3: Exact match on name inside parentheses
  //   e.g. "ALOS-4 (DAICHI-4)" → try matching just "DAICHI4"
  for (const row of all) {
    const parenMatch = row.acronym.match(/\(([^)]+)\)/);
    if (parenMatch && normaliseOscarName(parenMatch[1]) === normName) {
      return parseOscarRow(row);
    }
  }

  // Pass 4: Prefix match with scoring — prefer longest match, use launch date as tiebreaker
  const parsedLaunchDate = satLaunchDate ? parseLaunchDateISO(satLaunchDate) : null;
  let bestMatch = null;
  let bestScore = 0;

  for (const row of all) {
    const normAcronym = normaliseOscarName(row.acronym);
    // Also try the name before parentheses
    const beforeParen = row.acronym.replace(/\s*\(.*\)$/, '');
    const normBeforeParen = beforeParen !== row.acronym ? normaliseOscarName(beforeParen) : normAcronym;

    const candidates = [normAcronym, normBeforeParen];
    for (const candidate of candidates) {
      if (candidate === normName) continue; // already handled in passes 1-3

      const isPrefix = candidate.startsWith(normName) || normName.startsWith(candidate);
      if (!isPrefix) continue;

      // Score: longer overlap = better. Ratio of shorter/longer length.
      const shorter = Math.min(candidate.length, normName.length);
      const longer = Math.max(candidate.length, normName.length);
      let score = shorter / longer;

      // Bonus if launch dates match
      if (parsedLaunchDate && row.launch_date) {
        const oscarDate = parseOscarLaunchDate(row.launch_date);
        if (oscarDate && oscarDate === parsedLaunchDate) {
          score += 0.5; // strong bonus for matching launch date
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestMatch = row;
      }
    }
  }

  // Require at least 60% overlap for prefix matches (avoids "ALOS" matching "ALOS4")
  if (bestMatch && bestScore >= 0.6) {
    return parseOscarRow(bestMatch);
  }

  return null;
}

/**
 * Normalise a satellite name for fuzzy matching:
 * - Transliterate Greek letters (Φ→PHI, α→ALPHA, etc.)
 * - Replace µ (micro sign) with U
 * - Strip diacritics/accents (é→e, ô→o, ü→u, etc.)
 * - Uppercase, strip leading zeros, remove separators
 */
function normaliseOscarName(s) {
  // Greek letter transliteration
  const greekMap = {
    'Α': 'ALPHA', 'α': 'ALPHA', 'Β': 'BETA', 'β': 'BETA',
    'Γ': 'GAMMA', 'γ': 'GAMMA', 'Δ': 'DELTA', 'δ': 'DELTA',
    'Ε': 'EPSILON', 'ε': 'EPSILON', 'Ζ': 'ZETA', 'ζ': 'ZETA',
    'Η': 'ETA', 'η': 'ETA', 'Θ': 'THETA', 'θ': 'THETA',
    'Ι': 'IOTA', 'ι': 'IOTA', 'Κ': 'KAPPA', 'κ': 'KAPPA',
    'Λ': 'LAMBDA', 'λ': 'LAMBDA', 'Μ': 'MU', 'μ': 'MU',
    'Ν': 'NU', 'ν': 'NU', 'Ξ': 'XI', 'ξ': 'XI',
    'Ο': 'OMICRON', 'ο': 'OMICRON', 'Π': 'PI', 'π': 'PI',
    'Ρ': 'RHO', 'ρ': 'RHO', 'Σ': 'SIGMA', 'σ': 'SIGMA', 'ς': 'SIGMA',
    'Τ': 'TAU', 'τ': 'TAU', 'Υ': 'UPSILON', 'υ': 'UPSILON',
    'Φ': 'PHI', 'φ': 'PHI', 'Χ': 'CHI', 'χ': 'CHI',
    'Ψ': 'PSI', 'ψ': 'PSI', 'Ω': 'OMEGA', 'ω': 'OMEGA',
  };

  let result = '';
  for (const ch of s) {
    result += greekMap[ch] || ch;
  }

  // Replace µ (micro sign U+00B5) with U
  result = result.replace(/µ/g, 'U');

  // Strip diacritics: NFD decompose then remove combining marks
  result = result.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Strip parenthetical content for normalisation
  result = result.replace(/\s*\(.*\)$/, '');

  // Uppercase, split on separators, strip leading zeros, rejoin
  return result
    .toUpperCase()
    .split(/[-_\s]+/)
    .map(seg => /^0+\d+$/.test(seg) ? seg.replace(/^0+/, '') : seg)
    .join('');
}

/** Parse OSCAR launch_date like "01 Jul 2024", "≥2027", "TBD" → "YYYY-MM-DD" or null */
function parseOscarLaunchDate(dateStr) {
  if (!dateStr || dateStr.includes('TBD') || dateStr.includes('≥')) return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().substring(0, 10);
}

/** Parse space-track launch_date "2024-07-01" → "2024-07-01" */
function parseLaunchDateISO(dateStr) {
  if (!dateStr) return null;
  // Already ISO format from space-track
  const match = dateStr.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function parseOscarRow(row) {
  return {
    oscar_id: row.oscar_id,
    acronym: row.acronym,
    fullname: row.fullname,
    description: row.description,
    space_agency: row.space_agency,
    status: row.status,
    orbit: row.orbit,
    instruments: JSON.parse(row.instruments_json || '[]'),
  };
}
