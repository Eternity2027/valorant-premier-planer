'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { addDaysYmd, currentMonday } = require('../weeks');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'premier-legacy-'));
const dbPath = path.join(tmpDir, 'legacy.db');
const port = 3458;
let child;

function waitForHealth(retries = 40) {
  return new Promise((resolve, reject) => {
    const attempt = async (left) => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/healthz`);
        if (response.ok) {
          resolve();
          return;
        }
      } catch (_error) {
        // server still starting
      }
      if (left <= 0) {
        reject(new Error('Server did not start'));
        return;
      }
      setTimeout(() => attempt(left - 1), 100);
    };
    attempt(retries);
  });
}

before(async () => {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE boards (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE players (
      board_id TEXT NOT NULL,
      name_key TEXT NOT NULL,
      display_name TEXT NOT NULL,
      slots TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (board_id, name_key)
    );
  `);
  const ts = new Date().toISOString();
  db.prepare('INSERT INTO boards (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
    'default',
    'Valorant Premier Team',
    ts,
    ts
  );
  db.prepare(
    'INSERT INTO players (board_id, name_key, display_name, slots, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('default', 'jett', 'Jett', JSON.stringify([38, 39, 86, 999, 'bad']), ts);
  db.prepare(
    'INSERT INTO players (board_id, name_key, display_name, slots, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('default', 'sage', 'Sage', '{not-json', ts);
  db.close();

  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: tmpDir,
      DB_PATH: dbPath,
      DATABASE_URL: '',
    },
    stdio: 'ignore',
  });
  await waitForHealth();
});

after(() => {
  if (child) child.kill('SIGTERM');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('legacy half-hour database rows load as hour slots without crashing', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/api/boards/default`);
  assert.equal(response.status, 200);
  const board = await response.json();
  assert.equal(board.name, 'Team Eternity');
  assert.equal(board.week, currentMonday());
  const jett = board.players.find((player) => player.name === 'Jett');
  const sage = board.players.find((player) => player.name === 'Sage');
  assert.deepEqual(jett.slots, [19, 43]);
  assert.deepEqual(sage.slots, []);

  const nextWeek = addDaysYmd(currentMonday(), 7);
  const other = await fetch(`http://127.0.0.1:${port}/api/boards/default?woche=${nextWeek}`).then((res) => res.json());
  assert.equal(other.week, nextWeek);
  assert.equal(other.players.length, 0);
});
