/**
 * Satellite Details Panel
 */

import { getState, on, selectSatellite } from '../lib/state.js';
import { getSatellite, getPasses, getOscarData } from '../lib/api.js';

let listeners = [];
let updateInterval = null;

export function initDetails(container) {
  const state = getState();
  const selId = state.selectedSatelliteId;

  container.innerHTML = `
    <div style="height:100%;overflow-y:auto;padding:1.5rem;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;">
      <div id="details-content">
        ${selId ? '<p class="font-mono text-dim text-label-sm">LOADING SATELLITE DATA<span class="animate-blink">_</span></p>' : `
          <div class="flex items-center justify-center h-full" style="flex-direction:column;gap:1rem;min-height:400px;">
            <span class="material-symbols-outlined text-dim" style="font-size:48px;">satellite_alt</span>
            <p class="font-mono text-dim text-label-md">NO SATELLITE SELECTED</p>
            <p class="font-mono text-dim text-body-sm">Select a satellite from the map or globe view</p>
          </div>
        `}
      </div>
    </div>
  `;

  const unsub1 = on('satellite:selected', loadDetails);
  const unsub2 = on('positions:updated', updateLiveTelemetry);
  listeners = [unsub1, unsub2];

  if (selId) loadDetails(selId);

  return () => destroyDetails();
}

async function loadDetails(noradId) {
  const content = document.getElementById('details-content');
  if (!content || !noradId) return;

  content.innerHTML = '<p class="font-mono text-dim text-label-sm">LOADING<span class="animate-blink">_</span></p>';

  try {
    const sat = await getSatellite(noradId);
    renderDetails(content, sat);
  } catch (err) {
    content.innerHTML = `<p class="font-mono text-error text-label-sm">ERROR: ${err.message}</p>`;
  }
}

function renderDetails(container, sat) {
  const state = getState();
  const pos = state.positions.get(sat.norad_id);
  const speed = pos ? Math.sqrt(pos.vx ** 2 + pos.vy ** 2 + pos.vz ** 2) : null;

  // Parse TLE for orbital elements
  let orbitalElements = {};
  if (sat.line2) {
    orbitalElements = parseTleLine2(sat.line2);
  }

  container.innerHTML = `
    <!-- Header -->
    <div class="flex justify-between items-center mb-4">
      <div>
        <h1 class="font-headline text-primary text-headline-sm" style="letter-spacing:-0.02em;">${sat.name}</h1>
        <p class="font-mono text-dim text-label-sm">${sat.intl_des || '—'} · NORAD ${sat.norad_id}</p>
      </div>
      <span class="chip ${sat.object_type === 'PAYLOAD' ? 'chip-active' : sat.object_type === 'ROCKET BODY' ? 'chip-warning' : ''}">${sat.object_type || 'UNKNOWN'}</span>
    </div>

    <!-- Live Telemetry -->
    <div class="card ghost-border l-bracket p-4 mb-4">
      <p class="font-mono text-dim text-label-sm mb-2">LIVE_TELEMETRY</p>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:1rem;">
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">ALTITUDE</span>
          <div id="detail-alt" class="font-mono text-primary telemetry-value" style="font-size:1.125rem;">${pos ? pos.alt.toFixed(1) + ' KM' : '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">VELOCITY</span>
          <div id="detail-vel" class="font-mono text-secondary telemetry-value" style="font-size:1.125rem;">${speed ? speed.toFixed(3) + ' KM/S' : '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">GROUND SPD</span>
          <div id="detail-gspd" class="font-mono text-muted telemetry-value" style="font-size:1.125rem;">—</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">LATITUDE</span>
          <div id="detail-lat" class="font-mono text-muted" style="font-size:0.875rem;">${pos ? pos.lat.toFixed(4) + '°' : '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">LONGITUDE</span>
          <div id="detail-lng" class="font-mono text-muted" style="font-size:0.875rem;">${pos ? pos.lng.toFixed(4) + '°' : '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">EPOCH</span>
          <div id="detail-epoch" class="font-mono text-muted" style="font-size:0.875rem;">${sat.tle_epoch ? new Date(sat.tle_epoch).toISOString().substring(0, 10) : '—'}</div>
        </div>
      </div>
    </div>

    <!-- Orbital Elements -->
    <div class="card ghost-border p-4 mb-4">
      <p class="font-mono text-dim text-label-sm mb-2">ORBITAL_ELEMENTS</p>
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:0.75rem;">
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">INCLINATION</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${orbitalElements.inclination || sat.inclination?.toFixed(4) || '—'}°</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">ECCENTRICITY</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${orbitalElements.eccentricity || '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">APOGEE</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${sat.apogee ? sat.apogee.toFixed(0) + ' KM' : '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">PERIGEE</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${sat.perigee ? sat.perigee.toFixed(0) + ' KM' : '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">PERIOD</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${sat.period ? sat.period.toFixed(2) + ' MIN' : '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">RAAN</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${orbitalElements.raan || '—'}°</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">ARG PERIGEE</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${orbitalElements.argPerigee || '—'}°</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">MEAN ANOMALY</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${orbitalElements.meanAnomaly || '—'}°</div>
        </div>
      </div>
    </div>

    <!-- OSCAR Instruments (loaded async) -->
    <div id="oscar-instruments-panel"></div>

    <!-- Mission Info -->
    <div class="card ghost-border p-4 mb-4">
      <p class="font-mono text-dim text-label-sm mb-2">MISSION_LOG</p>
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:0.75rem;">
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">LAUNCH DATE</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${sat.launch_date || '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">LAUNCH SITE</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${sat.launch_site || '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">COUNTRY</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${sat.country || '—'}</div>
        </div>
        <div>
          <span class="font-mono text-dim" style="font-size:0.5625rem;">OBJECT TYPE</span>
          <div class="font-mono text-muted" style="font-size:0.875rem;">${sat.object_type || '—'}</div>
        </div>
      </div>
      ${sat.comment ? `<p class="font-mono text-dim" style="font-size:0.75rem;margin-top:0.75rem;">${sat.comment}</p>` : ''}
    </div>

    <!-- Pass Predictions -->
    <div class="card ghost-border p-4 mb-4">
      <p class="font-mono text-dim text-label-sm mb-2">NEXT_PASSES</p>
      <div id="detail-passes">
        <p class="font-mono text-dim text-body-sm">Set observer location to see pass predictions</p>
      </div>
    </div>

    <!-- Actions -->
    <div class="flex gap-2">
      <button class="btn-tactical flex-1" onclick="window.location.hash='#/map'">
        <span class="material-symbols-outlined" style="font-size:14px;">radar</span>
        VIEW_ON_MAP
      </button>
      <button class="btn-tactical flex-1" onclick="window.location.hash='#/globe'">
        <span class="material-symbols-outlined" style="font-size:14px;">language</span>
        VIEW_ON_GLOBE
      </button>
    </div>
  `;

  // Load pass predictions if observer is set
  const observer = getState().observer;
  if (observer) {
    loadPasses(sat.norad_id, observer);
  }

  // Load OSCAR instrument data (async, non-blocking)
  loadOscarData(sat.norad_id);
}

