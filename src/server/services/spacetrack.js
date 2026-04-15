const BASE_URL = 'https://www.space-track.org';
const AUTH_URL = `${BASE_URL}/ajaxauth/login`;

let sessionCookie = null;
let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL = 2000; // 2s between requests (30/min limit)

async function throttle() {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < MIN_REQUEST_INTERVAL) {
    await new Promise(resolve => setTimeout(resolve, MIN_REQUEST_INTERVAL - elapsed));
  }
  lastRequestTime = Date.now();
}

async function authenticate() {
  const user = process.env.SPACETRACK_USER;
  const pass = process.env.SPACETRACK_PASS;

  if (!user || !pass) {
    throw new Error('SPACETRACK_USER and SPACETRACK_PASS must be set in .env');
  }

  const body = new URLSearchParams({ identity: user, password: pass });
  const res = await fetch(AUTH_URL, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    redirect: 'manual',
  });

  const cookies = res.headers.getSetCookie?.() || [];
  sessionCookie = cookies.map(c => c.split(';')[0]).join('; ');

  if (!sessionCookie) {
    throw new Error('Space-track.org authentication failed — no session cookie received');
  }

  console.log('[spacetrack] Authenticated successfully');
}

async function apiRequest(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    if (!sessionCookie) {
      await authenticate();
    }

    await throttle();

    try {
      const res = await fetch(url, {
        headers: { Cookie: sessionCookie },
      });

      if (res.status === 401 || res.status === 403) {
        console.log('[spacetrack] Session expired, re-authenticating...');
        sessionCookie = null;
        continue;
      }

      if (res.status === 429) {
        const retryAfter = parseInt(res.headers.get('retry-after') || '60', 10);
        console.warn(`[spacetrack] Rate limited, waiting ${retryAfter}s...`);
        await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
        continue;
      }

      if (!res.ok) {
        throw new Error(`Space-track API error: ${res.status} ${res.statusText}`);
      }

      return res;
    } catch (err) {
      if (attempt === retries) throw err;
      const delay = Math.min(1000 * Math.pow(2, attempt), 30000);
      console.warn(`[spacetrack] Attempt ${attempt} failed: ${err.message}. Retrying in ${delay}ms...`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

export async function fetchSatelliteCatalog() {
  console.log('[spacetrack] Fetching satellite catalog...');
  const url = `${BASE_URL}/basicspacedata/query/class/satcat/DECAY/null-val/CURRENT/Y/format/json`;
  const res = await apiRequest(url);
  const data = await res.json();
  console.log(`[spacetrack] Received ${data.length} satellites`);
  return data;
}

export async function fetchAllTles() {
  console.log('[spacetrack] Fetching all TLEs...');
  const url = `${BASE_URL}/basicspacedata/query/class/gp/decay_date/null-val/format/tle`;
  const res = await apiRequest(url);
  const text = await res.text();
  const lineCount = text.trim().split('\n').length;
  console.log(`[spacetrack] Received ${Math.floor(lineCount / 2)} TLEs`);
  return text;
}
