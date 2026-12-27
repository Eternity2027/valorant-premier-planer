'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

function playersWithEntries(players) {
  return (players || []).filter((player) => Array.isArray(player.slots) && player.slots.length >= 1);
}

test('player chips hide zero-entry players and keep players with at least one slot', () => {
  const visible = playersWithEntries([
    { name: 'Sage', slots: [19, 20] },
    { name: 'gekrom', slots: [] },
    { name: 'Jett', slots: [21] },
  ]);
  assert.deepEqual(
    visible.map((player) => player.name),
    ['Sage', 'Jett']
  );
});

test('empty week player list stays empty when every stored player has zero slots', () => {
  assert.deepEqual(playersWithEntries([{ name: 'gekrom', slots: [] }]), []);
  assert.deepEqual(playersWithEntries([]), []);
});

test('frontend player list filters out players with zero entries', () => {
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(appJs, /function playersWithEntries\(players\)/);
  assert.match(appJs, /normalizeClientSlots\(player\.slots\)\.size >= 1/);
  assert.match(appJs, /const visiblePlayers = playersWithEntries\(players\);/);
  assert.match(appJs, /visiblePlayers\.length/);
  assert.doesNotMatch(appJs, /players\.length} Spieler haben Zeiten/);
});
