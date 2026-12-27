'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { addDaysYmd, currentMonday } = require('../weeks');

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
  assert.equal(empty.name, 'Team Eternity');
  assert.equal(empty.week, currentMonday());
  assert.equal(empty.players.length, 0);

  const saved = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Jett', slots: [19, 20, 21] }),
  }).then((res) => res.json());

  assert.equal(saved.players.length, 1);
  assert.deepEqual(saved.players[0].slots, [19, 20, 21]);

  const reloaded = await fetch(`http://127.0.0.1:${port}/api/boards/default`).then((res) => res.json());
  assert.equal(reloaded.players[0].name, 'Jett');
  assert.deepEqual(reloaded.players[0].slots, [19, 20, 21]);
});

test('hour slots reject out-of-range values and map legacy half-hour keys', async () => {
  const invalid = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Reyna', slots: [336] }),
  });
  assert.equal(invalid.status, 400);

  const mapped = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Reyna', slots: [38, 39, 200] }),
  });
  assert.equal(mapped.status, 200);
  const board = await mapped.json();
  const reyna = board.players.find((player) => player.name === 'Reyna');
  assert.deepEqual(reyna.slots, [19, 100]);
});

test('two weeks store independent availability', async () => {
  const weekA = currentMonday();
  const weekB = addDaysYmd(weekA, 7);

  const savedA = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Omen', slots: [19, 20], week: weekA }),
  }).then((res) => res.json());
  assert.equal(savedA.week, weekA);
  assert.deepEqual(savedA.players.find((player) => player.name === 'Omen').slots, [19, 20]);

  const savedB = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Omen', slots: [43, 44], week: weekB }),
  }).then((res) => res.json());
  assert.equal(savedB.week, weekB);
  assert.deepEqual(savedB.players.find((player) => player.name === 'Omen').slots, [43, 44]);

  const loadedA = await fetch(`http://127.0.0.1:${port}/api/boards/default?woche=${weekA}`).then((res) => res.json());
  const loadedB = await fetch(`http://127.0.0.1:${port}/api/boards/default?woche=${weekB}`).then((res) => res.json());
  assert.deepEqual(loadedA.players.find((player) => player.name === 'Omen').slots, [19, 20]);
  assert.deepEqual(loadedB.players.find((player) => player.name === 'Omen').slots, [43, 44]);
});

test('players with zero slots stay stored and do not remove other availability', async () => {
  const week = currentMonday();
  const savedFilled = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Sage', slots: [19, 20], week }),
  }).then((res) => res.json());
  assert.deepEqual(savedFilled.players.find((player) => player.name === 'Sage').slots, [19, 20]);

  const savedEmpty = await fetch(`http://127.0.0.1:${port}/api/boards/default/availability`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'gekrom', slots: [], week }),
  }).then((res) => res.json());
  const emptyPlayer = savedEmpty.players.find((player) => player.name === 'gekrom');
  const filledPlayer = savedEmpty.players.find((player) => player.name === 'Sage');
  assert.ok(emptyPlayer);
  assert.deepEqual(emptyPlayer.slots, []);
  assert.deepEqual(filledPlayer.slots, [19, 20]);

  const reloaded = await fetch(`http://127.0.0.1:${port}/api/boards/default?woche=${week}`).then((res) => res.json());
  assert.deepEqual(reloaded.players.find((player) => player.name === 'gekrom').slots, []);
  assert.deepEqual(reloaded.players.find((player) => player.name === 'Sage').slots, [19, 20]);
  assert.deepEqual(reloaded.players.find((player) => player.name === 'Jett').slots, [19, 20, 21]);
});

test('named boards can be created and loaded by id', async () => {
  const created = await fetch(`http://127.0.0.1:${port}/api/boards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Team B' }),
  });
  assert.equal(created.status, 201);
  const board = await created.json();
  assert.equal(board.id, 'team-b');

  const loaded = await fetch(`http://127.0.0.1:${port}/api/boards/team-b`).then((res) => res.json());
  assert.equal(loaded.name, 'Team B');
});
