import express from 'express';
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import mongoose from 'mongoose';
import { createClient } from '@supabase/supabase-js';
import { INITIAL_LOTS } from '../src/data/initialLots.js';
import { checkIsReadOnly } from '../src/utils/lotPermissions.js';
import { InvalidLotInput, parseNewLot, parseBrix, parseDispatch, validLotId } from './lotValidation.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const DB_ENGINE = (process.env.DB_ENGINE || 'json').toLowerCase();

app.disable('x-powered-by');

// ---------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------

// Only the websites listed here may call this API from a browser.
// In Vercel, set CORS_ORIGINS to your site address, e.g. https://your-site.vercel.app
const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // No Origin header = same-site request or a tool like curl. Login is still required below.
      if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
  })
);
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Verifying a login only needs the public (publishable) key. The secret key is NOT used here.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const authClient =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

// Rejects every request that does not carry a valid Supabase login token.
async function requireAuth(req, res, next) {
  if (!authClient) {
    // Fail closed: if auth is not configured, nobody gets in.
    console.error('Auth not configured: set SUPABASE_URL and SUPABASE_ANON_KEY');
    return res.status(500).json({ error: 'Server auth is not configured' });
  }
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  try {
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data || !data.user) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }
    req.user = data.user;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Could not verify session' });
  }
}

// Every /api route below is protected. New routes added later are protected automatically.
app.use('/api', requireAuth, (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !checkIsReadOnly(req.user)) {
    return next();
  }
  return res.status(403).json({ error: 'Read-only account' });
});

const DB_FILE = path.resolve(process.cwd(), 'server/database.json');
function readJsonDb() {
  if (!fs.existsSync(DB_FILE)) {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(INITIAL_LOTS, null, 2), 'utf8');
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}
function writeJsonDb(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function updateJsonLot(id, fields) {
  const lots = readJsonDb();
  const index = lots.findIndex((lot) => lot.id === id);
  if (index === -1) return false;
  lots[index] = { ...lots[index], ...fields };
  writeJsonDb(lots);
  return true;
}

function lotNotFound(res) {
  return res.status(404).json({ error: 'Lot not found' });
}

function sendApiError(res, error) {
  if (error instanceof InvalidLotInput) return res.status(400).json({ error: error.message || 'Invalid lot data' });
  if (error?.code === 'ER_DUP_ENTRY' || error?.code === 11000) {
    return res.status(409).json({ error: 'Lot already exists' });
  }
  const reference = randomUUID();
  console.error('Lot API failed', reference);
  return res.status(500).json({ error: 'Could not complete the lot request', reference });
}

let mysqlPool = null;
async function initMySQL() {
  mysqlPool = mysql.createPool({
    host: process.env.MYSQL_HOST || 'localhost',
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'caneready_db',
    waitForConnections: true,
    connectionLimit: 10
  });
  await mysqlPool.query(
    'CREATE TABLE IF NOT EXISTS farm_lots (' +
    'id VARCHAR(32) PRIMARY KEY, hacienda VARCHAR(120), planter VARCHAR(120), ' +
    'sector VARCHAR(80), variety VARCHAR(80), cropClass VARCHAR(40), ' +
    'areaHa DOUBLE, expectedTcHa DOUBLE, plantingDate VARCHAR(20), ' +
    'cropAgeMonths DOUBLE, topBrix DOUBLE, bottomBrix DOUBLE, ' +
    'soilMoisture VARCHAR(60), lastSampled VARCHAR(20), svgPoints TEXT, ' +
    'labelPos JSON, dispatch JSON)'
  );
  const [rows] = await mysqlPool.query('SELECT COUNT(*) as count FROM farm_lots');
  if (rows[0].count === 0) {
    for (const lot of INITIAL_LOTS) {
      await mysqlPool.query(
        'INSERT INTO farm_lots VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          lot.id, lot.hacienda, lot.planter, lot.sector, lot.variety, lot.cropClass,
          lot.areaHa, lot.expectedTcHa, lot.plantingDate, lot.cropAgeMonths,
          lot.topBrix, lot.bottomBrix, lot.soilMoisture, lot.lastSampled,
          lot.svgPoints || null, JSON.stringify(lot.labelPos || null), JSON.stringify(lot.dispatch || null)
        ]
      );
    }
  }
  console.log('Connected to MySQL database');
}

