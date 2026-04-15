/**
 * 2D Satellite Map — Leaflet with canvas renderer
 */

import { getState, on, selectSatellite, setFilter } from '../lib/state.js';
import { requestGroundTrack } from '../lib/propagator.js';
import { getSatellites } from '../lib/api.js';

let map = null;
let canvasLayer = null;
let groundTrackLayer = null;
let selectedMarker = null;
let selectionRing = null;
let satPositionData = [];
let rightPanel = null;
let listeners = [];
let hoverTooltip = null;

// Match CSS responsive breakpoint (portrait ≤1024 OR landscape iPad with touch ≤1366)
const MOBILE_QUERY = '(max-width: 1024px), (pointer: coarse) and (max-width: 1366px)';

// Colors matching design system
const COLORS = {
  PAYLOAD: '#00dbe7',
  'ROCKET BODY': '#ffd799',
  DEBRIS: '#869396',
  SELECTED: '#00e639',
  GROUND_TRACK: '#00dbe7',
  GROUND_TRACK_PAST: 'rgba(0, 219, 231, 0.3)',
};

export function initMap(container) {
  // Create map wrapper + right panel
  container.innerHTML = `
    <div id="map-canvas" style="position:absolute;inset:0;z-index:1;"></div>
    <div class="info-overlay" id="map-info-overlay" style="display:none;">
      <div class="card ghost-border l-bracket p-4">
        <div class="flex justify-between items-center mb-2">
          <span id="map-info-name" class="font-mono text-primary text-label-lg" style="font-size:0.8125rem;font-weight:700;"></span>
          <span id="map-info-type" class="chip" style="font-size:0.5rem;"></span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;">
          <div>
            <span class="font-mono text-dim text-label-sm">ALT</span>
            <div id="map-info-alt" class="font-mono text-primary telemetry-value" style="font-size:0.8125rem;"></div>
          </div>
          <div>
            <span class="font-mono text-dim text-label-sm">VEL</span>
            <div id="map-info-vel" class="font-mono text-secondary telemetry-value" style="font-size:0.8125rem;"></div>
          </div>
          <div>
            <span class="font-mono text-dim text-label-sm">LAT</span>
            <div id="map-info-lat" class="font-mono text-muted" style="font-size:0.75rem;"></div>
          </div>
          <div>
            <span class="font-mono text-dim text-label-sm">LNG</span>
            <div id="map-info-lng" class="font-mono text-muted" style="font-size:0.75rem;"></div>
          </div>
        </div>
      </div>
    </div>
    <div class="right-panel" id="map-right-panel">
      <div class="p-4" style="border-bottom:1px solid rgba(60,73,76,0.15);">
        <div class="flex justify-between items-center mb-2">
          <span class="font-mono text-primary text-label-md">ACTIVE_TELEMETRY</span>
          <span id="panel-sat-count" class="font-mono text-dim" style="font-size:0.625rem;">—</span>
        </div>
        <input id="panel-search" class="input-field" style="font-size:0.6875rem;" placeholder="FILTER..." type="text" />
        <div class="flex gap-2" style="margin-top:0.5rem;flex-wrap:wrap;">
          <button class="chip chip-active filter-chip" data-type="">ALL</button>
          <button class="chip filter-chip" data-type="PAYLOAD">PAYLOAD</button>
          <button class="chip filter-chip" data-type="ROCKET BODY">R/BODY</button>
          <button class="chip filter-chip" data-type="DEBRIS">DEBRIS</button>
        </div>
      </div>
      <div class="sat-list" id="sat-list"></div>
    </div>
    <button class="panel-toggle-btn" id="map-panel-toggle" title="Toggle satellite list">
      <span class="material-symbols-outlined" style="font-size:16px;">menu</span>
    </button>
  `;

  // Mobile panel toggle
  const panelToggle = document.getElementById('map-panel-toggle');
  const mapRightPanel = document.getElementById('map-right-panel');
  panelToggle.addEventListener('click', () => {
    const wasCollapsed = mapRightPanel.classList.contains('collapsed');
    mapRightPanel.classList.toggle('collapsed');
    // Recenter map on desktop when panel is toggled
    if (map && !window.matchMedia(MOBILE_QUERY).matches) {
      const panelWidth = mapRightPanel.offsetWidth || 340;
      if (wasCollapsed) {
        // Panel expanding: shift center right to account for overlay
        map.panBy([panelWidth / 2, 0], { animate: true, duration: 0.3 });
      } else {
        // Panel collapsing: shift center back
        map.panBy([-panelWidth / 2, 0], { animate: true, duration: 0.3 });
      }
    }
  });
  // Collapse on mobile by default
  if (window.matchMedia(MOBILE_QUERY).matches) {
    mapRightPanel.classList.add('collapsed');
  }

  // Initialize Leaflet map
  const L = window.L;
  map = L.map('map-canvas', {
    center: [0, 0],
    zoom: 2,
    minZoom: 2,
    maxZoom: 12,
    zoomControl: false,
    attributionControl: false,
    preferCanvas: true,
    worldCopyJump: true,
  });

  // On desktop, offset map center to account for the right panel overlay
  setTimeout(() => {
    if (map && !window.matchMedia(MOBILE_QUERY).matches) {
      map.invalidateSize();
      const panelWidth = mapRightPanel.offsetWidth || 340;
      map.panBy([panelWidth / 2, 0], { animate: false });
    }
  }, 100);

  // Dark tile layer (CartoDB Dark Matter)
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png', {
    subdomains: 'abcd',
    maxZoom: 19,
  }).addTo(map);

  // Canvas layer for satellite dots (tolerance increases click hit area)
  canvasLayer = L.canvas({ padding: 0.5, tolerance: 10 });
  groundTrackLayer = L.layerGroup().addTo(map);

  // Tooltip for hovering over satellites
  hoverTooltip = L.tooltip({ permanent: false, direction: 'top', offset: [0, -10], className: 'sat-hover-tooltip' });

  // Hover handler for satellite names
  map.on('mousemove', (e) => {
    let found = false;
    const state = getState();
    const satLookup = new Map();
    for (const s of state.satellites) satLookup.set(s.norad_id, s);
    for (const [id, marker] of circleMarkers) {
      if (marker.getLatLng().distanceTo(e.latlng) < 100000 / Math.pow(2, map.getZoom())) {
        const sat = satLookup.get(id);
        if (sat) {
          hoverTooltip.setLatLng(e.latlng).setContent(`<span class="font-mono">${sat.name}</span>`).addTo(map);
          found = true;
          break;
        }
      }
    }
    if (!found) map.closeTooltip(hoverTooltip);
  });

  // Render satellites
  const unsub1 = on('positions:updated', renderSatellites);
  const unsub2 = on('satellite:selected', onSatelliteSelected);
  const unsub3 = on('groundtrack:result', onGroundTrackResult);
  const unsub4 = on('filter:changed', onFilterChanged);
  listeners = [unsub1, unsub2, unsub3, unsub4];

  // Panel search
  const panelSearch = document.getElementById('panel-search');
  let searchTimeout;
  panelSearch.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => renderSatelliteList(), 200);
  });

  // Filter chips
  document.querySelectorAll('.filter-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('chip-active'));
      chip.classList.add('chip-active');
      setFilter('type', chip.dataset.type);
    });
  });

  // Initial list render once we have data
  if (getState().dataLoaded) {
    renderSatelliteList();
  }

  return () => destroyMap();
}

