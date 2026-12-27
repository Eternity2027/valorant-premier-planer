'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'premier-availability-'));
const port = 3456;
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
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, 'test.db'),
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

test('healthz returns ok', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/healthz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

test('default board starts empty and persists player slots', async () => {
  const empty = await fetch(`http://127.0.0.1:${port}/api/boards/default`).then((res) => res.json());
  assert.equal(empty.id, 'default');
  assert.equal(empty.players.length, 0);

  const saved = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Jett', slots: [39, 40, 41] }),
  }).then((res) => res.json());

  assert.equal(saved.players.length, 1);
  assert.deepEqual(saved.players[0].slots, [39, 40, 41]);

  const reloaded = await fetch(`http://127.0.0.1:${port}/api/boards/default`).then((res) => res.json());
  assert.equal(reloaded.players[0].name, 'Jett');
  assert.deepEqual(reloaded.players[0].slots, [39, 40, 41]);
});

test('named boards can be created and loaded by id', async () => {
  const created = await fetch(`http://127.0.0.1:${port}/api/boards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Premier Team B' }),
  });
  assert.equal(created.status, 201);
  const board = await created.json();
  assert.equal(board.id, 'premier-team-b');

  const loaded = await fetch(`http://127.0.0.1:${port}/api/boards/premier-team-b`).then((res) => res.json());
  assert.equal(loaded.name, 'Premier Team B');
});
