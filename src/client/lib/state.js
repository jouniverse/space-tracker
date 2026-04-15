/**
 * Centralized state + pub/sub event bus
 */

const listeners = new Map();

const state = {
  // Satellite data
  satellites: [],       // catalog from backend
  totalSatellites: 0,
  tles: new Map(),      // noradId -> { line1, line2 }
  positions: new Map(), // noradId -> { lat, lng, alt, vx, vy, vz }

  // Selection & UI
  selectedSatelliteId: null,
  currentView: 'map',  // 'map' | 'globe' | 'details'

  // Filters
  filters: {
    search: '',
    type: '',       // PAYLOAD, ROCKET BODY, DEBRIS
    regime: '',     // LEO, MEO, GEO
    country: '',
  },

  // Observer
  observer: JSON.parse(localStorage.getItem('st_observer') || 'null'),

  // Time control
  simulationTime: Date.now(),
  timeMultiplier: 1,
  isPlaying: true,

  // Status
  dataLoaded: false,
  loading: false,
};

export function getState() {
  return state;
}

export function setState(updates) {
  Object.assign(state, updates);

  for (const [key, value] of Object.entries(updates)) {
    emit(`state:${key}`, value);
  }
}

export function setFilter(key, value) {
  state.filters[key] = value;
  emit('filter:changed', state.filters);
}

export function selectSatellite(noradId) {
  state.selectedSatelliteId = noradId;
  emit('satellite:selected', noradId);
}

export function setObserver(observer) {
  state.observer = observer;
  if (observer) {
    localStorage.setItem('st_observer', JSON.stringify(observer));
  } else {
    localStorage.removeItem('st_observer');
  }
  emit('observer:changed', observer);
}

export function setSimulationTime(time) {
  state.simulationTime = time;
  emit('time:changed', time);
}

// Event bus
export function on(event, callback) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(callback);
  return () => off(event, callback);
}

export function off(event, callback) {
  const cbs = listeners.get(event);
  if (cbs) cbs.delete(callback);
}

export function emit(event, data) {
  const cbs = listeners.get(event);
  if (cbs) {
    for (const cb of cbs) {
      try { cb(data); } catch (e) { console.error(`Event handler error [${event}]:`, e); }
    }
  }
}
