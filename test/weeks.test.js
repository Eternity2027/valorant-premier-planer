'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  addDaysYmd,
  currentMonday,
  formatDayMonth,
  mondayOfYmd,
  normalizeWeek,
  weekDates,
} = require('../weeks');

test('week helpers snap dates to Monday and format German day labels', () => {
  assert.equal(mondayOfYmd('2026-12-27'), '2026-12-21');
  assert.equal(mondayOfYmd('2026-12-28'), '2026-12-28');
  assert.equal(normalizeWeek('2026-12-30'), '2026-12-28');
  assert.equal(normalizeWeek('not-a-date', { fallbackToCurrent: false }), null);
  assert.equal(formatDayMonth('2026-12-28'), '28.12.');
  assert.deepEqual(weekDates('2026-12-28'), [
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ]);
  assert.equal(addDaysYmd(currentMonday(), 7) > currentMonday(), true);
});

test('week tab bar shows the current week plus the next 6 weeks', () => {
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(appJs, /const WEEK_WINDOW = 7;/);
});
