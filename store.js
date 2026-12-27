'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  SLOT_SCHEMA_VERSION,
  convertLegacyHalfHourSlots,
  normalizeStoredHourSlots,
  parseSlotList,
} = require('./slots');

const DEFAULT_BOARD_ID = 'default';
const DEFAULT_BOARD_NAME = 'Team Eternity';
const LEGACY_DEFAULT_BOARD_NAME = 'Valorant Premier Team';

function nowIso() {
  return new Date().toISOString();
}

function parseSlots(raw) {
  return normalizeStoredHourSlots(parseSlotList(raw));
}

function toIso(value) {
  if (!value) return nowIso();
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapBoard(board, players) {
  return {
    id: board.id,
    name: board.name,
    createdAt: toIso(board.created_at),
    updatedAt: toIso(board.updated_at),
    players: players.map((row) => ({
      name: row.display_name,
      slots: parseSlots(row.slots),
      updatedAt: toIso(row.updated_at),
    })),
  };
}

function normalizeDatabaseUrl(raw) {
  return String(raw || '')
    .trim()
    .replace(/^postgres:\/\//i, 'postgresql://');
}

function hostnameFromUrl(databaseUrl) {
  try {
    return new URL(databaseUrl).hostname.toLowerCase();
  } catch (_error) {
    return '';
  }
}

function sslModeFromUrl(databaseUrl) {
  try {
    return (new URL(databaseUrl).searchParams.get('sslmode') || process.env.PGSSLMODE || '')
      .trim()
      .toLowerCase();
  } catch (_error) {
    return (process.env.PGSSLMODE || '').trim().toLowerCase();
  }
}

function isInternalPostgresHost(hostname) {
  if (!hostname) return false;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true;
  // Render internal hosts look like dpg-xxxxxxxx-a and have no public DNS suffix.
  if (!hostname.includes('.')) return true;
  if (hostname.endsWith('.internal') || hostname.includes('.internal.')) return true;
  return false;
}

function preferredSsl(databaseUrl) {
  const sslmode = sslModeFromUrl(databaseUrl);
  if (sslmode === 'disable') return false;
  if (sslmode === 'require' || sslmode === 'verify-ca' || sslmode === 'verify-full' || sslmode === 'prefer') {
    return { rejectUnauthorized: sslmode === 'verify-ca' || sslmode === 'verify-full' };
  }
  if (isInternalPostgresHost(hostnameFromUrl(databaseUrl))) return false;
  return { rejectUnauthorized: false };
}

function alternateSsl(ssl) {
  return ssl ? false : { rejectUnauthorized: false };
}

function createSqliteStore() {
  const { DatabaseSync } = require('node:sqlite');
  const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
  const dbPath = process.env.DB_PATH || path.join(dataDir, 'availability.db');
  fs.mkdirSync(dataDir, { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS boards (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS players (
      board_id TEXT NOT NULL,
      name_key TEXT NOT NULL,
      display_name TEXT NOT NULL,
      slots TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (board_id, name_key),
      FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const statements = {
    getBoard: db.prepare('SELECT id, name, created_at, updated_at FROM boards WHERE id = ?'),
    insertBoard: db.prepare(
      'INSERT INTO boards (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ),
    renameBoard: db.prepare('UPDATE boards SET name = ?, updated_at = ? WHERE id = ?'),
    touchBoard: db.prepare('UPDATE boards SET updated_at = ? WHERE id = ?'),
    listPlayers: db.prepare(
      'SELECT display_name, slots, updated_at FROM players WHERE board_id = ? ORDER BY display_name COLLATE NOCASE'
    ),
    listAllPlayerSlots: db.prepare('SELECT board_id, name_key, slots FROM players'),
    updatePlayerSlots: db.prepare(
      'UPDATE players SET slots = ? WHERE board_id = ? AND name_key = ?'
    ),
    getMeta: db.prepare('SELECT value FROM meta WHERE key = ?'),
    setMeta: db.prepare(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ),
    upsertPlayer: db.prepare(`
      INSERT INTO players (board_id, name_key, display_name, slots, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(board_id, name_key) DO UPDATE SET
        display_name = excluded.display_name,
        slots = excluded.slots,
        updated_at = excluded.updated_at
    `),
  };

  function migrateLegacySlotsIfNeeded() {
    const current = statements.getMeta.get('slot_schema');
    if (current && current.value === SLOT_SCHEMA_VERSION) return;
    for (const row of statements.listAllPlayerSlots.all()) {
      const converted = convertLegacyHalfHourSlots(row.slots);
      statements.updatePlayerSlots.run(JSON.stringify(converted), row.board_id, row.name_key);
    }
    statements.setMeta.run('slot_schema', SLOT_SCHEMA_VERSION);
  }

  return {
    kind: 'sqlite',
    async init() {
      migrateLegacySlotsIfNeeded();
      await this.ensureDefaultBoard();
    },
    async getBoardRow(boardId) {
      return statements.getBoard.get(boardId) || null;
    },
    async readBoard(boardId) {
      const board = statements.getBoard.get(boardId);
      if (!board) return null;
      return mapBoard(board, statements.listPlayers.all(boardId));
    },
    async createBoard(id, name) {
      const existing = statements.getBoard.get(id);
      if (existing) return this.readBoard(id);
      const ts = nowIso();
      statements.insertBoard.run(id, name, ts, ts);
      return this.readBoard(id);
    },
    async ensureDefaultBoard() {
      const existing = statements.getBoard.get(DEFAULT_BOARD_ID);
      const ts = nowIso();
      if (!existing) {
        statements.insertBoard.run(DEFAULT_BOARD_ID, DEFAULT_BOARD_NAME, ts, ts);
        return;
      }
      if (existing.name === LEGACY_DEFAULT_BOARD_NAME) {
        statements.renameBoard.run(DEFAULT_BOARD_NAME, ts, DEFAULT_BOARD_ID);
      }
    },
    async saveAvailability(boardId, nameKey, displayName, slots) {
      const ts = nowIso();
      statements.upsertPlayer.run(boardId, nameKey, displayName, JSON.stringify(slots), ts);
      statements.touchBoard.run(ts, boardId);
      return this.readBoard(boardId);
    },
    async close() {
      db.close();
    },
  };
}

async function connectPostgres(databaseUrl) {
  const { Pool } = require('pg');
  const normalized = normalizeDatabaseUrl(databaseUrl);
  const attempts = [preferredSsl(normalized), alternateSsl(preferredSsl(normalized))];
  let lastError;

  for (const ssl of attempts) {
    const pool = new Pool({
      connectionString: normalized,
      ssl,
      max: 5,
    });
    try {
      await pool.query('SELECT 1');
      return pool;
    } catch (error) {
      lastError = error;
      await pool.end().catch(() => {});
    }
  }

  throw lastError;
}

function createPostgresStore(databaseUrl) {
  let pool;

  return {
    kind: 'postgres',
    async init() {
      pool = await connectPostgres(databaseUrl);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS boards (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS players (
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          name_key TEXT NOT NULL,
          display_name TEXT NOT NULL,
          slots JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL,
          PRIMARY KEY (board_id, name_key)
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      `);
      await migratePostgresLegacySlots(pool);
      await this.ensureDefaultBoard();
    },
    async getBoardRow(boardId) {
      const result = await pool.query(
        'SELECT id, name, created_at, updated_at FROM boards WHERE id = $1',
        [boardId]
      );
      return result.rows[0] || null;
    },
    async readBoard(boardId) {
      const board = await this.getBoardRow(boardId);
      if (!board) return null;
      const players = await pool.query(
        'SELECT display_name, slots, updated_at FROM players WHERE board_id = $1 ORDER BY LOWER(display_name)',
        [boardId]
      );
      return mapBoard(board, players.rows);
    },
    async createBoard(id, name) {
      const existing = await this.getBoardRow(id);
      if (existing) return this.readBoard(id);
      const ts = nowIso();
      await pool.query(
        'INSERT INTO boards (id, name, created_at, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
        [id, name, ts, ts]
      );
      return this.readBoard(id);
    },
    async ensureDefaultBoard() {
      const ts = nowIso();
      await pool.query(
        'INSERT INTO boards (id, name, created_at, updated_at) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
        [DEFAULT_BOARD_ID, DEFAULT_BOARD_NAME, ts, ts]
      );
      await pool.query(
        'UPDATE boards SET name = $1, updated_at = $2 WHERE id = $3 AND name = $4',
        [DEFAULT_BOARD_NAME, ts, DEFAULT_BOARD_ID, LEGACY_DEFAULT_BOARD_NAME]
      );
    },
    async saveAvailability(boardId, nameKey, displayName, slots) {
      const ts = nowIso();
      await pool.query(
        `INSERT INTO players (board_id, name_key, display_name, slots, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, $5)
         ON CONFLICT (board_id, name_key) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           slots = EXCLUDED.slots,
           updated_at = EXCLUDED.updated_at`,
        [boardId, nameKey, displayName, JSON.stringify(slots), ts]
      );
      await pool.query('UPDATE boards SET updated_at = $1 WHERE id = $2', [ts, boardId]);
      return this.readBoard(boardId);
    },
    async close() {
      if (pool) await pool.end();
    },
  };
}

async function migratePostgresLegacySlots(pool) {
  const current = await pool.query('SELECT value FROM meta WHERE key = $1', ['slot_schema']);
  if (current.rows[0] && current.rows[0].value === SLOT_SCHEMA_VERSION) return;
  const players = await pool.query('SELECT board_id, name_key, slots FROM players');
  for (const row of players.rows) {
    const converted = convertLegacyHalfHourSlots(row.slots);
    await pool.query(
      'UPDATE players SET slots = $1::jsonb WHERE board_id = $2 AND name_key = $3',
      [JSON.stringify(converted), row.board_id, row.name_key]
    );
  }
  await pool.query(
    `INSERT INTO meta (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    ['slot_schema', SLOT_SCHEMA_VERSION]
  );
}

function createStore() {
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (databaseUrl) return createPostgresStore(databaseUrl);
  return createSqliteStore();
}

module.exports = {
  createStore,
  DEFAULT_BOARD_ID,
  DEFAULT_BOARD_NAME,
  LEGACY_DEFAULT_BOARD_NAME,
  preferredSsl,
  isInternalPostgresHost,
  normalizeDatabaseUrl,
};
