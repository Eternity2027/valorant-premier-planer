'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { preferredSsl, isInternalPostgresHost } = require('../store');

const databaseUrl = process.env.TEST_DATABASE_URL || '';
const port = 3457;
let child;

function waitForHealth(retries = 50) {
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
        reject(new Error('Postgres server did not start'));
        return;
      }
      setTimeout(() => attempt(left - 1), 100);
    };
    attempt(retries);
  });
}

test('Render internal hosts skip SSL and external hosts prefer SSL', () => {
  assert.equal(isInternalPostgresHost('dpg-abc123-a'), true);
  assert.equal(isInternalPostgresHost('localhost'), true);
  assert.equal(preferredSsl('postgresql://user:pass@dpg-abc123-a/premier'), false);
  assert.deepEqual(
    preferredSsl('postgresql://user:pass@dpg-abc123-a.frankfurt-postgres.render.com/premier'),
    { rejectUnauthorized: false }
  );
});

before(async () => {
  if (!databaseUrl) return;
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: databaseUrl,
    },
    stdio: 'ignore',
  });
  await waitForHealth();
});

after(() => {
  if (child) child.kill('SIGTERM');
});

test('postgres stores availability across process restarts', { skip: !databaseUrl }, async () => {
  const saved = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Sage', slots: [20, 21] }),
  }).then((res) => res.json());
  assert.equal(saved.players.some((player) => player.name === 'Sage'), true);

  child.kill('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 300));
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: databaseUrl,
    },
    stdio: 'ignore',
  });
  await waitForHealth();

  const reloaded = await fetch(`http://127.0.0.1:${port}/api/boards/default`).then((res) => res.json());
  const sage = reloaded.players.find((player) => player.name === 'Sage');
  assert.ok(sage);
  assert.deepEqual(sage.slots, [20, 21]);
});
