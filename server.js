'use strict';

const path = require('node:path');
const express = require('express');
const { createStore, DEFAULT_BOARD_ID } = require('./store');
const { parseIncomingSlots } = require('./slots');
const { normalizeWeek } = require('./weeks');

const PORT = Number(process.env.PORT) || 3000;
const MAX_NAME_LENGTH = 32;
const MAX_BOARD_NAME_LENGTH = 60;

const store = createStore();

function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function normalizeBoardId(raw) {
  const id = String(raw || '').trim().toLowerCase();
  if (id === DEFAULT_BOARD_ID) return DEFAULT_BOARD_ID;
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(id)) return null;
  return id;
}

function normalizePlayerName(raw) {
  const name = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > MAX_NAME_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

function nameKey(name) {
  return name.toLocaleLowerCase('de-DE');
}

function parseSlots(raw) {
  return parseIncomingSlots(raw);
}

function resolveRequestWeek(raw) {
  if (raw == null || String(raw).trim() === '') return normalizeWeek('');
  return normalizeWeek(raw, { fallbackToCurrent: false });
}

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

app.get('/healthz', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get('/api/health', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.get(
  '/api/boards/:id',
  asyncHandler(async (req, res) => {
    const boardId = normalizeBoardId(req.params.id);
    if (!boardId) {
      res.status(400).json({ error: 'Ungültige Board-ID.' });
      return;
    }
    const week = resolveRequestWeek(req.query.week || req.query.woche);
    if (!week) {
      res.status(400).json({ error: 'Ungültige Woche.' });
      return;
    }
    let board = await store.readBoard(boardId, week);
    if (!board && boardId !== DEFAULT_BOARD_ID) {
      const fallbackName = boardId
        .split('-')
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
      board = await store.createBoard(boardId, fallbackName || boardId, week);
    }
    if (!board) {
      res.status(404).json({ error: 'Board nicht gefunden.' });
      return;
    }
    res.json(board);
  })
);

app.post(
  '/api/boards',
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > MAX_BOARD_NAME_LENGTH) {
      res.status(400).json({ error: 'Bitte einen Board-Namen mit höchstens 60 Zeichen angeben.' });
      return;
    }
    const requestedId = req.body?.id ? normalizeBoardId(req.body.id) : slugify(name);
    if (!requestedId || requestedId === DEFAULT_BOARD_ID) {
      res.status(400).json({ error: 'Dieser Board-Name kann nicht verwendet werden.' });
      return;
    }
    if (await store.getBoardRow(requestedId)) {
      res.status(409).json({ error: 'Ein Board mit diesem Namen existiert bereits.', id: requestedId });
      return;
    }
    const week = resolveRequestWeek(req.body?.week || req.body?.woche);
    if (!week) {
      res.status(400).json({ error: 'Ungültige Woche.' });
      return;
    }
    const board = await store.createBoard(requestedId, name, week);
    res.status(201).json(board);
  })
);

app.put(
  '/api/boards/:id/availability',
  asyncHandler(async (req, res) => {
    const boardId = normalizeBoardId(req.params.id);
    if (!boardId) {
      res.status(400).json({ error: 'Ungültige Board-ID.' });
      return;
    }
    if (!(await store.getBoardRow(boardId))) {
      if (boardId === DEFAULT_BOARD_ID) await store.ensureDefaultBoard();
      else await store.createBoard(boardId, boardId);
    }
    const week = resolveRequestWeek(req.body?.week || req.body?.woche || req.query.week || req.query.woche);
    if (!week) {
      res.status(400).json({ error: 'Ungültige Woche.' });
      return;
    }
    const playerName = normalizePlayerName(req.body?.playerName);
    const slots = parseSlots(req.body?.slots);
    if (!playerName) {
      res.status(400).json({ error: 'Bitte einen gültigen Spielernamen angeben.' });
      return;
    }
    if (!slots) {
      res.status(400).json({ error: 'Ungültige Zeitslots.' });
      return;
    }
    const board = await store.saveAvailability(boardId, week, nameKey(playerName), playerName, slots);
    res.json(board);
  })
);

app.get(['/board/:id', '/b/:id'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Nicht gefunden.' });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Interner Serverfehler.' });
});

async function start() {
  await store.init();
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Team Eternity Verfügbarkeit läuft auf http://127.0.0.1:${PORT} (${store.kind})`
    );
  });
  return server;
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Serverstart fehlgeschlagen:', error);
    process.exit(1);
  });
}

module.exports = { app, store, start, DEFAULT_BOARD_ID };