// ── Satellite markers on canvas ──────────────────────────
let circleMarkers = new Map();

function renderSatellites(posMap) {
  if (!map) return;
  const L = window.L;
  const state = getState();
  const filters = state.filters;
  const selectedId = state.selectedSatelliteId;

  // Build lookup for satellite metadata
  const satLookup = new Map();
  for (const s of state.satellites) {
    satLookup.set(s.norad_id, s);
  }

  // Remove old markers
  for (const [id, marker] of circleMarkers) {
    if (!posMap.has(id)) {
      map.removeLayer(marker);
      circleMarkers.delete(id);
    }
  }

  for (const [id, pos] of posMap) {
    const sat = satLookup.get(id);
    const objectType = sat?.object_type || '';

    // Apply search filter
    if (filters.search) {
      const searchText = filters.search.toUpperCase();
      const satName = sat?.name?.toUpperCase() || '';
      if (!satName.includes(searchText) && !String(id).includes(filters.search)) {
        if (circleMarkers.has(id)) {
          map.removeLayer(circleMarkers.get(id));
          circleMarkers.delete(id);
        }
        continue;
      }
    }

    // Apply type filter
    if (filters.type && objectType !== filters.type) {
      if (circleMarkers.has(id)) {
        map.removeLayer(circleMarkers.get(id));
        circleMarkers.delete(id);
      }
      continue;
    }

    if (filters.regime) {
      const alt = pos.alt;
      const matchesRegime =
        (filters.regime === 'LEO' && alt < 2000) ||
        (filters.regime === 'MEO' && alt >= 2000 && alt < 35786) ||
        (filters.regime === 'GEO' && alt >= 35786);
      if (!matchesRegime) {
        if (circleMarkers.has(id)) {
          map.removeLayer(circleMarkers.get(id));
          circleMarkers.delete(id);
        }
        continue;
      }
    }

    const isSelected = id === selectedId;
    const color = isSelected ? COLORS.SELECTED : (COLORS[objectType] || COLORS.DEBRIS);
    const radius = isSelected ? 5 : (objectType === 'PAYLOAD' ? 2.5 : 1.5);

    if (circleMarkers.has(id)) {
      // Update position
      const marker = circleMarkers.get(id);
      marker.setLatLng([pos.lat, pos.lng]);
      marker.setStyle({ fillColor: color, radius });
    } else {
      // Create new marker
      const marker = L.circleMarker([pos.lat, pos.lng], {
        radius,
        fillColor: color,
        fillOpacity: isSelected ? 1 : (objectType === 'PAYLOAD' ? 0.8 : 0.4),
        stroke: false,
        renderer: canvasLayer,
        interactive: true,
      });
      marker.on('click', () => {
        selectSatellite(id);
      });
      marker.addTo(map);
      circleMarkers.set(id, marker);
    }

    // Draw selection ring around selected satellite
    if (isSelected) {
      if (selectionRing) map.removeLayer(selectionRing);
      selectionRing = L.circleMarker([pos.lat, pos.lng], {
        radius: 12,
        fillColor: 'transparent',
        fillOpacity: 0,
        color: '#00e639',
        weight: 2,
        opacity: 0.8,
        renderer: canvasLayer,
        interactive: false,
      }).addTo(map);
    }
  }

  // Update info overlay for selected satellite
  updateInfoOverlay();
}