let LotModel = null;
async function initMongoDB() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/caneready_db';
  await mongoose.connect(uri);
  const lotSchema = new mongoose.Schema({
    id: { type: String, required: true, unique: true },
    hacienda: String,
    planter: String,
    sector: String,
    variety: String,
    cropClass: String,
    areaHa: Number,
    expectedTcHa: Number,
    plantingDate: String,
    cropAgeMonths: Number,
    topBrix: Number,
    bottomBrix: Number,
    soilMoisture: String,
    lastSampled: String,
    svgPoints: String,
    labelPos: Object,
    dispatch: Object
  });
  LotModel = mongoose.models.FarmLot || mongoose.model('FarmLot', lotSchema);
  const count = await LotModel.countDocuments();
  if (count === 0) {
    await LotModel.insertMany(INITIAL_LOTS);
  }
  console.log('Connected to MongoDB database');
}

(async () => {
  try {
    if (DB_ENGINE === 'mysql') await initMySQL();
    else if (DB_ENGINE === 'mongodb') await initMongoDB();
    else {
      readJsonDb();
      console.log('Using local JSON database (server/database.json)');
    }
  } catch (err) {
    console.error('Database init warning, falling back to JSON store:', err.message);
  }
})();

app.get('/api/lots', async (req, res) => {
  try {
    if (DB_ENGINE === 'mysql' && mysqlPool) {
      const [rows] = await mysqlPool.query('SELECT * FROM farm_lots');
      return res.json(rows);
    }
    if (DB_ENGINE === 'mongodb' && LotModel) {
      const docs = await LotModel.find({}, { _id: 0, __v: 0 }).lean();
      return res.json(docs);
    }
    return res.json(readJsonDb());
  } catch (err) {
    sendApiError(res, err);
  }
});

app.post('/api/lots', async (req, res) => {
  try {
    const newLot = parseNewLot(req.body);
    if (DB_ENGINE === 'mysql' && mysqlPool) {
      await mysqlPool.query(
        'INSERT INTO farm_lots VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          newLot.id, newLot.hacienda, newLot.planter, newLot.sector, newLot.variety, newLot.cropClass,
          newLot.areaHa, newLot.expectedTcHa, newLot.plantingDate, newLot.cropAgeMonths,
          newLot.topBrix, newLot.bottomBrix, newLot.soilMoisture, newLot.lastSampled,
          newLot.svgPoints || null, JSON.stringify(newLot.labelPos || null), JSON.stringify(newLot.dispatch || null)
        ]
      );
      return res.status(201).json(newLot);
    }
    if (DB_ENGINE === 'mongodb' && LotModel) {
      await LotModel.create(newLot);
      return res.status(201).json(newLot);
    }
    const lots = readJsonDb();
    if (lots.some((lot) => lot.id === newLot.id)) return res.status(409).json({ error: 'Lot already exists' });
    const registeredLot = { ...newLot, createdAt: new Date().toISOString() };
    lots.unshift(registeredLot);
    writeJsonDb(lots);
    return res.status(201).json(registeredLot);
  } catch (err) {
    sendApiError(res, err);
  }
});

app.patch('/api/lots/:id/brix', async (req, res) => {
  try {
    const { id } = req.params;
    if (!validLotId(id)) throw new InvalidLotInput();
    const fields = parseBrix(req.body);
    const { topBrix, bottomBrix, lastSampled } = fields;

    if (DB_ENGINE === 'mysql' && mysqlPool) {
      const [result] = await mysqlPool.query(
        'UPDATE farm_lots SET topBrix = ?, bottomBrix = ?, lastSampled = ? WHERE id = ?',
        [topBrix, bottomBrix, lastSampled, id]
      );
      if (result.affectedRows === 0) return lotNotFound(res);
      return res.json({ id, topBrix, bottomBrix, lastSampled });
    }
    if (DB_ENGINE === 'mongodb' && LotModel) {
      const result = await LotModel.updateOne({ id }, { $set: fields });
      if (result.matchedCount === 0) return lotNotFound(res);
      return res.json({ id, topBrix, bottomBrix, lastSampled });
    }
    if (!updateJsonLot(id, fields)) return lotNotFound(res);
    return res.json({ id, topBrix, bottomBrix, lastSampled });
  } catch (err) {
    sendApiError(res, err);
  }
});

