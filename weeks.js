'use strict';

const TIME_ZONE = 'Europe/Berlin';
const WEEK_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value) {
  return String(value).padStart(2, '0');
}

function ymdFromUtcDate(date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function parseYmd(value) {
  const match = WEEK_PATTERN.exec(String(value || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day, 12));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, utc };
}

function berlinTodayYmd(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function addDaysYmd(ymd, days) {
  const parsed = parseYmd(ymd);
  if (!parsed) return null;
  const next = new Date(parsed.utc.getTime() + days * 24 * 60 * 60 * 1000);
  return ymdFromUtcDate(next);
}

function mondayOfYmd(ymd) {
  const parsed = parseYmd(ymd);
  if (!parsed) return null;
  const weekday = parsed.utc.getUTCDay();
  const offset = weekday === 0 ? 6 : weekday - 1;
  return addDaysYmd(ymd, -offset);
}

function currentMonday(now = new Date()) {
  return mondayOfYmd(berlinTodayYmd(now));
}

function normalizeWeek(raw, { fallbackToCurrent = true } = {}) {
  if (raw == null || String(raw).trim() === '') {
    return fallbackToCurrent ? currentMonday() : null;
  }
  const monday = mondayOfYmd(String(raw).trim());
  return monday;
}

function formatDayMonth(ymd) {
  const parsed = parseYmd(ymd);
  if (!parsed) return '';
  return `${pad(parsed.day)}.${pad(parsed.month)}.`;
}

function weekDates(monday) {
  const start = normalizeWeek(monday, { fallbackToCurrent: false });
  if (!start) return [];
  return Array.from({ length: 7 }, (_, index) => addDaysYmd(start, index));
}

module.exports = {
  TIME_ZONE,
  berlinTodayYmd,
  addDaysYmd,
  mondayOfYmd,
  currentMonday,
  normalizeWeek,
  formatDayMonth,
  weekDates,
  parseYmd,
};