function onSatelliteSelected(noradId) {
  if (!noradId || !map) return;

  const state = getState();
  const pos = state.positions.get(noradId);
  if (pos) {
    map.flyTo([pos.lat, pos.lng], Math.max(map.getZoom(), 4), { duration: 1 });
  }

  // Request ground track
  requestGroundTrack(noradId, state.simulationTime);

  // Update list selection
  document.querySelectorAll('.sat-list-item').forEach(el => {
    el.classList.toggle('selected', parseInt(el.dataset.id) === noradId);
  });

  updateInfoOverlay();
}

// Split coordinate array at date-line crossings to avoid spurious lines
function splitAtDateLine(coords) {
  if (coords.length < 2) return [coords];
  const segments = [];
  let current = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    if (Math.abs(coords[i][1] - coords[i - 1][1]) > 180) {
      if (current.length > 1) segments.push(current);
      current = [];
    }
    current.push(coords[i]);
  }
  if (current.length > 1) segments.push(current);
  return segments;
}

function onGroundTrackResult({ norad_id, track }) {
  if (!map || norad_id !== getState().selectedSatelliteId) return;
  const L = window.L;

  groundTrackLayer.clearLayers();
  if (track.length < 2) return;

  const now = getState().simulationTime;

  // Split into past and future segments
  const pastCoords = [];
  const futureCoords = [];

  for (const pt of track) {
    const coord = [pt.lat, pt.lng];
    if (pt.time <= now) pastCoords.push(coord);
    else futureCoords.push(coord);
  }

  // Draw past track (dimmer) — split at date line to avoid wraparound lines
  // Use the same canvas renderer as satellite markers to avoid a second canvas that blocks clicks
  for (const seg of splitAtDateLine(pastCoords)) {
    L.polyline(seg, {
      color: COLORS.GROUND_TRACK_PAST,
      weight: 1.5,
      dashArray: '4 4',
      interactive: false,
      renderer: canvasLayer,
    }).addTo(groundTrackLayer);
  }

  // Draw future track — split at date line
  for (const seg of splitAtDateLine(futureCoords)) {
    L.polyline(seg, {
      color: COLORS.GROUND_TRACK,
      weight: 1.5,
      dashArray: '6 3',
      interactive: false,
      renderer: canvasLayer,
    }).addTo(groundTrackLayer);
  }
}

