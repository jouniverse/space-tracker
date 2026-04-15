/**
 * Web Worker for bulk satellite propagation using satellite.js
 *
 * Messages IN:  { type: 'init', tles: [{norad_id, line1, line2}, ...] }
 *               { type: 'propagate', timestamp: number }
 * Messages OUT: { type: 'positions', data: Map-serialized [{id, lat, lng, alt, vx, vy, vz}, ...] }
 */

import * as satellite from 'satellite.js';

let satrecMap = new Map(); // norad_id -> satrec

self.onmessage = function (e) {
  const msg = e.data;

  if (msg.type === 'init') {
    satrecMap.clear();
    for (const tle of msg.tles) {
      try {
        const satrec = satellite.twoline2satrec(tle.line1, tle.line2);
        satrecMap.set(tle.norad_id, satrec);
      } catch {
        // skip invalid TLEs
      }
    }
    self.postMessage({ type: 'ready', count: satrecMap.size });
    return;
  }

  if (msg.type === 'propagate') {
    const date = new Date(msg.timestamp);
    const gmst = satellite.gstime(date);
    const positions = [];

    for (const [id, satrec] of satrecMap) {
      try {
        const pv = satellite.propagate(satrec, date);
        if (!pv.position || typeof pv.position === 'boolean') continue;

        const geo = satellite.eciToGeodetic(pv.position, gmst);
        positions.push({
          id,
          lat: satellite.radiansToDegrees(geo.latitude),
          lng: satellite.radiansToDegrees(geo.longitude),
          alt: geo.height,
          vx: pv.velocity.x,
          vy: pv.velocity.y,
          vz: pv.velocity.z,
        });
      } catch {
        // skip propagation errors (decayed etc)
      }
    }

    self.postMessage({ type: 'positions', data: positions, timestamp: msg.timestamp });
    return;
  }

  if (msg.type === 'groundtrack') {
    const { norad_id, timestamp, points } = msg;
    const satrec = satrecMap.get(norad_id);
    if (!satrec) {
      self.postMessage({ type: 'groundtrack', norad_id, track: [] });
      return;
    }

    // Estimate orbital period from mean motion (rev/day)
    const meanMotion = satrec.no * 1440 / (2 * Math.PI); // rev/day
    const periodMs = (86400 / meanMotion) * 1000;
    const halfPeriod = periodMs / 2;
    const step = periodMs / (points || 180);

    const track = [];
    for (let t = timestamp - halfPeriod; t <= timestamp + halfPeriod; t += step) {
      const d = new Date(t);
      try {
        const pv = satellite.propagate(satrec, d);
        if (!pv.position || typeof pv.position === 'boolean') continue;
        const gmst = satellite.gstime(d);
        const geo = satellite.eciToGeodetic(pv.position, gmst);
        track.push({
          lat: satellite.radiansToDegrees(geo.latitude),
          lng: satellite.radiansToDegrees(geo.longitude),
          alt: geo.height,
          time: t,
        });
      } catch {
        // skip
      }
    }

    self.postMessage({ type: 'groundtrack', norad_id, track });
    return;
  }
};
