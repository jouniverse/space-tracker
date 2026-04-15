import dotenv from 'dotenv';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cors from 'cors';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { existsSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirnameSelf = dirname(__filename);
dotenv.config({ path: join(__dirnameSelf, '..', '.env') });

import satellitesRouter from './routes/satellites.js';
import tleRouter from './routes/tle.js';
import passesRouter from './routes/passes.js';
import { startScheduler } from './services/scheduler.js';
import { getDbStats } from './db/database.js';

const __dirname = __dirnameSelf;
const PORT = parseInt(process.env.PORT || '3001', 10);
const isProduction = process.env.NODE_ENV === 'production';

// Validate required env vars
const required = ['SPACETRACK_USER', 'SPACETRACK_PASS'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

const app = express();

// Security & performance middleware
app.use(helmet({
  contentSecurityPolicy: isProduction ? undefined : false,
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());
app.use(cors({
  origin: isProduction ? false : ['http://localhost:3000'],
}));
app.use(express.json());

// API routes
app.use('/api/satellites', satellitesRouter);
app.use('/api/tle', tleRouter);
app.use('/api/passes', passesRouter);

// Health / status endpoint
app.get('/api/status', (req, res) => {
  const stats = getDbStats();
  res.json({
    status: 'ok',
    ...stats,
    uptime: process.uptime(),
  });
});

// Serve frontend in production
const distDir = join(__dirname, '..', 'dist');
if (isProduction && existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res) => {
    res.sendFile(join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`[server] Space Tracker API running on http://localhost:${PORT}`);
  startScheduler();
});
