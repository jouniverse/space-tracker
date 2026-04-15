import { Router } from 'express';
import { getTle, getTlesBulk, getAllTles } from '../db/database.js';

const router = Router();

// GET /api/tle/all — all TLEs (for client bulk load)
router.get('/all', (req, res) => {
  const tles = getAllTles();
  res.json(tles);
});

// GET /api/tle/bulk?ids=25544,48274,... — multiple TLEs
router.get('/bulk', (req, res) => {
  const idsParam = req.query.ids;
  if (!idsParam) return res.status(400).json({ error: 'ids parameter required' });

  const ids = idsParam.split(',').map(id => parseInt(id.trim(), 10)).filter(id => !isNaN(id));
  if (ids.length === 0) return res.status(400).json({ error: 'No valid IDs provided' });
  if (ids.length > 500) return res.status(400).json({ error: 'Maximum 500 IDs per request' });

  const tles = getTlesBulk(ids);
  res.json(tles);
});

// GET /api/tle/:noradId — single TLE
router.get('/:noradId', (req, res) => {
  const noradId = parseInt(req.params.noradId, 10);
  if (isNaN(noradId)) return res.status(400).json({ error: 'Invalid NORAD ID' });

  const tle = getTle(noradId);
  if (!tle) return res.status(404).json({ error: 'TLE not found' });

  res.json(tle);
});

export default router;
