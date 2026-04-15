import * as satellite from 'satellite.js';

export function predictPasses({ line1, line2, lat, lng, alt = 0, hours = 24 }) {
  const satrec = satellite.twoline2satrec(line1, line2);
  const observerGd = {
    latitude: satellite.degreesToRadians(lat),
    longitude: satellite.degreesToRadians(lng),
    height: alt / 1000, // satellite.js expects km
  };

  const passes = [];
  const stepMs = 10 * 1000; // 10 second steps for scanning
  const fineStepMs = 1000; // 1 second for refining
  const durationMs = hours * 3600 * 1000;
  const startTime = Date.now();
  const endTime = startTime + durationMs;

  let inPass = false;
  let currentPass = null;
  let maxEl = 0;
  let maxElTime = null;

  for (let t = startTime; t <= endTime; t += stepMs) {
    const date = new Date(t);
    const posVel = satellite.propagate(satrec, date);
    if (!posVel.position) continue;

    const gmst = satellite.gstime(date);
    const ecf = satellite.eciToEcf(posVel.position, gmst);
    const lookAngles = satellite.ecfToLookAngles(observerGd, ecf);
    const elDeg = satellite.radiansToDegrees(lookAngles.elevation);
    const azDeg = satellite.radiansToDegrees(lookAngles.azimuth);

    if (elDeg > 0) {
      if (!inPass) {
        // Refine rise time
        let riseTime = date;
        for (let rt = t - stepMs; rt < t; rt += fineStepMs) {
          const rd = new Date(rt);
          const rpv = satellite.propagate(satrec, rd);
          if (!rpv.position) continue;
          const rg = satellite.gstime(rd);
          const recf = satellite.eciToEcf(rpv.position, rg);
          const rla = satellite.ecfToLookAngles(observerGd, recf);
          if (satellite.radiansToDegrees(rla.elevation) > 0) {
            riseTime = rd;
            break;
          }
        }

        inPass = true;
        currentPass = {
          rise: { time: riseTime.toISOString(), azimuth: azDeg },
          transit: null,
          set: null,
          maxElevation: elDeg,
        };
        maxEl = elDeg;
        maxElTime = date;
      }

      if (elDeg > maxEl) {
        maxEl = elDeg;
        maxElTime = date;
      }
    } else if (inPass) {
      // Refine set time
      let setTime = date;
      for (let st = t - stepMs; st < t; st += fineStepMs) {
        const sd = new Date(st);
        const spv = satellite.propagate(satrec, sd);
        if (!spv.position) continue;
        const sg = satellite.gstime(sd);
        const secf = satellite.eciToEcf(spv.position, sg);
        const sla = satellite.ecfToLookAngles(observerGd, secf);
        if (satellite.radiansToDegrees(sla.elevation) <= 0) {
          setTime = sd;
          break;
        }
      }

      // Get transit details
      const tpv = satellite.propagate(satrec, maxElTime);
      const tgmst = satellite.gstime(maxElTime);
      const tecf = satellite.eciToEcf(tpv.position, tgmst);
      const tla = satellite.ecfToLookAngles(observerGd, tecf);

      currentPass.transit = {
        time: maxElTime.toISOString(),
        azimuth: satellite.radiansToDegrees(tla.azimuth),
        elevation: maxEl,
      };
      currentPass.set = {
        time: setTime.toISOString(),
        azimuth: azDeg,
      };
      currentPass.maxElevation = maxEl;

      passes.push(currentPass);
      inPass = false;
      currentPass = null;
      maxEl = 0;
    }
  }

  return passes;
}
