/**
 * Space Tracker — Main entry point
 * Bootstraps the app: loads data, initializes propagator, sets up routing.
 */

import { getState, setState, on, selectSatellite, setFilter, setObserver } from './lib/state.js';
import { getAllTles, getSatellites, getSatelliteCatalog, getStatus } from './lib/api.js';
import { initPropagator, loadTles, requestGroundTrack, destroyPropagator } from './lib/propagator.js';
import { initMap, destroyMap } from './views/map2d.js';
import { initGlobe, destroyGlobe } from './views/globe3d.js';
import { initDetails, destroyDetails } from './views/details.js';

// ── DOM refs ────────────────────────────────────────────
const viewContainer = document.getElementById('view-container');
const loadingScreen = document.getElementById('loading-screen');
const loadingStatus = document.getElementById('loading-status');
const searchInput = document.getElementById('search-input');
const satCountEl = document.getElementById('sat-count');
const statusBar = document.getElementById('status-bar');
const statusPct = document.getElementById('status-pct');
const statusLabel = document.getElementById('status-label');
const observerDisplay = document.getElementById('observer-display');
const btnSetObserver = document.getElementById('btn-set-observer');
const telemTime = document.getElementById('telem-time');
const telemSpeed = document.getElementById('telem-speed');
const telemSats = document.getElementById('telem-sats');
const telemTleAge = document.getElementById('telem-tle-age');
const btnTimePlay = document.getElementById('btn-time-play');
const btnTimeSlower = document.getElementById('btn-time-slower');
const btnTimeFaster = document.getElementById('btn-time-faster');
const btnTimeNow = document.getElementById('btn-time-now');

// ── View management ─────────────────────────────────────
let currentViewCleanup = null;
const viewInitializers = {
  map: initMap,
  globe: initGlobe,
  details: initDetails,
};
const viewDestructors = {
  map: destroyMap,
  globe: destroyGlobe,
  details: destroyDetails,
};

function switchView(viewName) {
  // Clean up current view
  if (currentViewCleanup) {
    const state = getState();
    const destructor = viewDestructors[state.currentView];
    if (destructor) destructor();
    currentViewCleanup = null;
  }

  setState({ currentView: viewName });

  // Update nav active states
  document.querySelectorAll('[data-view]').forEach(el => {
    el.classList.toggle('active', el.dataset.view === viewName);
  });

  // Clear view container (keep loading screen reference)
  const existingView = viewContainer.querySelector('.view-content');
  if (existingView) existingView.remove();

  // Create view content div
  const viewEl = document.createElement('div');
  viewEl.className = 'view-content';
  viewEl.style.cssText = 'position:absolute;inset:0;';
  viewContainer.appendChild(viewEl);

  // Initialize new view
  const initializer = viewInitializers[viewName];
  if (initializer) {
    currentViewCleanup = initializer(viewEl);
  }
}

// ── Hash Router ─────────────────────────────────────────
function handleRoute() {
  const hash = window.location.hash || '#/map';
  const path = hash.replace('#/', '');

  if (path.startsWith('details')) {
    const id = path.split('/')[1];
    if (id) selectSatellite(parseInt(id, 10));
    switchView('details');
  } else if (path === 'globe') {
    switchView('globe');
  } else {
    switchView('map');
  }
}

// ── Search ──────────────────────────────────────────────
let searchTimeout;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    setFilter('search', searchInput.value.trim());
  }, 250);
});

// ── Observer location ───────────────────────────────────
btnSetObserver.addEventListener('click', () => {
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setObserver({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          alt: pos.coords.altitude || 0,
        });
      },
      () => {
        // Fallback: prompt for manual input
        const lat = prompt('Enter latitude (e.g. 60.17):');
        const lng = prompt('Enter longitude (e.g. 24.94):');
        if (lat && lng) {
          setObserver({ lat: parseFloat(lat), lng: parseFloat(lng), alt: 0 });
        }
      }
    );
  }
});

// Update observer display
function updateObserverDisplay() {
  const obs = getState().observer;
  if (obs) {
    observerDisplay.textContent = `${obs.lat.toFixed(4)}°N ${obs.lng.toFixed(4)}°E`;
  } else {
    observerDisplay.textContent = 'NOT SET';
  }
}
on('observer:changed', updateObserverDisplay);
updateObserverDisplay();

// ── Time controls ───────────────────────────────────────
const SPEED_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 300, 600, 3600];

function updateSpeedDisplay() {
  const state = getState();
  const mult = state.timeMultiplier;
  telemSpeed.textContent = mult >= 1 ? `${mult}X` : `${mult}X`;

  const playIcon = btnTimePlay.querySelector('.material-symbols-outlined');
  playIcon.textContent = state.isPlaying ? 'pause' : 'play_arrow';
}

btnTimePlay.addEventListener('click', () => {
  const state = getState();
  setState({ isPlaying: !state.isPlaying });
  updateSpeedDisplay();
});