function parseStoredJsonObject(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function mergeStoredDispatch(existingLot, incoming) {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return incoming;
  const base = parseStoredJsonObject(existingLot?.dispatch);
  const labelPos = parseStoredJsonObject(existingLot?.labelPos ?? existingLot?.label_pos);
  const merged = { ...base };

  if (!Object.hasOwn(merged, 'scheduledDate')) {
    merged.scheduledDate = existingLot?.plannedHarvestDate ?? null;
  }
  if (!Object.hasOwn(merged, 'notes') && typeof existingLot?.harvestNotes === 'string') {
    merged.notes = existingLot.harvestNotes;
  }
  for (const key of ['contactNumber', 'association', 'barangay', 'city']) {
    const fallback = existingLot?.[key] ?? labelPos[key];
    if (!Object.hasOwn(merged, key) && typeof fallback === 'string') {
      merged[key] = fallback;
    }
  }
  const fallbackEntries = existingLot?.harvestEntries ?? labelPos.harvestEntries;
  if (!Object.hasOwn(merged, 'harvestEntries') && Array.isArray(fallbackEntries)) {
    merged.harvestEntries = fallbackEntries;
  }
  const fallbackMulti = existingLot?.multiCoordinates ?? labelPos.multiCoordinates;
  if (!Object.hasOwn(merged, 'multiCoordinates') && Array.isArray(fallbackMulti)) {
    merged.multiCoordinates = fallbackMulti;
  }
  if (!Object.hasOwn(merged, 'harvestOngoing') && existingLot?.harvestOngoing !== undefined) {
    merged.harvestOngoing = existingLot.harvestOngoing;
  }
  if (!Object.hasOwn(merged, 'harvestActivity') && Array.isArray(existingLot?.harvestActivity)) {
    merged.harvestActivity = existingLot.harvestActivity;
  }

  Object.assign(merged, incoming);
  if (merged.scheduledDate === null && !Object.hasOwn(incoming, 'precision') && !Object.hasOwn(incoming, 'week')) {
    merged.precision = 'exact';
    merged.week = null;
  } else if (merged.precision === 'exact' && !Object.hasOwn(incoming, 'week')) {
    merged.week = null;
  }
  return merged;
}

app.patch('/api/lots/:id/dispatch', async (req, res) => {
  try {
    const { id } = req.params;
    if (!validLotId(id)) throw new InvalidLotInput();
    if (
      !req.body || typeof req.body !== 'object' || Array.isArray(req.body) ||
      !Object.hasOwn(req.body, 'dispatch') || Object.keys(req.body).some((key) => key !== 'dispatch')
    ) {
      throw new InvalidLotInput();
    }

    let existingLot = null;
    if (DB_ENGINE === 'mysql' && mysqlPool) {
      const [rows] = await mysqlPool.query('SELECT labelPos, dispatch FROM farm_lots WHERE id = ?', [id]);
      if (!rows.length) return lotNotFound(res);
      existingLot = rows[0];
    } else if (DB_ENGINE === 'mongodb' && LotModel) {
      existingLot = await LotModel.findOne({ id }).lean();
      if (!existingLot) return lotNotFound(res);
    } else {
      existingLot = readJsonDb().find((lot) => lot.id === id);
      if (!existingLot) return lotNotFound(res);
    }

    const existingDispatch = parseStoredJsonObject(existingLot.dispatch);
    const existingLabelPos = parseStoredJsonObject(existingLot.labelPos ?? existingLot.label_pos);
    const existingEntries = existingDispatch.harvestEntries ?? existingLot.harvestEntries ?? existingLabelPos.harvestEntries ?? [];
    const mergedDispatch = mergeStoredDispatch(existingLot, req.body.dispatch);
    const fields = parseDispatch({ dispatch: mergedDispatch }, existingEntries);
    const { dispatch } = fields;

    if (DB_ENGINE === 'mysql' && mysqlPool) {
      const [result] = await mysqlPool.query(
        'UPDATE farm_lots SET dispatch = ? WHERE id = ?',
        [JSON.stringify(dispatch), id]
      );
      if (result.affectedRows === 0) return lotNotFound(res);
      return res.json({ id, dispatch });
    }
    if (DB_ENGINE === 'mongodb' && LotModel) {
      const result = await LotModel.updateOne({ id }, { $set: fields });
      if (result.matchedCount === 0) return lotNotFound(res);
      return res.json({ id, dispatch });
    }
    if (!updateJsonLot(id, fields)) return lotNotFound(res);
    return res.json({ id, dispatch });
  } catch (err) {
    sendApiError(res, err);
  }
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  return sendApiError(res, error);
});

// Comment out or remove the local listener for production
/*
app.listen(PORT, () => {
  console.log('CaneReadyPH API Server running at http://localhost:' + PORT + '/api/lots (Engine: ' + DB_ENGINE.toUpperCase() + ')');
});
*/

// Export the app for Vercel
export default app;
