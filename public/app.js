(() => {
  const DAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  const DAY_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const SLOTS_PER_DAY = 24;
  const MAX_HOUR_SLOT = DAYS.length * SLOTS_PER_DAY - 1;
  const HALF_HOURS_PER_DAY = 48;
  const POLL_MS = 3000;
  const STORAGE_PREFIX = "premier-availability:";
  const WEEK_WINDOW = 7;
  const TIME_ZONE = "Europe/Berlin";

  const els = {
    boardName: document.getElementById("board-name"),
    liveStatus: document.getElementById("live-status"),
    playerForm: document.getElementById("player-form"),
    playerName: document.getElementById("player-name"),
    playerHint: document.getElementById("player-hint"),
    suggestions: document.getElementById("player-suggestions"),
    copyBtn: document.getElementById("copy-link-btn"),
    newBoardBtn: document.getElementById("new-board-btn"),
    rangeEvening: document.getElementById("range-evening"),
    rangeFull: document.getElementById("range-full"),
    readyTimes: document.getElementById("ready-times"),
    myGrid: document.getElementById("my-grid"),
    teamGrid: document.getElementById("team-grid"),
    slotDetail: document.getElementById("slot-detail"),
    playerList: document.getElementById("player-list"),
    playersHint: document.getElementById("players-hint"),
    mineHint: document.getElementById("mine-hint"),
    toast: document.getElementById("toast"),
    dialog: document.getElementById("board-dialog"),
    boardForm: document.getElementById("board-form"),
    boardTitle: document.getElementById("board-title"),
    tabs: Array.from(document.querySelectorAll(".tab")),
    weekTabs: document.getElementById("week-tabs"),
    weekPrev: document.getElementById("week-prev"),
    weekNext: document.getElementById("week-next"),
  };

  const state = {
    boardId: resolveBoardId(),
    week: resolveWeek(),
    weekWindowStart: null,
    board: null,
    playerName: "",
    mySlots: new Set(),
    range: "evening",
    painting: false,
    paintValue: true,
    dirty: false,
    saving: false,
    hoverSlot: null,
  };

  function slugify(value) {
    return String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  }

  function resolveBoardId() {
    const pathMatch = window.location.pathname.match(/^\/(?:board|b)\/([a-z0-9][a-z0-9-]{0,47})\/?$/i);
    if (pathMatch) return pathMatch[1].toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const queryBoard = (params.get("board") || "").trim().toLowerCase();
    if (/^[a-z0-9][a-z0-9-]{0,47}$/.test(queryBoard)) return queryBoard;
    const newBoard = slugify(params.get("neu") || "");
    if (newBoard) return newBoard;
    return "default";
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function parseYmd(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const utc = new Date(Date.UTC(year, month - 1, day, 12));
    if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) {
      return null;
    }
    return { year, month, day, utc };
  }

  function ymdFromUtcDate(date) {
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }

  function berlinTodayYmd() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }

  function addDaysYmd(ymd, days) {
    const parsed = parseYmd(ymd);
    if (!parsed) return null;
    return ymdFromUtcDate(new Date(parsed.utc.getTime() + days * 24 * 60 * 60 * 1000));
  }

  function mondayOfYmd(ymd) {
    const parsed = parseYmd(ymd);
    if (!parsed) return null;
    const weekday = parsed.utc.getUTCDay();
    const offset = weekday === 0 ? 6 : weekday - 1;
    return addDaysYmd(ymd, -offset);
  }

  function currentMonday() {
    return mondayOfYmd(berlinTodayYmd());
  }

  function formatDayMonth(ymd) {
    const parsed = parseYmd(ymd);
    if (!parsed) return "";
    return `${pad(parsed.day)}.${pad(parsed.month)}.`;
  }

  function weekDates(monday) {
    return Array.from({ length: 7 }, (_, index) => addDaysYmd(monday, index));
  }

  function resolveWeek() {
    const params = new URLSearchParams(window.location.search);
    return mondayOfYmd(params.get("woche") || params.get("week") || "") || currentMonday();
  }

  function storageKey() {
    return STORAGE_PREFIX + state.boardId;
  }

  function visibleSlotRange() {
    return state.range === "full" ? { start: 0, end: 24 } : { start: 14, end: 24 };
  }

  function slotIndex(day, hour) {
    return day * SLOTS_PER_DAY + hour;
  }

  function slotLabel(hour) {
    return `${String(hour).padStart(2, "0")}:00`;
  }

  function slotEndLabel(hour) {
    return hour + 1 === 24 ? "24:00" : slotLabel(hour + 1);
  }

  function dayHeading(dayIndex) {
    const date = weekDates(state.week)[dayIndex];
    return `${DAY_SHORT[dayIndex]} ${formatDayMonth(date)}`;
  }

  function normalizeClientSlots(slots) {
    const values = Array.isArray(slots) ? slots.map(Number).filter(Number.isInteger) : [];
    const unique = new Set();
    const looksLegacy = values.some((slot) => slot > MAX_HOUR_SLOT);
    for (const slot of values) {
      if (looksLegacy) {
        if (slot < 0 || slot > DAYS.length * HALF_HOURS_PER_DAY - 1) continue;
        const day = Math.floor(slot / HALF_HOURS_PER_DAY);
        const hour = Math.floor((slot % HALF_HOURS_PER_DAY) / 2);
        unique.add(day * SLOTS_PER_DAY + hour);
      } else if (slot >= 0 && slot <= MAX_HOUR_SLOT) {
        unique.add(slot);
      }
    }
    return unique;
  }

  function showToast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => {
      els.toast.hidden = true;
    }, 2200);
  }

  function currentPlayer() {
    if (!state.board || !state.playerName) return null;
    const key = state.playerName.toLocaleLowerCase("de-DE");
    return state.board.players.find((player) => player.name.toLocaleLowerCase("de-DE") === key) || null;
  }

  function teamCounts() {
    const counts = Array(DAYS.length * SLOTS_PER_DAY).fill(0);
    const names = Array.from({ length: counts.length }, () => []);
    if (!state.board) return { counts, names };
    for (const player of state.board.players) {
      for (const slot of normalizeClientSlots(player.slots)) {
        if (slot < 0 || slot >= counts.length) continue;
        counts[slot] += 1;
        names[slot].push(player.name);
      }
    }
    return { counts, names };
  }

  function teamClass(count) {
    if (count >= 5) return "team-ready";
    if (count >= 1) return "team-partial";
    return "team-empty";
  }

  function ensureWeekWindow() {
    const current = currentMonday();
    if (!state.weekWindowStart) state.weekWindowStart = current;
    const windowEnd = addDaysYmd(state.weekWindowStart, (WEEK_WINDOW - 1) * 7);
    if (state.week < state.weekWindowStart || state.week > windowEnd) {
      state.weekWindowStart = state.week;
    }
  }

  function weekUrl(week) {
    const url = new URL(window.location.href);
    url.searchParams.set("woche", week);
    return url;
  }

  function syncWeekUrl({ replace = false } = {}) {
    const url = weekUrl(state.week);
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (replace) window.history.replaceState({ week: state.week }, "", next);
    else window.history.pushState({ week: state.week }, "", next);
  }

  function renderWeekTabs() {
    ensureWeekWindow();
    const tabs = [];
    for (let index = 0; index < WEEK_WINDOW; index += 1) {
      const monday = addDaysYmd(state.weekWindowStart, index * 7);
      const active = monday === state.week;
      tabs.push(
        `<button type="button" class="week-tab${active ? " is-active" : ""}" role="tab" aria-selected="${active}" data-week="${monday}">Mo ${formatDayMonth(monday)}</button>`
      );
    }
    els.weekTabs.innerHTML = tabs.join("");
    const activeTab = els.weekTabs.querySelector(".week-tab.is-active");
    if (activeTab) activeTab.scrollIntoView({ inline: "nearest", block: "nearest" });
  }

  function renderReadyTimes() {
    const { counts } = teamCounts();
    const pills = [];
    for (let day = 0; day < DAYS.length; day += 1) {
      let start = null;
      let minCount = Infinity;
      for (let hour = 0; hour <= SLOTS_PER_DAY; hour += 1) {
        const count = hour < SLOTS_PER_DAY ? counts[slotIndex(day, hour)] : 0;
        if (count >= 5) {
          if (start === null) {
            start = hour;
            minCount = count;
          } else {
            minCount = Math.min(minCount, count);
          }
        } else if (start !== null) {
          pills.push(
            `${dayHeading(day)} ${slotLabel(start)}–${slotLabel(hour)} · ${minCount} Spieler`
          );
          start = null;
          minCount = Infinity;
        }
      }
    }
    if (!pills.length) {
      els.readyTimes.innerHTML = `<p class="ready-empty">Aktuell keine Zeiten mit 5 oder mehr Spielern.</p>`;
      return;
    }
    els.readyTimes.innerHTML = pills.map((text) => `<span class="ready-pill">${text}</span>`).join("");
  }

  function playersWithEntries(players) {
    return (players || []).filter((player) => normalizeClientSlots(player.slots).size >= 1);
  }

  function renderPlayers() {
    const players = state.board?.players || [];
    const visiblePlayers = playersWithEntries(players);
    els.suggestions.innerHTML = players
      .map((player) => `<option value="${escapeHtml(player.name)}"></option>`)
      .join("");
    if (!visiblePlayers.length) {
      els.playersHint.textContent = "Noch niemand hat Zeiten für diese Woche eingetragen.";
      els.playerList.innerHTML = "";
      return;
    }
    els.playersHint.textContent = `${visiblePlayers.length} Spieler haben Zeiten für diese Woche gespeichert.`;
    els.playerList.innerHTML = visiblePlayers
      .map((player) => `<li>${escapeHtml(player.name)} · ${normalizeClientSlots(player.slots).size} Stunden</li>`)
      .join("");
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function buildGrid(kind) {
    const { start, end } = visibleSlotRange();
    const dates = weekDates(state.week);
    const table = document.createElement("table");
    table.className = "schedule";
    table.dataset.kind = kind;
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    headRow.innerHTML = `<th class="time-label">Zeit</th>${DAYS.map(
      (day, index) =>
        `<th aria-label="${day} ${formatDayMonth(dates[index])}"><span class="day-full">${DAY_SHORT[index]}</span><span class="day-short">${DAY_SHORT[index]}</span><span class="day-date">${formatDayMonth(dates[index])}</span></th>`
    ).join("")}`;
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    for (let hour = start; hour < end; hour += 1) {
      const row = document.createElement("tr");
      const timeCell = document.createElement("th");
      timeCell.className = "time-label";
      timeCell.textContent = slotLabel(hour);
      row.appendChild(timeCell);
      for (let day = 0; day < DAYS.length; day += 1) {
        const cell = document.createElement("td");
        cell.className = "slot";
        cell.dataset.slot = String(slotIndex(day, hour));
        cell.dataset.day = String(day);
        cell.dataset.hour = String(hour);
        cell.title = `${dayHeading(day)} ${slotLabel(hour)}–${slotEndLabel(hour)}`;
        row.appendChild(cell);
      }
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
    return table;
  }

  function paintMineGrid() {
    const table = els.myGrid.querySelector("table");
    if (!table) return;
    for (const cell of table.querySelectorAll(".slot")) {
      const slot = Number(cell.dataset.slot);
      cell.classList.toggle("mine-on", state.mySlots.has(slot));
    }
  }

  function paintTeamGrid() {
    const table = els.teamGrid.querySelector("table");
    if (!table) return;
    const { counts } = teamCounts();
    for (const cell of table.querySelectorAll(".slot")) {
      const slot = Number(cell.dataset.slot);
      const count = counts[slot];
      cell.className = `slot ${teamClass(count)}${state.hoverSlot === slot ? " is-hot" : ""}`;
      cell.innerHTML = count > 0 ? `<span class="slot-count">${count}</span>` : "";
    }
  }

  function renderGrids() {
    els.myGrid.replaceChildren(buildGrid("mine"));
    els.teamGrid.replaceChildren(buildGrid("team"));
    paintMineGrid();
    paintTeamGrid();
    bindTeamGrid();
  }

  function updateSlotDetail(slot) {
    if (slot == null) {
      els.slotDetail.textContent = "Tippe oder fahre über eine Stunde in der Team-Übersicht.";
      return;
    }
    const day = Math.floor(slot / SLOTS_PER_DAY);
    const hour = slot % SLOTS_PER_DAY;
    const { names, counts } = teamCounts();
    const available = names[slot];
    const when = `${dayHeading(day)} ${slotLabel(hour)}–${slotEndLabel(hour)}`;
    if (!available.length) {
      els.slotDetail.textContent = `${when}: niemand verfügbar.`;
      return;
    }
    els.slotDetail.textContent = `${when}: ${counts[slot]} Spieler verfügbar – ${available.join(", ")}`;
  }

  function cellFromPoint(event) {
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const cell = target ? target.closest("#my-grid .slot") : null;
    return cell;
  }

  function applyPaint(cell) {
    if (!cell || !state.playerName) return;
    const slot = Number(cell.dataset.slot);
    if (state.paintValue) state.mySlots.add(slot);
    else state.mySlots.delete(slot);
    cell.classList.toggle("mine-on", state.paintValue);
    state.dirty = true;
  }

  function startPaint(event) {
    const cell = event.target.closest("#my-grid .slot");
    if (!cell) return;
    if (!state.playerName) {
      showToast("Bitte zuerst deinen Spielernamen eintragen.");
      return;
    }
    event.preventDefault();
    if (typeof cell.setPointerCapture === "function" && event.pointerId != null) {
      try {
        cell.setPointerCapture(event.pointerId);
      } catch (_error) {
        // Capture is optional; dragging still works via elementFromPoint.
      }
    }
    state.painting = true;
    const slot = Number(cell.dataset.slot);
    state.paintValue = !state.mySlots.has(slot);
    applyPaint(cell);
  }

  function movePaint(event) {
    if (!state.painting) return;
    event.preventDefault();
    applyPaint(cellFromPoint(event));
  }

  async function endPaint() {
    if (!state.painting) return;
    state.painting = false;
    if (state.dirty) await saveAvailability();
  }

  function bindTeamGrid() {
    const table = els.teamGrid.querySelector("table");
    if (!table) return;
    table.addEventListener("pointerover", (event) => {
      const cell = event.target.closest(".slot");
      if (!cell) return;
      state.hoverSlot = Number(cell.dataset.slot);
      paintTeamGrid();
      updateSlotDetail(state.hoverSlot);
    });
    table.addEventListener("pointerleave", () => {
      state.hoverSlot = null;
      paintTeamGrid();
    });
    table.addEventListener("click", (event) => {
      const cell = event.target.closest(".slot");
      if (!cell) return;
      state.hoverSlot = Number(cell.dataset.slot);
      paintTeamGrid();
      updateSlotDetail(state.hoverSlot);
    });
  }

  async function fetchBoard() {
    const response = await fetch(
      `/api/boards/${encodeURIComponent(state.boardId)}?woche=${encodeURIComponent(state.week)}`
    );
    if (!response.ok) throw new Error("Board konnte nicht geladen werden.");
    return response.json();
  }

  async function saveAvailability() {
    if (!state.playerName) return;
    state.saving = true;
    try {
      const response = await fetch(`/api/boards/${encodeURIComponent(state.boardId)}/availability`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerName: state.playerName,
          slots: Array.from(state.mySlots).sort((a, b) => a - b),
          week: state.week,
        }),
      });
      if (!response.ok) throw new Error("Speichern fehlgeschlagen.");
      state.board = await response.json();
      state.dirty = false;
      localStorage.setItem(storageKey(), state.playerName);
      syncFromBoard({ keepLocalSlots: true });
      els.liveStatus.textContent = "Gespeichert · Live-Aktualisierung aktiv";
    } catch (error) {
      showToast("Speichern fehlgeschlagen. Bitte erneut versuchen.");
      els.liveStatus.textContent = "Speichern fehlgeschlagen";
    } finally {
      state.saving = false;
    }
  }

  function syncFromBoard({ keepLocalSlots = false } = {}) {
    els.boardName.textContent = state.board.name;
    document.title = `${state.board.name} – Verfügbarkeit`;
    const player = currentPlayer();
    if (!keepLocalSlots) {
      state.mySlots = player ? normalizeClientSlots(player.slots) : new Set();
    }
    if (state.playerName) {
      els.playerHint.textContent = `Du trägst Zeiten als ${state.playerName} ein.`;
      els.mineHint.textContent = "Klicke oder ziehe über die 1-Stunden-Slots, um sie zu markieren oder zu löschen.";
    }
    renderWeekTabs();
    renderPlayers();
    renderReadyTimes();
    paintMineGrid();
    paintTeamGrid();
    if (state.hoverSlot != null) updateSlotDetail(state.hoverSlot);
  }

  async function loadBoard({ initial = false } = {}) {
    state.board = await fetchBoard();
    if (state.board.week) state.week = state.board.week;
    if (initial) {
      const remembered = localStorage.getItem(storageKey());
      if (remembered) {
        state.playerName = remembered;
        els.playerName.value = remembered;
      }
      renderWeekTabs();
      renderGrids();
      syncWeekUrl({ replace: true });
    }
    if (!state.painting && !state.saving && !state.dirty) {
      syncFromBoard();
    } else {
      renderPlayers();
      renderReadyTimes();
      paintTeamGrid();
    }
    els.liveStatus.textContent = "Live-Aktualisierung aktiv";
  }

  async function selectWeek(week, { updateHistory = true } = {}) {
    if (!week || week === state.week || state.saving) return;
    if (state.painting) return;
    if (state.dirty) await saveAvailability();
    state.week = week;
    state.hoverSlot = null;
    state.dirty = false;
    if (updateHistory) syncWeekUrl();
    renderWeekTabs();
    await loadBoard();
    renderGrids();
    syncFromBoard();
  }

  function setRange(range) {
    state.range = range;
    els.rangeEvening.classList.toggle("is-active", range === "evening");
    els.rangeFull.classList.toggle("is-active", range === "full");
    renderGrids();
    paintMineGrid();
    paintTeamGrid();
  }

  async function copyLink() {
    syncWeekUrl({ replace: true });
    try {
      await navigator.clipboard.writeText(weekUrl(state.week).toString());
      showToast("Link kopiert!");
    } catch (_error) {
      window.prompt("Link kopieren:", weekUrl(state.week).toString());
    }
  }

  els.playerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = els.playerName.value.replace(/\s+/g, " ").trim();
    if (!name) {
      showToast("Bitte einen Spielernamen eingeben.");
      return;
    }
    state.playerName = name;
    localStorage.setItem(storageKey(), name);
    const player = currentPlayer();
    state.mySlots = player ? normalizeClientSlots(player.slots) : new Set();
    paintMineGrid();
    els.playerHint.textContent = `Du trägst Zeiten als ${name} ein.`;
    if (!player) await saveAvailability();
    else showToast(`Willkommen zurück, ${name}!`);
  });

  els.weekTabs.addEventListener("click", (event) => {
    const tab = event.target.closest(".week-tab");
    if (!tab) return;
    selectWeek(tab.dataset.week).catch(() => {
      showToast("Woche konnte nicht geladen werden.");
    });
  });
  els.weekPrev.addEventListener("click", () => {
    state.weekWindowStart = addDaysYmd(state.weekWindowStart || currentMonday(), -7);
    renderWeekTabs();
  });
  els.weekNext.addEventListener("click", () => {
    state.weekWindowStart = addDaysYmd(state.weekWindowStart || currentMonday(), 7);
    renderWeekTabs();
  });
  window.addEventListener("popstate", () => {
    const week = resolveWeek();
    selectWeek(week, { updateHistory: false }).catch(() => {
      els.liveStatus.textContent = "Woche konnte nicht geladen werden.";
    });
  });

  els.copyBtn.addEventListener("click", copyLink);
  els.rangeEvening.addEventListener("click", () => setRange("evening"));
  els.rangeFull.addEventListener("click", () => setRange("full"));
  els.newBoardBtn.addEventListener("click", () => {
    els.boardTitle.value = "";
    els.dialog.showModal();
  });
  els.boardForm.addEventListener("submit", async (event) => {
    const submitter = event.submitter;
    if (!submitter || submitter.value !== "create") return;
    event.preventDefault();
    const name = els.boardTitle.value.replace(/\s+/g, " ").trim();
    if (!name) return;
    const response = await fetch("/api/boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, id: slugify(name), week: state.week }),
    });
    const payload = await response.json();
    if (response.status === 409 && payload.id) {
      window.location.href = `/board/${payload.id}?woche=${encodeURIComponent(state.week)}`;
      return;
    }
    if (!response.ok) {
      showToast(payload.error || "Board konnte nicht erstellt werden.");
      return;
    }
    window.location.href = `/board/${payload.id}?woche=${encodeURIComponent(state.week)}`;
  });

  els.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      els.tabs.forEach((item) => item.classList.toggle("is-active", item === tab));
      document.body.classList.toggle("show-team", tab.dataset.tab === "team");
    });
  });

  els.myGrid.addEventListener("pointerdown", startPaint);
  window.addEventListener("pointermove", movePaint, { passive: false });
  window.addEventListener("pointerup", endPaint);
  window.addEventListener("pointercancel", endPaint);

  window.setInterval(() => {
    loadBoard().catch(() => {
      els.liveStatus.textContent = "Aktualisierung gerade nicht möglich";
    });
  }, POLL_MS);

  state.weekWindowStart = currentMonday();
  renderWeekTabs();
  loadBoard({ initial: true }).catch(() => {
    els.liveStatus.textContent = "Board konnte nicht geladen werden.";
  });
})();
