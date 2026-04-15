# ORBITAL_SENTINEL - Space Tracker

Real-time satellite tracking application that visualises ~30,000+ orbiting objects on a 2D map and an interactive 3D globe. Data is sourced from [Space-Track.org](https://www.space-track.org/) and orbital positions are propagated client-side using SGP4.

## UI

#### All Satellites - _MAP_2D_

![UI MAP_2D All Satellites](./imgs/ui-1-x.png)

#### Eutelsat Hotbird 13E - _MAP_2D_

![UI MAP_2D Eutelsat Hotbird 13E](./imgs/ui-3-x.png)

#### Starlink-11688 - _GLOBE_3D_

![UI GLOBE_3D STARLINK-11688](./imgs/ui-7-x.png)

#### Cosmos 1019 - _GLOBE_3D_

![UI GLOBE_3D COSMOS 1019](./imgs/ui-8-x.png)

#### Cosmos 1019 - _DETAILS_

![UI DETAILS COSMOS 1019](./imgs/ui-9-x.png)

#### NOAA 21 - _DETAILS with INSTRUMENTS panel_

![UI DETAILS NOAA 21](./imgs/ui-11-x.png)

#### Mobile Views

![Mobile Views](./imgs/space-tracker-mobile-views.png)

## Walkthrough

A short walkthrough of the **Space Tracker** app is available [here](https://youtu.be/dqvTSxeVKwk). Find [old satellites](https://youtu.be/7tfIM5-s_WI) with **Space Tracker**, and see how to [track **_Artemis II (Integrity)_** lunar fly-by mission](https://youtu.be/tb8VAbx1TOc).

## Features

- **2D Map View** — Leaflet-based dark-themed map with canvas-rendered satellite markers, ground track projections, and type-based colour coding (payload / rocket body / debris)
- **3D Globe View** — CesiumJS globe with real-time satellite positions, orbital paths, and a resettable camera
- **Live Propagation** — SGP4 orbit propagation runs in a Web Worker, updating positions every second with adjustable time speed
- **Search & Filter** — Global search bar plus per-view filter chips (ALL / PAYLOAD / R/BODY / DEBRIS) that filter both the satellite list and the map/globe markers
- **Satellite Details** — Info overlay showing name, object type, altitude, velocity, and coordinates for the selected satellite
- **Instrument Data (OSCAR)** — Collapsible panel in the Details view showing mission description, agency, status, and onboard instruments for environmental satellites. Data sourced from the [WMO OSCAR/Space](https://space.oscar.wmo.int/) API (~1,025 satellites). The panel appears only for satellites that have a match in the OSCAR database
- **Automatic Data Updates** — Server-side cron job fetches fresh TLE data from Space-Track.org every 12 hours; OSCAR satellite data is also refreshed on the same schedule
- **Responsive Layout** — Desktop sidebar navigation with a collapsible satellite list panel; mobile bottom nav with full-screen map/globe

## Tech Stack

| Layer             | Technology                                                  |
| ----------------- | ----------------------------------------------------------- |
| Frontend          | Vanilla JavaScript (ES modules), Vite 6                     |
| 2D Map            | Leaflet 1.9 with CartoDB Dark Matter tiles                  |
| 3D Globe          | CesiumJS 1.140                                              |
| Orbit Propagation | satellite.js 5 (SGP4, running in a Web Worker)              |
| Backend           | Node.js, Express 4                                          |
| Database          | SQLite via better-sqlite3                                   |
| Data Source       | Space-Track.org REST API, WMO OSCAR/Space API               |
| Styling           | Custom CSS design system ("Tactical Mission Command" theme) |

## Prerequisites

- **Node.js** 18+ (tested with 20.x)
- **npm** 9+
- A free [Space-Track.org](https://www.space-track.org/auth/createAccount) account
- _(Optional)_ A [Cesium Ion](https://cesium.com/ion/) access token for terrain/imagery layers

## Setup

1. **Clone the repository** and navigate to the project:

   ```bash
   cd src
   ```

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Create the environment file** — copy `.env.example` or create `.env` in the `src/` directory:

   ```env
   # Required — Space-Track.org credentials
   SPACETRACK_USER=your_email@example.com
   SPACETRACK_PASS=your_password

   # Optional — Cesium Ion token (enables terrain and imagery layers on the 3D globe)
   CESIUM_ION_TOKEN=your_token_here
   VITE_CESIUM_ION_TOKEN=your_token_here

   # Server port (default: 3001)
   PORT=3001
   ```

4. **Seed the database** (first run only — downloads the full satellite catalogue and TLE data from Space-Track.org):

   ```bash
   npm run seed
   ```

   This takes a few minutes depending on your connection. The SQLite database is created in `data/space-tracker.db`.

5. **Start the development servers:**

   ```bash
   npm run dev
   ```

   This launches both the Express API server (port 3001) and the Vite dev server (port 3000) using `concurrently`.

6. **Open the app** at [http://localhost:3000](http://localhost:3000).

## Available Scripts

| Script               | Description                                               |
| -------------------- | --------------------------------------------------------- |
| `npm run dev`        | Start both backend and frontend in development mode       |
| `npm run dev:server` | Start only the Express API server (with `--watch`)        |
| `npm run dev:client` | Start only the Vite dev server                            |
| `npm run build`      | Build the frontend for production (`dist/`)               |
| `npm run start`      | Start the production server (serves built frontend + API) |
| `npm run seed`       | Seed the database from Space-Track.org                    |

## Project Structure

```
src/
├── client/                 # Frontend (Vite root)
│   ├── index.html          # App shell
│   ├── main.js             # Entry point — routing, data loading, time controls
│   ├── lib/
│   │   ├── api.js           # Fetch wrappers for backend API
│   │   ├── state.js         # Global state store with event emitter
│   │   ├── propagator.js    # Web Worker manager for SGP4 propagation
│   │   └── worker.js        # SGP4 propagation Web Worker
│   ├── views/
│   │   ├── map2d.js         # Leaflet 2D map view
│   │   ├── globe3d.js       # CesiumJS 3D globe view
│   │   └── details.js       # Satellite details view
│   └── styles/
│       ├── base.css         # Design tokens, reset, utilities
│       └── views.css        # Layout and component styles
├── server/
│   ├── index.js             # Express server entry point
│   ├── routes/
│   │   ├── satellites.js    # /api/satellites endpoints
│   │   ├── tle.js           # /api/tle endpoints
│   │   └── passes.js        # /api/passes endpoints
│   ├── services/
│   │   ├── spacetrack.js    # Space-Track.org API client
│   │   ├── oscar.js         # WMO OSCAR/Space API client
│   │   ├── scheduler.js     # Cron job for periodic TLE & OSCAR updates
│   │   └── passPredictor.js # Satellite pass prediction
│   └── db/
│       ├── database.js      # SQLite setup and queries
│       └── schema.sql       # Database schema (satellites, TLEs, OSCAR data)
├── data/                    # SQLite database (auto-created)
├── vite.config.js           # Vite configuration
├── package.json
└── .env                     # Environment variables (not committed)
```

## API Endpoints

| Endpoint                        | Description                                                     |
| ------------------------------- | --------------------------------------------------------------- |
| `GET /api/satellites/catalog`   | Lightweight catalogue of all satellites (NORAD ID, name, type)  |
| `GET /api/satellites/:id`       | Full details for a single satellite                             |
| `GET /api/satellites/:id/oscar` | OSCAR instrument/mission data for a satellite (matched by name) |
| `GET /api/tle/all`              | All TLE records                                                 |
| `GET /api/tle/:noradId`         | TLE for a specific satellite                                    |
| `GET /api/passes`               | Predicted passes for an observer location                       |
| `GET /api/status`               | Server health, DB stats, and last update timestamp              |

## Environment Variables

| Variable                | Required | Description                                             |
| ----------------------- | -------- | ------------------------------------------------------- |
| `SPACETRACK_USER`       | Yes      | Space-Track.org username (email)                        |
| `SPACETRACK_PASS`       | Yes      | Space-Track.org password                                |
| `CESIUM_ION_TOKEN`      | No       | Cesium Ion access token (server-side)                   |
| `VITE_CESIUM_ION_TOKEN` | No       | Cesium Ion access token (client-side, exposed via Vite) |
| `PORT`                  | No       | API server port (default: 3001)                         |

## OSCAR Integration

The app integrates with the [WMO OSCAR/Space](https://space.oscar.wmo.int/) (Observing Systems Capability Analysis and Review Tool) [API](https://space.oscar.wmo.int/apidoc/) to provide instrument and mission data for environmental and meteorological satellites. No API key is required.

- **~1,025 satellites** with mission descriptions, agency info, status, orbit type, and onboard instruments
- Data is fetched in paginated batches (30 per page) and stored in SQLite
- Satellites are matched between OSCAR and Space-Track.org by name (fuzzy matching with Greek letter transliteration and number normalisation)
- The INSTRUMENTS panel in the Details view only appears when a match is found
- OSCAR data is refreshed on the same 12-hour cron schedule as TLE data
- Designed to be non-critical: if the OSCAR API is unavailable, the rest of the app is unaffected

## License

All rights reserved. See [LICENSE](./LICENSE) file.

Private project — not licensed for redistribution.
