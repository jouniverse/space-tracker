/**
 * 3D Globe View — CesiumJS
 * Lazy-loaded: Cesium is only imported when the user navigates to this view.
 */

import { getState, on, selectSatellite, setFilter } from '../lib/state.js';
import { requestGroundTrack } from '../lib/propagator.js';

let viewer = null;
let pointCollection = null;
let orbitEntity = null;
let selectedEntity = null;
let screenHandler = null;
let listeners = [];
let cesiumLoaded = false;
let Cesium = null;
let defaultCameraView = null;

// Match CSS responsive breakpoint (portrait ≤1024 OR landscape iPad with touch ≤1366)
const MOBILE_QUERY = '(max-width: 1024px), (pointer: coarse) and (max-width: 1366px)';

export async function initGlobe(container) {
  container.innerHTML = `
    <div id="cesium-container" style="height:100%;position:absolute;top:0;left:0;right:0;bottom:0;overflow:hidden;"></div>
    <div class="info-overlay" id="globe-info-overlay" style="display:none;">
      <div class="card ghost-border l-bracket p-4">
        <div class="flex justify-between items-center mb-2">
          <span id="globe-info-name" class="font-mono text-primary text-label-lg" style="font-size:0.8125rem;font-weight:700;"></span>
          <span id="globe-info-type" class="chip" style="font-size:0.5rem;"></span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;">
          <div>
            <span class="font-mono text-dim text-label-sm">ALT</span>
            <div id="globe-info-alt" class="font-mono text-primary telemetry-value" style="font-size:0.8125rem;"></div>
          </div>
          <div>
            <span class="font-mono text-dim text-label-sm">VEL</span>
            <div id="globe-info-vel" class="font-mono text-secondary telemetry-value" style="font-size:0.8125rem;"></div>
          </div>
          <div>
            <span class="font-mono text-dim text-label-sm">LAT</span>
            <div id="globe-info-lat" class="font-mono text-muted" style="font-size:0.75rem;"></div>
          </div>
          <div>
            <span class="font-mono text-dim text-label-sm">LNG</span>
            <div id="globe-info-lng" class="font-mono text-muted" style="font-size:0.75rem;"></div>
          </div>
        </div>
      </div>
    </div>
    <div class="right-panel" id="globe-right-panel">
      <div class="p-4" style="border-bottom:1px solid rgba(60,73,76,0.15);">
        <div class="flex justify-between items-center mb-2">
          <span class="font-mono text-primary text-label-md">ACTIVE_TELEMETRY</span>
          <span id="globe-panel-sat-count" class="font-mono text-dim" style="font-size:0.625rem;">—</span>
        </div>
        <input id="globe-panel-search" class="input-field" style="font-size:0.6875rem;" placeholder="FILTER..." type="text" />
        <div class="flex gap-2" style="margin-top:0.5rem;flex-wrap:wrap;">
          <button class="chip chip-active globe-filter-chip" data-type="">ALL</button>
          <button class="chip globe-filter-chip" data-type="PAYLOAD">PAYLOAD</button>
          <button class="chip globe-filter-chip" data-type="ROCKET BODY">R/BODY</button>
          <button class="chip globe-filter-chip" data-type="DEBRIS">DEBRIS</button>
        </div>
      </div>
      <div class="sat-list" id="globe-sat-list"></div>
    </div>
    <button class="panel-toggle-btn" id="globe-panel-toggle" title="Toggle satellite list">
      <span class="material-symbols-outlined" style="font-size:16px;">menu</span>
    </button>
    <button class="globe-home-btn" id="globe-home-btn" title="Reset globe view">
      <span class="material-symbols-outlined" style="font-size:18px;">public</span>
    </button>
    <div id="globe-hover-tooltip" class="globe-tooltip" style="display:none;"></div>
  `;

  // Panel toggle
  const panelToggle = document.getElementById('globe-panel-toggle');
  const rightPanel = document.getElementById('globe-right-panel');
  panelToggle.addEventListener('click', () => {
    const wasCollapsed = rightPanel.classList.contains('collapsed');
    rightPanel.classList.toggle('collapsed');
    // Resize cesium container on desktop to center globe in visible area
    if (!window.matchMedia(MOBILE_QUERY).matches) {
      const cesiumEl = document.getElementById('cesium-container');
      if (wasCollapsed) {
        // Panel expanding: shrink container
        const panelWidth = rightPanel.offsetWidth || 340;
        cesiumEl.style.right = panelWidth + 'px';
      } else {
        // Panel collapsing: expand container to full width
        cesiumEl.style.right = '0';
      }
    }
    setTimeout(() => { if (viewer) viewer.resize(); }, 300);
  });
  // Collapse panel on mobile by default
  if (window.matchMedia(MOBILE_QUERY).matches) {
    rightPanel.classList.add('collapsed');
  }

  // Panel search
  const panelSearch = document.getElementById('globe-panel-search');
  let searchTimeout;
  panelSearch.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => renderGlobeSatelliteList(), 200);
  });

  // Filter chips
  document.querySelectorAll('.globe-filter-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.globe-filter-chip').forEach(c => c.classList.remove('chip-active'));
      chip.classList.add('chip-active');
      setFilter('type', chip.dataset.type);
    });
  });

  // Home button — reset to default globe view
  const homeBtn = document.getElementById('globe-home-btn');
  homeBtn.addEventListener('click', () => {
    if (viewer && Cesium && defaultCameraView) {
      viewer.camera.flyTo({
        destination: defaultCameraView.position,
        orientation: {
          heading: defaultCameraView.heading,
          pitch: defaultCameraView.pitch,
          roll: defaultCameraView.roll,
        },
        duration: 1.5,
      });
    }
  });

  // Lazy load Cesium
  if (!cesiumLoaded) {
    try {
      container.insertAdjacentHTML('beforeend', `
        <div id="cesium-loading" class="flex items-center justify-center h-full" style="position:absolute;inset:0;z-index:10;background:var(--color-surface);flex-direction:column;gap:1rem;">
          <span class="material-symbols-outlined text-primary animate-pulse-glow" style="font-size:36px;">language</span>
          <p class="font-mono text-primary text-label-sm">LOADING 3D ENGINE<span class="animate-blink">_</span></p>
        </div>
      `);

      // Set Cesium base URL BEFORE importing so workers/assets resolve correctly
      window.CESIUM_BASE_URL = '/cesium';

      Cesium = await import('cesium');

      // Load Cesium CSS
      if (!document.getElementById('cesium-css')) {
        const link = document.createElement('link');
        link.id = 'cesium-css';
        link.rel = 'stylesheet';
        link.href = '/cesium/Widgets/widgets.css';
        document.head.appendChild(link);
      }

      const token = import.meta.env?.VITE_CESIUM_ION_TOKEN || '';
      if (token) {
        Cesium.Ion.defaultAccessToken = token;
      }

      cesiumLoaded = true;
    } catch (err) {
      container.innerHTML = `
        <div class="flex items-center justify-center h-full" style="flex-direction:column;gap:1rem;">
          <span class="material-symbols-outlined text-error" style="font-size:36px;">error</span>
          <p class="font-mono text-error text-label-md">CESIUM_LOAD_FAILED</p>
          <p class="font-mono text-dim text-label-sm">${err.message}</p>
          <p class="font-mono text-dim text-body-sm" style="max-width:400px;text-align:center;">
            Install CesiumJS: npm install cesium<br/>
            And configure Vite to copy Cesium assets.
          </p>
        </div>
      `;
      return;
    }
  }

  // Remove loading indicator
  const loadingEl = document.getElementById('cesium-loading');
  if (loadingEl) loadingEl.remove();

  try {
    // Hidden container for Cesium credits (removes visible attribution)
    const creditDiv = document.createElement('div');
    creditDiv.style.display = 'none';
    container.appendChild(creditDiv);

    // Create Cesium viewer
    viewer = new Cesium.Viewer('cesium-container', {
      animation: false,
      baseLayerPicker: false,
      fullscreenButton: false,
      geocoder: false,
      homeButton: false,
      infoBox: false,
      navigationHelpButton: false,
      sceneModePicker: false,
      selectionIndicator: false,
      timeline: false,
      scene3DOnly: true,
      requestRenderMode: false,
      creditContainer: creditDiv,
    });

    // Dark Earth appearance
    viewer.scene.globe.enableLighting = true;
    viewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#0c141d');

    // Force correct sizing — shrink container to exclude right panel on desktop
    if (!window.matchMedia(MOBILE_QUERY).matches) {
      const cesiumEl = document.getElementById('cesium-container');
      const rightPanelEl = document.getElementById('globe-right-panel');
      const panelWidth = rightPanelEl?.offsetWidth || 340;
      cesiumEl.style.right = panelWidth + 'px';
    }
    viewer.resize();

    // Save default camera view for the home button
    defaultCameraView = {
      position: viewer.camera.position.clone(),
      heading: viewer.camera.heading,
      pitch: viewer.camera.pitch,
      roll: viewer.camera.roll,
    };

    // Create point collection for satellites
    pointCollection = viewer.scene.primitives.add(new Cesium.PointPrimitiveCollection());

    // Listen for position updates
    const unsub1 = on('positions:updated', renderGlobeSatellites);
    const unsub2 = on('satellite:selected', onGlobeSatelliteSelected);
    const unsub3 = on('groundtrack:result', onGlobeGroundTrackResult);
    const unsub4 = on('filter:changed', onGlobeFilterChanged);
    listeners = [unsub1, unsub2, unsub3, unsub4];

    // Click handler
    screenHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    screenHandler.setInputAction((click) => {
      const picked = viewer.scene.pick(click.position);
      if (picked?.primitive?._noradId) {
        selectSatellite(picked.primitive._noradId);
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    // Hover handler for tooltip
    const hoverTooltipEl = document.getElementById('globe-hover-tooltip');
    screenHandler.setInputAction((movement) => {
      const picked = viewer.scene.pick(movement.endPosition);
      if (picked?.primitive?._noradId) {
        const sat = getState().satellites.find(s => s.norad_id === picked.primitive._noradId);
        if (sat && hoverTooltipEl) {
          hoverTooltipEl.textContent = sat.name;
          hoverTooltipEl.style.display = 'block';
          hoverTooltipEl.style.left = (movement.endPosition.x + 15) + 'px';
          hoverTooltipEl.style.top = (movement.endPosition.y - 10) + 'px';
        }
      } else if (hoverTooltipEl) {
        hoverTooltipEl.style.display = 'none';
      }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    // Initial render if positions available
    const state = getState();
    if (state.positions.size > 0) {
      renderGlobeSatellites(state.positions);
    }
    if (state.dataLoaded) {
      renderGlobeSatelliteList();
    }

    // Ensure viewer fills container after layout settles
    requestAnimationFrame(() => {
      if (viewer && !viewer.isDestroyed()) viewer.resize();
    });

  } catch (err) {
    container.innerHTML = `
      <div class="flex items-center justify-center h-full" style="flex-direction:column;gap:1rem;">
        <span class="material-symbols-outlined text-error" style="font-size:36px;">error</span>
        <p class="font-mono text-error text-label-md">GLOBE_INIT_FAILED</p>
        <p class="font-mono text-dim text-label-sm">${err.message}</p>
      </div>
    `;
  }

  return () => destroyGlobe();
}

// Point mapping: norad_id -> point index in collection
let pointMap = new Map();

function renderGlobeSatellites(posMap) {
  if (!viewer || !Cesium || !pointCollection) return;

  const state = getState();
  const selectedId = state.selectedSatelliteId;
  const filters = state.filters;
  const satLookup = new Map();
  for (const s of state.satellites) {
    satLookup.set(s.norad_id, s);
  }

  // Clear and rebuild (simpler than updating individual points for 25k)
  pointCollection.removeAll();
  pointMap.clear();

  // Remove old selection entity
  if (selectedEntity) {
    viewer.entities.remove(selectedEntity);
    selectedEntity = null;
  }

  for (const [id, pos] of posMap) {
    const sat = satLookup.get(id);
    const objectType = sat?.object_type || '';
    const isSelected = id === selectedId;

    // Apply search filter
    if (filters.search) {
      const searchText = filters.search.toUpperCase();
      const satName = sat?.name?.toUpperCase() || '';
      if (!satName.includes(searchText) && !String(id).includes(filters.search)) {
        continue;
      }
    }

    // Apply type filter
    if (filters.type && objectType !== filters.type) {
      continue;
    }

    let color;
    if (isSelected) color = Cesium.Color.fromCssColorString('#00e639');
    else if (objectType === 'PAYLOAD') color = Cesium.Color.fromCssColorString('#00dbe7').withAlpha(0.8);
    else if (objectType === 'ROCKET BODY') color = Cesium.Color.fromCssColorString('#ffd799').withAlpha(0.6);
    else color = Cesium.Color.fromCssColorString('#869396').withAlpha(0.3);

    const point = pointCollection.add({
      position: Cesium.Cartesian3.fromDegrees(pos.lng, pos.lat, pos.alt * 1000),
      pixelSize: isSelected ? 10 : (objectType === 'PAYLOAD' ? 4 : 2.5),
      color,
      outlineColor: isSelected ? Cesium.Color.fromCssColorString('#00e639').withAlpha(0.5) : Cesium.Color.TRANSPARENT,
      outlineWidth: isSelected ? 3 : 0,
    });
    point._noradId = id;
    pointMap.set(id, point);

    // Add a pulsing selection ring for the selected satellite
    if (isSelected) {
      selectedEntity = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(pos.lng, pos.lat, pos.alt * 1000),
        ellipse: {
          semiMajorAxis: 80000,
          semiMinorAxis: 80000,
          material: Cesium.Color.TRANSPARENT,
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString('#00e639').withAlpha(0.7),
          outlineWidth: 2,
          height: pos.alt * 1000,
        },
      });
    }
  }

  updateGlobeInfoOverlay();
}

function onGlobeSatelliteSelected(noradId) {
  if (!viewer || !Cesium || !noradId) return;

  const state = getState();
  const pos = state.positions.get(noradId);
  if (pos) {
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(pos.lng, pos.lat, pos.alt * 1000 + 2000000),
      orientation: {
        heading: 0,
        pitch: Cesium.Math.toRadians(-45),
        roll: 0,
      },
      duration: 1.5,
    });
  }

  requestGroundTrack(noradId, state.simulationTime);
  updateGlobeInfoOverlay();
}

