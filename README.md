# Team Eternity – Verfügbarkeit

Klick-&-Ziehen-Raster (When2meet-Stil) für die Terminfindung von Team Eternity.

## Funktionen

- Wochenraster von Montag bis Sonntag in 1-Stunden-Slots
- Wochen-Tabs mit Montagsdatum, eigene Verfügbarkeit pro Woche (`?woche=YYYY-MM-DD`)
- Standardansicht 14:00–24:00, umschaltbar auf 00:00–24:00
- Verfügbarkeit per Klick und Ziehen markieren, ohne Checkboxen
- Team-Übersicht mit fester Farbcodierung: Weiß = 0, Gelb = 1–4, Grün = 5+
- Persistente Speicherung in PostgreSQL (`DATABASE_URL`) oder SQLite als lokaler Fallback
- Live-Aktualisierung per Polling
- Standard-Board unter `/`, weitere Boards unter `/board/<name>` oder `?board=<name>`

## Start

```bash
npm install
npm start
```

Die App läuft danach auf [http://127.0.0.1:3000](http://127.0.0.1:3000).

Ohne `DATABASE_URL` wird lokal SQLite unter `data/availability.db` verwendet. Mit `DATABASE_URL` verbindet sich der Server mit PostgreSQL und legt die Tabellen beim Start automatisch an.

## Render

- Runtime: `node`
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/healthz`
- Umgebungsvariable: `DATABASE_URL` auf die Render-Postgres-URL setzen
