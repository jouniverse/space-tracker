import { Router } from 'express';
import { getTle } from '../db/database.js';
import { predictPasses } from '../services/passPredictor.js';

const router = Router();

// GET /api/passes?noradId=25544&lat=60.17&lng=24.94&alt=0&hours=24
router.get('/', (req, res) => {
  const { noradId, lat, lng, alt = 0, hours = 24 } = req.query;

  if (!noradId || !lat || !lng) {
    return res.status(400).json({ error: 'noradId, lat, and lng parameters required' });
  }

  const nId = parseInt(noradId, 10);
  const latitude = parseFloat(lat);
  const longitude = parseFloat(lng);
  const altitude = parseFloat(alt);
  const duration = Math.min(72, Math.max(1, parseFloat(hours)));

  if (isNaN(nId) || isNaN(latitude) || isNaN(longitude)) {
    return res.status(400).json({ error: 'Invalid parameter values' });
  }

  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return res.status(400).json({ error: 'Coordinates out of range' });
  }

  const tle = getTle(nId);
  if (!tle) return res.status(404).json({ error: 'TLE not found for this satellite' });

  try {
    const passes = predictPasses({
      line1: tle.line1,
      line2: tle.line2,
      lat: latitude,
      lng: longitude,
      alt: altitude,
      hours: duration,
    });
    res.json({ noradId: nId, observer: { lat: latitude, lng: longitude, alt: altitude }, passes });
  } catch (err) {
    res.status(500).json({ error: 'Pass prediction failed', details: err.message });
  }
});

export default router;
