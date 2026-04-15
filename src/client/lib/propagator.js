/**
 * Propagation engine — manages Web Worker and provides positions to views.
 */

import { getState, setState, on, emit } from './state.js';

let worker = null;
let propagationInterval = null;

export function initPropagator() {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

  worker.onmessage = (e) => {
    const msg = e.data;

    if (msg.type === 'ready') {
      console.log(`[propagator] Worker ready with ${msg.count} satellites`);
      emit('propagator:ready', msg.count);
      // Start propagation loop
      startPropagationLoop();
    }

    if (msg.type === 'positions') {
      const posMap = new Map();
      for (const p of msg.data) {
        posMap.set(p.id, p);
      }
      setState({ positions: posMap });
      emit('positions:updated', posMap);
    }

    if (msg.type === 'groundtrack') {
      emit('groundtrack:result', { norad_id: msg.norad_id, track: msg.track });
    }
  };

  worker.onerror = (err) => {
    console.error('[propagator] Worker error:', err);
  };
}

export function loadTles(tles) {
  if (!worker) initPropagator();
  worker.postMessage({ type: 'init', tles });
}

export function requestGroundTrack(noradId, timestamp) {
  if (!worker) return;
  worker.postMessage({ type: 'groundtrack', norad_id: noradId, timestamp, points: 180 });
}

function propagateNow() {
  if (!worker) return;
  const state = getState();
  worker.postMessage({ type: 'propagate', timestamp: state.simulationTime });
}

function startPropagationLoop() {
  if (propagationInterval) clearInterval(propagationInterval);

  // Update simulation time and propagate every second
  propagationInterval = setInterval(() => {
    const state = getState();
    if (state.isPlaying) {
      const newTime = state.simulationTime + (1000 * state.timeMultiplier);
      setState({ simulationTime: newTime });
    }
    propagateNow();
  }, 1000);

  // Initial propagation
  propagateNow();
}

export function stopPropagation() {
  if (propagationInterval) {
    clearInterval(propagationInterval);
    propagationInterval = null;
  }
}

export function destroyPropagator() {
  stopPropagation();
  if (worker) {
    worker.terminate();
    worker = null;
  }
}
