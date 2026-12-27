'use strict';

const DAYS = 7;
const HOURS_PER_DAY = 24;
const HALF_HOURS_PER_DAY = 48;
const MAX_HOUR_SLOT = DAYS * HOURS_PER_DAY - 1;
const MAX_HALF_HOUR_SLOT = DAYS * HALF_HOURS_PER_DAY - 1;
const SLOT_SCHEMA_VERSION = 'hours-v1';

function toInteger(value) {
  const slot = Number(value);
  return Number.isInteger(slot) ? slot : null;
}

function parseSlotList(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_error) {
      return [];
    }
  }
  return [];
}

function halfHourToHourSlot(slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot > MAX_HALF_HOUR_SLOT) return null;
  const day = Math.floor(slot / HALF_HOURS_PER_DAY);
  const halfHour = slot % HALF_HOURS_PER_DAY;
  return day * HOURS_PER_DAY + Math.floor(halfHour / 2);
}

function uniqueSorted(slots) {
  return Array.from(new Set(slots)).sort((a, b) => a - b);
}

function convertLegacyHalfHourSlots(raw) {
  const mapped = [];
  for (const item of parseSlotList(raw)) {
    const slot = toInteger(item);
    const hourSlot = halfHourToHourSlot(slot);
    if (hourSlot != null) mapped.push(hourSlot);
  }
  return uniqueSorted(mapped);
}

function normalizeStoredHourSlots(raw) {
  const mapped = [];
  for (const item of parseSlotList(raw)) {
    const slot = toInteger(item);
    if (slot == null) continue;
    if (slot >= 0 && slot <= MAX_HOUR_SLOT) {
      mapped.push(slot);
      continue;
    }
    const hourSlot = halfHourToHourSlot(slot);
    if (hourSlot != null) mapped.push(hourSlot);
  }
  return uniqueSorted(mapped);
}

function parseIncomingSlots(raw) {
  if (!Array.isArray(raw)) return null;
  const ints = [];
  for (const item of raw) {
    const slot = toInteger(item);
    if (slot == null || slot < 0 || slot > MAX_HALF_HOUR_SLOT) return null;
    ints.push(slot);
  }
  const looksLegacy = ints.some((slot) => slot > MAX_HOUR_SLOT);
  if (looksLegacy) return convertLegacyHalfHourSlots(ints);
  return uniqueSorted(ints);
}

module.exports = {
  DAYS,
  HOURS_PER_DAY,
  HALF_HOURS_PER_DAY,
  MAX_HOUR_SLOT,
  MAX_HALF_HOUR_SLOT,
  SLOT_SCHEMA_VERSION,
  parseSlotList,
  halfHourToHourSlot,
  convertLegacyHalfHourSlots,
  normalizeStoredHourSlots,
  parseIncomingSlots,
};