btnTimeSlower.addEventListener('click', () => {
  const state = getState();
  const idx = SPEED_STEPS.indexOf(state.timeMultiplier);
  if (idx > 0) {
    setState({ timeMultiplier: SPEED_STEPS[idx - 1] });
  } else if (idx === -1) {
    // Find nearest lower step
    const lower = SPEED_STEPS.filter(s => s < state.timeMultiplier).pop() || SPEED_STEPS[0];
    setState({ timeMultiplier: lower });
  }
  updateSpeedDisplay();
});

btnTimeFaster.addEventListener('click', () => {
  const state = getState();
  const idx = SPEED_STEPS.indexOf(state.timeMultiplier);
  if (idx >= 0 && idx < SPEED_STEPS.length - 1) {
    setState({ timeMultiplier: SPEED_STEPS[idx + 1] });
  } else if (idx === -1) {
    const higher = SPEED_STEPS.find(s => s > state.timeMultiplier) || SPEED_STEPS[SPEED_STEPS.length - 1];
    setState({ timeMultiplier: higher });
  }
  updateSpeedDisplay();
});

btnTimeNow.addEventListener('click', () => {
  setState({ simulationTime: Date.now(), timeMultiplier: 1, isPlaying: true });
  updateSpeedDisplay();
});

// ── Telemetry bar updates ───────────────────────────────
on('positions:updated', (posMap) => {
  telemSats.textContent = posMap.size;
});

setInterval(() => {
  const state = getState();
  const d = new Date(state.simulationTime);
  telemTime.textContent = d.toISOString().replace('T', ' ').substring(0, 19) + ' UTC';
  telemSpeed.textContent = `${state.timeMultiplier}X`;
}, 1000);

// ── Bootstrap ───────────────────────────────────────────
async function bootstrap() {
  try {
    // 1. Check backend status
    loadingStatus.textContent = 'CHECKING BACKEND STATUS...';
    const status = await getStatus();
    statusBar.style.width = '20%';
    statusPct.textContent = '20%';

    if (status.tles === 0) {
      loadingStatus.textContent = 'BACKEND SEEDING DATA... THIS MAY TAKE A FEW MINUTES';
      // Poll until data is available
      await waitForData();
    }

    // 2. Load full satellite catalog (lightweight: id, name, type, country)
    loadingStatus.textContent = 'LOADING SATELLITE CATALOG...';
    const catalogResult = await getSatelliteCatalog();
    setState({ satellites: catalogResult.satellites, totalSatellites: catalogResult.total });
    satCountEl.textContent = catalogResult.total;
    statusBar.style.width = '40%';
    statusPct.textContent = '40%';

    // 3. Load all TLEs
    loadingStatus.textContent = 'LOADING TLE DATA...';
    const tles = await getAllTles();
    const tleMap = new Map();
    for (const t of tles) {
      tleMap.set(t.norad_id, t);
    }
    setState({ tles: tleMap });
    statusBar.style.width = '60%';
    statusPct.textContent = '60%';

    // 4. Initialize propagation engine
    loadingStatus.textContent = 'INITIALIZING PROPAGATION ENGINE...';
    initPropagator();
    loadTles(tles);
    statusBar.style.width = '80%';
    statusPct.textContent = '80%';

    // 5. Wait for first propagation
    await new Promise((resolve) => {
      const unsub = on('positions:updated', () => {
        unsub();
        resolve();
      });
      // Timeout fallback
      setTimeout(resolve, 5000);
    });

    // 6. Ready
    setState({ dataLoaded: true, loading: false });
    statusBar.style.width = '100%';
    statusPct.textContent = '100%';
    statusLabel.textContent = 'NOMINAL';
    telemTleAge.textContent = formatTleAge(status.lastTleUpdate);

    // Hide loading, show view
    loadingScreen.style.display = 'none';
    handleRoute();
    window.addEventListener('hashchange', handleRoute);

  } catch (err) {
    console.error('[bootstrap] Failed:', err);
    loadingStatus.textContent = `ERROR: ${err.message}`;
    loadingStatus.style.color = 'var(--color-error)';
  }
}

async function waitForData() {
  for (let i = 0; i < 120; i++) { // wait up to 10 min
    await new Promise(r => setTimeout(r, 5000));
    const status = await getStatus();
    if (status.tles > 0) return;
    loadingStatus.textContent = `BACKEND SEEDING DATA... (${status.satellites} sats loaded)`;
  }
  throw new Error('Timed out waiting for backend data');
}

function formatTleAge(isoString) {
  if (!isoString) return 'UNKNOWN';
  const age = Date.now() - new Date(isoString).getTime();
  const hours = Math.floor(age / 3600000);
  if (hours < 1) return '<1H';
  if (hours < 24) return `${hours}H`;
  return `${Math.floor(hours / 24)}D`;
}

// Go
bootstrap();
