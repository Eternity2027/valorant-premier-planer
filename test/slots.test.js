'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  convertLegacyHalfHourSlots,
  halfHourToHourSlot,
  normalizeStoredHourSlots,
  parseIncomingSlots,
} = require('../slots');

test('half-hour keys map onto the matching full hour', () => {
  assert.equal(halfHourToHourSlot(38), 19);
  assert.equal(halfHourToHourSlot(39), 19);
  assert.equal(halfHourToHourSlot(40), 20);
  assert.deepEqual(convertLegacyHalfHourSlots([38, 39, 40, 41]), [19, 20]);
});

test('stored hour slots stay intact and leftover half-hour keys are mapped', () => {
  assert.deepEqual(normalizeStoredHourSlots([19, 20, 21]), [19, 20, 21]);
  assert.deepEqual(normalizeStoredHourSlots([19, 200, 'nope', 999]), [19, 100]);
  assert.deepEqual(normalizeStoredHourSlots('not-json'), []);
});

test('incoming payloads accept hour slots and convert legacy half-hour arrays', () => {
  assert.deepEqual(parseIncomingSlots([19, 20, 21]), [19, 20, 21]);
  assert.deepEqual(parseIncomingSlots([38, 39, 40]), [38, 39, 40]);
  assert.deepEqual(parseIncomingSlots([38, 39, 200]), [19, 100]);
  assert.equal(parseIncomingSlots([336]), null);
  assert.equal(parseIncomingSlots('19'), null);
});