function onGlobeGroundTrackResult({ norad_id, track }) {
  if (!viewer || !Cesium || norad_id !== getState().selectedSatelliteId) return;

  // Remove previous orbit entity
  if (orbitEntity) {
    viewer.entities.remove(orbitEntity);
    orbitEntity = null;
  }

  if (track.length < 2) return;

  const positions = track.map(pt =>
    Cesium.Cartesian3.fromDegrees(pt.lng, pt.lat, pt.alt * 1000)
  );

  orbitEntity = viewer.entities.add({
    polyline: {
      positions,
      width: 1.5,
      material: new Cesium.PolylineGlowMaterialProperty({
        glowPower: 0.2,
        color: Cesium.Color.fromCssColorString('#00dbe7').withAlpha(0.7),
      }),
    },
  });
}

function updateGlobeInfoOverlay() {
  const overlay = document.getElementById('globe-info-overlay');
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
  document.getElementById('globe-info-name').textContent = sat.name;
  document.getElementById('globe-info-type').textContent = sat.object_type || '—';
  document.getElementById('globe-info-alt').textContent = `${pos.alt.toFixed(1)} KM`;
  const speed = Math.sqrt(pos.vx ** 2 + pos.vy ** 2 + pos.vz ** 2);
  document.getElementById('globe-info-vel').textContent = `${speed.toFixed(2)} KM/S`;
  document.getElementById('globe-info-lat').textContent = `${pos.lat.toFixed(4)}°`;
  document.getElementById('globe-info-lng').textContent = `${pos.lng.toFixed(4)}°`;
}

