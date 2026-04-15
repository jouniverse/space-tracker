import { Router } from 'express';
import { getSatellites, getSatelliteById, getAllSatellitesCatalog, getOscarDataByName } from '../db/database.js';

const router = Router();

// GET /api/satellites/catalog — lightweight list of ALL satellites (id, name, type, country)
router.get('/catalog', (req, res) => {
  const satellites = getAllSatellitesCatalog();
  res.json({ satellites, total: satellites.length });
});

// GET /api/satellites — paginated list with search/filter
router.get('/', (req, res) => {
  const { search, type, country, page = 1, limit = 100 } = req.query;
  const result = getSatellites({
    search: search || null,
    type: type || null,
    country: country || null,
    page: Math.max(1, parseInt(page, 10) || 1),
    limit: Math.min(500, Math.max(1, parseInt(limit, 10) || 100)),
  });
  res.json(result);
});

// GET /api/satellites/:noradId/oscar — OSCAR instrument data for a satellite
router.get('/:noradId/oscar', (req, res) => {
  const noradId = parseInt(req.params.noradId, 10);
  if (isNaN(noradId)) return res.status(400).json({ error: 'Invalid NORAD ID' });

  const sat = getSatelliteById(noradId);
  if (!sat) return res.status(404).json({ error: 'Satellite not found' });

  const oscar = getOscarDataByName(sat.name, sat.launch_date);
  if (!oscar) return res.json({ match: false, instruments: [] });

  res.json({ match: true, ...oscar });
});

// GET /api/satellites/:noradId — single satellite with TLE
router.get('/:noradId', (req, res) => {
  const noradId = parseInt(req.params.noradId, 10);
  if (isNaN(noradId)) return res.status(400).json({ error: 'Invalid NORAD ID' });

  const sat = getSatelliteById(noradId);
  if (!sat) return res.status(404).json({ error: 'Satellite not found' });

  res.json(sat);
});

export default router;