function updateInfoOverlay() {
  const overlay = document.getElementById('map-info-overlay');
  if (!overlay) return;

  const state = getState();
  const selId = state.selectedSatelliteId;
  if (!selId) {
    overlay.style.display = 'none';
    return;
  }

  const pos = state.positions.get(selId);
  const sat = state.satellites.find(s => s.norad_id === selId);
  if (!pos || !sat) {
    overlay.style.display = 'none';
    return;
  }

  overlay.style.display = 'block';
  document.getElementById('map-info-name').textContent = sat.name;
  document.getElementById('map-info-type').textContent = sat.object_type || '—';
  document.getElementById('map-info-alt').textContent = `${pos.alt.toFixed(1)} KM`;
  const speed = Math.sqrt(pos.vx ** 2 + pos.vy ** 2 + pos.vz ** 2);
  document.getElementById('map-info-vel').textContent = `${speed.toFixed(2)} KM/S`;
  document.getElementById('map-info-lat').textContent = `${pos.lat.toFixed(4)}°`;
  document.getElementById('map-info-lng').textContent = `${pos.lng.toFixed(4)}°`;
}

function onFilterChanged() {
  renderSatelliteList();
  // Re-render map markers with current positions to apply new filters
  const state = getState();
  if (state.positions.size > 0) {
    renderSatellites(state.positions);
  }
}

// ── Satellite list in right panel ────────────────────────
async function renderSatelliteList() {
  const listEl = document.getElementById('sat-list');
  const panelSearch = document.getElementById('panel-search');
  const countEl = document.getElementById('panel-sat-count');
  if (!listEl) return;

  const state = getState();
  const globalSearch = state.filters.search?.toUpperCase() || '';
  const localSearch = panelSearch?.value?.trim()?.toUpperCase() || '';
  const searchText = globalSearch || localSearch;

  let sats = state.satellites;

  // Filter
  if (state.filters.type) {
    sats = sats.filter(s => s.object_type === state.filters.type);
  }
  if (searchText) {
    sats = sats.filter(s =>
      s.name.toUpperCase().includes(searchText) ||
      String(s.norad_id).includes(searchText)
    );
  }

  countEl.textContent = `${sats.length} OBJECTS`;

  // Only render first 200 for performance
  const visible = sats.slice(0, 200);
  listEl.innerHTML = visible.map(sat => {
    const pos = state.positions.get(sat.norad_id);
    const dotClass = sat.object_type === 'PAYLOAD' ? 'sat-dot-payload'
      : sat.object_type === 'ROCKET BODY' ? 'sat-dot-rocket' : 'sat-dot-debris';
    const altText = pos ? `${pos.alt.toFixed(0)} KM` : '—';
    const isSelected = sat.norad_id === state.selectedSatelliteId;

    return `
      <div class="sat-list-item ${isSelected ? 'selected' : ''}" data-id="${sat.norad_id}">
        <div class="sat-dot ${dotClass}"></div>
        <div style="min-width:0;flex:1;">
          <div class="sat-name truncate">${sat.name}</div>
          <div class="sat-meta">${sat.norad_id} · ${altText}</div>
        </div>
      </div>
    `;
  }).join('');

  // Click handlers
  listEl.querySelectorAll('.sat-list-item').forEach(el => {
    el.addEventListener('click', () => {
      selectSatellite(parseInt(el.dataset.id, 10));
    });
  });
}

export function destroyMap() {
  for (const unsub of listeners) unsub();
  listeners = [];

  for (const [, marker] of circleMarkers) {
    map?.removeLayer(marker);
  }
  circleMarkers.clear();
  if (selectionRing) { map?.removeLayer(selectionRing); selectionRing = null; }

  if (groundTrackLayer) groundTrackLayer.clearLayers();
  hoverTooltip = null;
  if (map) {
    map.remove();
    map = null;
  }
  canvasLayer = null;
  groundTrackLayer = null;
}