function onGlobeFilterChanged() {
  renderGlobeSatelliteList();
  // Re-render globe points with current positions to apply new filters
  const state = getState();
  if (state.positions.size > 0) {
    renderGlobeSatellites(state.positions);
  }
}

// ── Satellite list in right panel ────────────────────────
function renderGlobeSatelliteList() {
  const listEl = document.getElementById('globe-sat-list');
  const panelSearch = document.getElementById('globe-panel-search');
  const countEl = document.getElementById('globe-panel-sat-count');
  if (!listEl) return;

  const state = getState();
  const globalSearch = state.filters.search?.toUpperCase() || '';
  const localSearch = panelSearch?.value?.trim()?.toUpperCase() || '';
  const searchText = globalSearch || localSearch;

  let sats = state.satellites;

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

  listEl.querySelectorAll('.sat-list-item').forEach(el => {
    el.addEventListener('click', () => {
      selectSatellite(parseInt(el.dataset.id, 10));
    });
  });
}

export function destroyGlobe() {
  for (const unsub of listeners) unsub();
  listeners = [];
  pointMap.clear();

  if (screenHandler) {
    screenHandler.destroy();
    screenHandler = null;
  }
  if (orbitEntity && viewer) {
    viewer.entities.remove(orbitEntity);
    orbitEntity = null;
  }
  if (selectedEntity && viewer) {
    viewer.entities.remove(selectedEntity);
    selectedEntity = null;
  }
  if (pointCollection) {
    pointCollection.removeAll();
    pointCollection = null;
  }
  if (viewer && !viewer.isDestroyed()) {
    viewer.destroy();
    viewer = null;
  }
  defaultCameraView = null;
}