function stripHtmlDescription(html) {
  if (!html) return '';
  // Extract <li> items as bullet points
  const liRegex = /<li[^>]*>(.*?)<\/li>/gis;
  const items = [];
  let match;
  while ((match = liRegex.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    if (text) items.push(text);
  }
  if (items.length > 0) return items.join(' · ');
  // Fallback: strip all tags
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function loadOscarData(noradId) {
  const panel = document.getElementById('oscar-instruments-panel');
  if (!panel) return;

  try {
    const data = await getOscarData(noradId);
    if (!data.match || !data.instruments || data.instruments.length === 0) {
      // No OSCAR data — leave panel empty (hidden)
      return;
    }

    const instruments = data.instruments;
    const instrumentRows = instruments.map(si => {
      const inst = si.instrument || {};
      const classifications = (si.classification || []).join(', ') || '—';
      return `
        <tr>
          <td class="font-mono">${inst.name || '—'}</td>
          <td class="font-mono">${inst.instrumenttype || '—'}</td>
          <td class="font-mono">${classifications}</td>
          <td class="font-mono">${inst['providing-agency'] || '—'}</td>
        </tr>
      `;
    }).join('');

    const descriptionText = stripHtmlDescription(data.description);

    const collapsed = true;
    panel.innerHTML = `
      <div class="card ghost-border p-4 mb-4 oscar-panel">
        <div class="oscar-panel-header" style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
          <p class="font-mono text-dim text-label-sm" style="margin:0;">INSTRUMENTS <span class="oscar-badge">OSCAR</span></p>
          <span class="material-symbols-outlined oscar-chevron text-dim" style="font-size:16px;transition:transform 0.2s;">expand_more</span>
        </div>
        <div class="oscar-panel-body" style="display:${collapsed ? 'none' : 'block'};">
          <div class="oscar-meta" style="margin-top:0.75rem;margin-bottom:0.75rem;">
            ${data.fullname ? `<div><span class="font-mono text-dim oscar-label">NAME</span><span class="font-mono text-muted oscar-value">${escapeHtml(data.fullname)}</span></div>` : ''}
            ${data.space_agency ? `<div><span class="font-mono text-dim oscar-label">AGENCY</span><span class="font-mono text-muted oscar-value">${escapeHtml(data.space_agency)}</span></div>` : ''}
            ${data.status ? `<div><span class="font-mono text-dim oscar-label">STATUS</span><span class="font-mono text-muted oscar-value">${escapeHtml(data.status)}</span></div>` : ''}
            ${data.orbit ? `<div><span class="font-mono text-dim oscar-label">ORBIT</span><span class="font-mono text-muted oscar-value">${escapeHtml(data.orbit)}</span></div>` : ''}
          </div>
          ${descriptionText ? `<p class="font-mono text-dim oscar-description">${escapeHtml(descriptionText)}</p>` : ''}
          <table class="oscar-instruments-table">
            <thead>
              <tr>
                <th class="font-mono text-dim">INSTRUMENT</th>
                <th class="font-mono text-dim">TYPE</th>
                <th class="font-mono text-dim">CLASSIFICATION</th>
                <th class="font-mono text-dim">AGENCY</th>
              </tr>
            </thead>
            <tbody>
              ${instrumentRows}
            </tbody>
          </table>
          <p class="font-mono text-dim oscar-footnote">Source: WMO OSCAR/Space</p>
        </div>
      </div>
    `;

    // Toggle collapse
    const header = panel.querySelector('.oscar-panel-header');
    const body = panel.querySelector('.oscar-panel-body');
    const chevron = panel.querySelector('.oscar-chevron');
    header.addEventListener('click', () => {
      const isHidden = body.style.display === 'none';
      body.style.display = isHidden ? 'block' : 'none';
      chevron.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
    });
  } catch (err) {
    // Silently fail — OSCAR data is non-critical
    console.warn('[details] OSCAR data unavailable:', err.message);
  }
}

async function loadPasses(noradId, observer) {
  const passesEl = document.getElementById('detail-passes');
  if (!passesEl) return;

  passesEl.innerHTML = '<p class="font-mono text-dim text-label-sm">COMPUTING PASSES<span class="animate-blink">_</span></p>';

  try {
    const result = await getPasses({
      noradId,
      lat: observer.lat,
      lng: observer.lng,
      alt: observer.alt || 0,
      hours: 48,
    });

    if (result.passes.length === 0) {
      passesEl.innerHTML = '<p class="font-mono text-dim text-body-sm">NO VISIBLE PASSES IN NEXT 48H</p>';
      return;
    }

    passesEl.innerHTML = result.passes.slice(0, 5).map(pass => `
      <div class="ghost-border p-3" style="margin-bottom:0.5rem;">
        <div class="flex justify-between items-center">
          <span class="font-mono text-primary" style="font-size:0.75rem;">${new Date(pass.rise.time).toLocaleString()}</span>
          <span class="chip chip-active">MAX ${pass.maxElevation.toFixed(1)}°</span>
        </div>
        <div class="flex gap-4" style="margin-top:0.375rem;">
          <span class="font-mono text-dim" style="font-size:0.625rem;">RISE ${pass.rise.azimuth.toFixed(0)}° → TRANSIT ${pass.transit?.azimuth.toFixed(0) || '—'}° → SET ${pass.set?.azimuth.toFixed(0) || '—'}°</span>
        </div>
      </div>
    `).join('');
  } catch (err) {
    passesEl.innerHTML = `<p class="font-mono text-error text-body-sm">${err.message}</p>`;
  }
}

function updateLiveTelemetry() {
  const state = getState();
  if (state.currentView !== 'details' || !state.selectedSatelliteId) return;

  const pos = state.positions.get(state.selectedSatelliteId);
  if (!pos) return;

  const altEl = document.getElementById('detail-alt');
  const velEl = document.getElementById('detail-vel');
  const latEl = document.getElementById('detail-lat');
  const lngEl = document.getElementById('detail-lng');

  if (altEl) altEl.textContent = `${pos.alt.toFixed(1)} KM`;
  if (latEl) latEl.textContent = `${pos.lat.toFixed(4)}°`;
  if (lngEl) lngEl.textContent = `${pos.lng.toFixed(4)}°`;
  if (velEl) {
    const speed = Math.sqrt(pos.vx ** 2 + pos.vy ** 2 + pos.vz ** 2);
    velEl.textContent = `${speed.toFixed(3)} KM/S`;
  }
}

function parseTleLine2(line2) {
  try {
    return {
      inclination: line2.substring(8, 16).trim(),
      raan: line2.substring(17, 25).trim(),
      eccentricity: '0.' + line2.substring(26, 33).trim(),
      argPerigee: line2.substring(34, 42).trim(),
      meanAnomaly: line2.substring(43, 51).trim(),
      meanMotion: line2.substring(52, 63).trim(),
    };
  } catch {
    return {};
  }
}

export function destroyDetails() {
  for (const unsub of listeners) unsub();
  listeners = [];
  if (updateInterval) {
    clearInterval(updateInterval);
    updateInterval = null;
  }
}
