import {
  addBook,
  addMinutes,
  commitTimer,
  deleteBook,
  deleteMinutes,
  deleteProgress,
  pauseTimer,
  restoreBook,
  restoreMinutes,
  restoreProgress,
  saveMinutes,
  saveProgress,
  saveYearGoals,
  setBookStatus,
  setupYear,
  startTimer,
  timerElapsedMs,
  updateBook,
} from "./core/actions.js";
import { coverFallbackLabel, searchOpenLibrary } from "./core/covers.js";
import { todayISO } from "./core/dates.js";
import { importGoodreadsBooks, importWantList, parseGoodreadsCSV } from "./core/goodreads.js";
import { migrateToV3 } from "./core/migrate.js";
import { DEFAULT_BOOKS_GOAL, DEFAULT_MINUTES_GOAL, emptyYearGoals, isBlankState } from "./core/model.js";
import {
  bookPaceStatus,
  currentPage,
  currentlyReading,
  finishedInYear,
  heatmap,
  minutesForDate,
  minutesThisWeek,
  monthlyMinutes,
  needsYearSetup,
  paceForecast,
  pagesLeft,
  previousYears,
  readingStreak,
  yearMetrics,
  yearRecap,
} from "./core/stats.js";
import { looksLikeBookbumpsExport, validateBookInput } from "./core/validate.js";
import {
  createVaultKeys,
  decodePairingCode,
  deriveVaultMaterial,
  encodePairingCode,
  parseMasterKey,
  serializeMasterKey,
} from "./core/crypto-sync.js";
import { deleteRemoteVault, syncOnce } from "./core/sync-client.js";
import { loadState, loadSyncMeta, saveState, saveSyncMeta } from "./store.js";

const $ = (sel, root = document) => root.querySelector(sel);
const view = $("#view");
const banner = $("#banner");
const modal = $("#modal");
const modalTitle = $("#modalTitle");
const modalBody = $("#modalBody");

let state = null;
let route = parseRoute();
let libraryFilter = "reading";
let undoAction = null;
let toastTimer = null;
let searchTimer = null;
let goodreadsDraft = null;
let syncMeta = loadSyncMeta();

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  }[ch]));
}

function parseRoute() {
  const hash = location.hash.replace(/^#\/?/, "") || "home";
  const [name, id] = hash.split("/");
  return { name: ["home", "library", "insights", "more", "book"].includes(name) ? name : "home", id };
}

function persist() {
  saveState(state);
}

function showToast(message, undo) {
  const toast = $("#toast");
  undoAction = undo || null;
  toast.innerHTML = `${escapeHtml(message)}${undo ? ` <button class="btn" type="button" id="undoBtn">Undo</button>` : ""}`;
  toast.classList.add("show");
  $("#undoBtn")?.addEventListener("click", () => {
    undoAction?.();
    undoAction = null;
    persist();
    render();
    toast.classList.remove("show");
  });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), undo ? 6000 : 1800);
}

function confirmAction(message) {
  return window.confirm(message);
}

function coverHtml(book, size = "") {
  if (book.coverUrl) {
    return `<img class="cover ${size}" src="${escapeHtml(book.coverUrl)}" alt="" loading="lazy" />`;
  }
  return `<div class="cover-fallback ${size}" aria-hidden="true">${escapeHtml(coverFallbackLabel(book.title))}</div>`;
}

function statusBadge(book) {
  const status = bookPaceStatus(state, book);
  const cls = status.key === "behind" ? "bad" : status.key === "finished" || status.key === "ontrack" ? "good" : "warn";
  return `<span class="badge ${cls}">${escapeHtml(status.label)}</span>`;
}

function setNav() {
  document.querySelectorAll(".tab").forEach((tab) => {
    const active = tab.dataset.route === (route.name === "book" ? "library" : route.name);
    if (active) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });
}

function renderBanner() {
  const notes = [];
  if (needsYearSetup(state)) {
    notes.push(`<strong>${new Date().getFullYear()} is ready.</strong> Set this year's books and minutes goals when you want. <a href="#/more">Open goals</a>`);
  }
  const lastBackup = state.settings.lastBackupAt ? new Date(state.settings.lastBackupAt).getTime() : 0;
  const snoozed = state.settings.backupReminderSnoozedUntil ? new Date(state.settings.backupReminderSnoozedUntil).getTime() : 0;
  const stale = !syncMeta?.enabled && Date.now() > snoozed && (!lastBackup || Date.now() - lastBackup > 14 * 86400000) && !isBlankState(state);
  if (stale) {
    notes.push(`A local backup is a good idea if you are not using sync. <button class="btn" type="button" id="bannerExport">Export backup</button> <button class="btn" type="button" id="bannerSnooze">Remind me later</button>`);
  }
  if (state.conflicts?.length) {
    notes.push(`${state.conflicts.length} sync conflict${state.conflicts.length === 1 ? "" : "s"} need a look. <a href="#/more">Review</a>`);
  }
  banner.hidden = notes.length === 0;
  banner.innerHTML = notes.join("<hr style='border:0;border-top:1px solid var(--line);margin:10px 0' />");
  $("#bannerExport")?.addEventListener("click", exportBackup);
  $("#bannerSnooze")?.addEventListener("click", () => {
    state.settings.backupReminderSnoozedUntil = new Date(Date.now() + 7 * 86400000).toISOString();
    persist();
    render();
  });
}

function readingCard(book) {
  const page = currentPage(state, book);
  const left = pagesLeft(state, book);
  return `
    <article class="book-card reading-card">
      <button class="book-open" type="button" data-book="${book.id}">
        ${coverHtml(book)}
        <div>
          <h3>${escapeHtml(book.title)}</h3>
          <div class="book-meta">${escapeHtml(book.author || "Unknown author")}</div>
          <div class="book-meta">Page ${page}${book.totalPages ? ` / ${book.totalPages}` : ""}${book.totalPages ? ` · ${left} left` : ""}</div>
          <div class="row" style="margin-top:8px">${statusBadge(book)}</div>
        </div>
      </button>
      <form class="page-form" data-page-book="${book.id}">
        <label>Current page <input type="number" min="0" ${book.totalPages ? `max="${book.totalPages}"` : ""} value="${page}" /></label>
        <button class="btn" type="submit">Update page</button>
      </form>
    </article>`;
}

function bookCard(book) {
  const page = currentPage(state, book);
  const left = pagesLeft(state, book);
  return `
    <button class="book-card" type="button" data-book="${book.id}">
      ${coverHtml(book)}
      <div>
        <h3>${escapeHtml(book.title)}</h3>
        <div class="book-meta">${escapeHtml(book.author || "Unknown author")}</div>
        <div class="book-meta">Page ${page}${book.totalPages ? ` / ${book.totalPages}` : ""}${book.totalPages ? ` · ${left} left` : ""}</div>
        <div class="row" style="margin-top:8px">${statusBadge(book)}</div>
      </div>
    </button>`;
}

function renderHome() {
  const year = state.settings.activeYear;
  const metrics = yearMetrics(state, year);
  const today = todayISO();
  const minutes = minutesForDate(state, today);
  const elapsed = timerElapsedMs(state.timer);
  const mm = String(Math.floor(elapsed / 60000)).padStart(2, "0");
  const ss = String(Math.floor((elapsed % 60000) / 1000)).padStart(2, "0");
  const reading = currentlyReading(state);

  view.innerHTML = `
    <div class="stack">
      <div class="grid-2">
      <section class="card">
        <h2>Today</h2>
        <p class="hint">Minutes are logged for the whole day, across every book.</p>
        <div class="timer" id="timerFace">${mm}:${ss}</div>
        <div class="row" style="margin:10px 0 14px">
          <button class="btn primary" type="button" id="timerToggle">${state.timer.running ? "Pause timer" : "Start timer"}</button>
          <button class="btn" type="button" id="timerSave">Add timer to today</button>
        </div>
        <div class="quick-mins">
          <button class="btn" data-add="5" type="button">+5</button>
          <button class="btn" data-add="10" type="button">+10</button>
          <button class="btn" data-add="15" type="button">+15</button>
          <button class="btn" data-add="30" type="button">+30</button>
        </div>
        <form id="minutesForm" class="stack" style="margin-top:12px">
          <label>Date <input type="date" id="minutesDate" value="${today}" /></label>
          <label>Total minutes <input type="number" id="minutesTotal" min="0" step="1" value="${minutes || ""}" /></label>
          <button class="btn primary" type="submit">Save day total</button>
        </form>
        <p class="hint">Streak ${readingStreak(state)} days · This week ${minutesThisWeek(state)} minutes</p>
      </section>

      <section class="card">
        <h2>Currently reading</h2>
        <div class="stack">${reading.map(readingCard).join("") || `<p class="hint">Mark a book as reading to see it here.</p>`}</div>
      </section>
      </div>

      <section class="stats">
        <div class="stat"><div class="k">${metrics.year} books</div><div class="v">${metrics.finished} / ${metrics.booksGoal}</div></div>
        <div class="stat"><div class="k">${metrics.year} minutes</div><div class="v">${metrics.minutesDone.toLocaleString()}</div></div>
        <div class="stat"><div class="k">Days elapsed</div><div class="v">${metrics.elapsed} / ${metrics.totalDays}</div></div>
        <div class="stat"><div class="k">Pace</div><div class="v" style="font-size:18px">${escapeHtml(metrics.status)}</div></div>
      </section>
      <section class="card">
        <h2>Year progress</h2>
        <p class="hint">Books</p>
        <div class="bar"><span style="width:${Math.round(metrics.booksPct * 100)}%"></span></div>
        <p class="hint">Minutes</p>
        <div class="bar"><span style="width:${Math.round(metrics.minutesPct * 100)}%"></span></div>
      </section>
    </div>`;

  $("#timerToggle").onclick = () => {
    if (state.timer.running) pauseTimer(state);
    else startTimer(state);
    persist();
    render();
  };
  $("#timerSave").onclick = () => {
    const added = commitTimer(state);
    persist();
    render();
    showToast(added ? `Added ${added} minutes` : "Timer was under a minute");
  };
  view.querySelectorAll("[data-add]").forEach((btn) => {
    btn.onclick = () => {
      addMinutes(state, today, Number(btn.dataset.add));
      persist();
      render();
      showToast(`Added ${btn.dataset.add} minutes`);
    };
  });
  $("#minutesForm").onsubmit = (event) => {
    event.preventDefault();
    const result = saveMinutes(state, $("#minutesDate").value, $("#minutesTotal").value);
    if (!result.ok) return showToast(result.errors[0]);
    persist();
    render();
    showToast("Day total saved");
  };
  $("#minutesDate").onchange = () => {
    $("#minutesTotal").value = minutesForDate(state, $("#minutesDate").value) || "";
  };
}

function renderLibrary() {
  const filters = [
    ["reading", "Reading"],
    ["want", "Want to read"],
    ["paused", "Paused"],
    ["finished", "Finished"],
    ["all", "All"],
  ];
  const books = state.books
    .filter((book) => libraryFilter === "all" || book.status === libraryFilter)
    .slice()
    .sort((a, b) => a.title.localeCompare(b.title));

  view.innerHTML = `
    <div class="stack">
      <section class="card">
        <h2>Library</h2>
        <div class="chips" role="tablist" aria-label="Library filters">
          ${filters.map(([id, label]) => `<button class="chip" type="button" data-filter="${id}" aria-pressed="${libraryFilter === id}">${label}</button>`).join("")}
        </div>
      </section>
      <div class="grid-2">
      <section class="cover-grid">${books.map(bookCard).join("") || `<p class="hint">No books in this shelf yet.</p>`}</section>
      <section class="card">
        <h2>Add a book</h2>
        <p class="hint">Search contacts Open Library only if you turn search on. You can also add a book by hand.</p>
        <label class="check"><input type="checkbox" id="coverSearch" ${state.settings.coverSearchEnabled ? "checked" : ""} /> Search Open Library for title, author, pages, and cover</label>
        <label>Search <input type="search" id="bookSearch" placeholder="Title or author" ${state.settings.coverSearchEnabled ? "" : "disabled"} /></label>
        <div id="searchResults" class="stack"></div>
        <form id="bookForm" class="stack">
          <label>Title <input id="bookTitle" required /></label>
          <label>Author <input id="bookAuthor" /></label>
          <label>Pages <input id="bookPages" type="number" min="0" /></label>
          <label>Status
            <select id="bookStatus">
              <option value="reading">Currently reading</option>
              <option value="want">Want to read</option>
              <option value="paused">Paused</option>
              <option value="finished">Finished</option>
            </select>
          </label>
          <label>Start date <input id="bookStart" type="date" /></label>
          <label>Target finish <input id="bookFinish" type="date" /></label>
          <input type="hidden" id="bookCoverUrl" />
          <input type="hidden" id="bookCoverId" />
          <input type="hidden" id="bookIsbn" />
          <button class="btn primary" type="submit">Add book</button>
        </form>
      </section>
      </div>
      <section class="card">
        <h2>Paste a list</h2>
        <p class="hint">One book per line. Use “Title by Author”, “Title — Author”, or “Title, Author”.</p>
        <textarea id="pasteList" placeholder="The Left Hand of Darkness by Ursula K. Le Guin"></textarea>
        <button class="btn" type="button" id="pasteAdd">Add as want-to-read</button>
      </section>
      <section class="card">
        <h2>Import Goodreads</h2>
        <p class="hint">The CSV stays in this browser. Choose shelves before anything is added.</p>
        <label class="file">Goodreads export CSV <input type="file" id="goodreadsFile" accept=".csv,text/csv" /></label>
        <div id="goodreadsPanel"></div>
      </section>
    </div>`;

  view.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.onclick = () => {
      libraryFilter = btn.dataset.filter;
      renderLibrary();
    };
  });
  $("#coverSearch").onchange = () => {
    state.settings.coverSearchEnabled = $("#coverSearch").checked;
    persist();
    renderLibrary();
  };
  $("#bookSearch").oninput = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 250);
  };
  $("#bookForm").onsubmit = (event) => {
    event.preventDefault();
    const input = {
      title: $("#bookTitle").value,
      author: $("#bookAuthor").value,
      totalPages: $("#bookPages").value,
      status: $("#bookStatus").value,
      startDate: $("#bookStart").value,
      finishDate: $("#bookFinish").value,
      coverUrl: $("#bookCoverUrl").value,
      coverId: $("#bookCoverId").value,
      isbn: $("#bookIsbn").value,
    };
    const result = addBook(state, input);
    if (!result.ok) return showToast(result.errors[0]);
    persist();
    render();
    showToast("Book added");
  };
  $("#pasteAdd").onclick = () => {
    const result = importWantList(state, $("#pasteList").value);
    persist();
    render();
    showToast(`Added ${result.added}, skipped ${result.skipped}`);
  };
  $("#goodreadsFile").onchange = onGoodreadsFile;
  if (goodreadsDraft) renderGoodreadsPanel();
}

async function runSearch() {
  const box = $("#searchResults");
  if (!box || !state.settings.coverSearchEnabled) return;
  const query = $("#bookSearch").value;
  if (query.trim().length < 2) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = `<p class="hint">Searching Open Library…</p>`;
  try {
    const hits = await searchOpenLibrary(query);
    box.innerHTML = hits.map((hit, index) => `
      <button class="btn search-hit" type="button" data-hit="${index}">
        ${hit.coverUrl ? `<img class="cover" style="width:42px;height:62px" src="${escapeHtml(hit.coverUrl)}" alt="" />` : `<div class="cover-fallback" style="width:42px;height:62px">${escapeHtml(coverFallbackLabel(hit.title))}</div>`}
        <span><strong>${escapeHtml(hit.title)}</strong><br /><span class="muted">${escapeHtml(hit.author)} · ${hit.totalPages || "?"} pages</span></span>
        <span>Use</span>
      </button>`).join("") || `<p class="hint">No matches.</p>`;
    box.querySelectorAll("[data-hit]").forEach((btn) => {
      btn.onclick = () => {
        const hit = hits[Number(btn.dataset.hit)];
        $("#bookTitle").value = hit.title;
        $("#bookAuthor").value = hit.author;
        $("#bookPages").value = hit.totalPages || "";
        $("#bookCoverUrl").value = hit.coverUrl;
        $("#bookCoverId").value = hit.coverId;
        $("#bookIsbn").value = hit.isbn;
      };
    });
  } catch (error) {
    box.innerHTML = `<p class="hint">${escapeHtml(error.message)}</p>`;
  }
}

async function onGoodreadsFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const parsed = parseGoodreadsCSV(await file.text());
  if (!parsed.ok) return showToast(parsed.errors[0]);
  goodreadsDraft = parsed;
  renderGoodreadsPanel();
}

function renderGoodreadsPanel() {
  const panel = $("#goodreadsPanel");
  if (!panel || !goodreadsDraft) return;
  panel.innerHTML = `
    <div class="shelf-list">
      ${goodreadsDraft.shelves.map((shelf) => `
        <label class="check"><input type="checkbox" value="${escapeHtml(shelf.name)}" ${["to-read", "currently-reading"].includes(shelf.name) ? "checked" : ""} /> ${escapeHtml(shelf.name)} (${shelf.count})</label>
      `).join("")}
    </div>
    <button class="btn primary" type="button" id="goodreadsImport">Import selected shelves</button>`;
  $("#goodreadsImport").onclick = () => {
    const selected = Array.from(panel.querySelectorAll("input:checked")).map((input) => input.value);
    if (!selected.length) return showToast("Choose at least one shelf.");
    const result = importGoodreadsBooks(state, goodreadsDraft.books, selected);
    persist();
    goodreadsDraft = null;
    render();
    showToast(`Imported ${result.added}, skipped ${result.skipped} duplicates`);
  };
}

function renderInsights() {
  const year = Number(state.settings.activeYear);
  const forecast = paceForecast(state, year);
  const months = monthlyMinutes(state, year);
  const heat = heatmap(state, year);
  const recap = yearRecap(state, year);
  const maxMonth = Math.max(1, ...months.map((item) => item.minutes));
  const years = previousYears(state);
  const start = new Date(year, 0, 1);
  const cells = [];
  for (let i = 0; i < 371; i += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + i - start.getDay());
    const iso = todayISO(date);
    const minutes = heat.get(iso) || 0;
    const level = minutes <= 0 ? "" : minutes < 20 ? "l1" : minutes < 40 ? "l2" : minutes < 70 ? "l3" : "l4";
    cells.push(`<div class="heat ${level}" title="${iso}: ${minutes} min"></div>`);
  }

  view.innerHTML = `
    <div class="stack">
      <section class="card">
        <h2>Insights</h2>
        <label>Year
          <select id="insightYear">${years.map((item) => `<option value="${item}" ${item === year ? "selected" : ""}>${item}</option>`).join("")}</select>
        </label>
      </section>
      <section class="card">
        <h2>Reading calendar</h2>
        <div class="heatmap" aria-label="Minutes read each day in ${year}">${cells.join("")}</div>
      </section>
      <section class="card">
        <h2>Monthly minutes</h2>
        <div class="chart">
          ${months.map((item) => `<div class="col"><div class="fill" style="height:${Math.round((item.minutes / maxMonth) * 100)}%"></div><div class="lbl">${item.month}</div></div>`).join("")}
        </div>
      </section>
      <section class="card">
        <h2>Pace forecast</h2>
        <p>${forecast.remainingDays} day${forecast.remainingDays === 1 ? "" : "s"} left in ${year}. ${forecast.booksLeft} book${forecast.booksLeft === 1 ? "" : "s"} and ${forecast.minutesLeft.toLocaleString()} minutes remain to reach the goals.</p>
        <p>At the current pace, the year ends around ${forecast.projectedBooks} book${forecast.projectedBooks === 1 ? "" : "s"} and ${forecast.projectedMinutes.toLocaleString()} minutes.</p>
        <p>${forecast.remainingDays < 14
          ? "There is not much of the year left, so the weekly catch-up pace is steep. The goals stay editable if you want a fresh target."
          : `To finish the goals, that is about ${forecast.booksPerWeekNeeded.toFixed(1)} books and ${forecast.minutesPerWeekNeeded.toLocaleString()} minutes per week from here.`}</p>
      </section>
      <section class="card">
        <h2>${year} recap</h2>
        <p class="hint">Recaps stay on this device unless you copy a share text. Choose which finished books to include.</p>
        <p>${recap.finished.length} books · ${recap.pages} pages · ${recap.minutes} minutes · ${recap.daysRead} days read</p>
        <div class="shelf-list">
          ${recap.finished.map((book) => `
            <label class="check"><input type="checkbox" data-share="${book.id}" ${state.settings.shareRecapBookIds?.includes(book.id) ? "checked" : ""} /> ${escapeHtml(book.title)}</label>
          `).join("") || `<p class="hint">No finished books in ${year} yet.</p>`}
        </div>
        <button class="btn" type="button" id="copyRecap">Copy selected recap</button>
      </section>
      <section class="card">
        <h2>Previous years</h2>
        ${years.map((item) => {
          const metrics = yearMetrics(state, item);
          return `<p>${item}: ${metrics.finished} books, ${metrics.minutesDone.toLocaleString()} minutes</p>`;
        }).join("")}
      </section>
    </div>`;

  $("#insightYear").onchange = () => {
    state.settings.activeYear = Number($("#insightYear").value);
    persist();
    render();
  };
  $("#copyRecap").onclick = async () => {
    const ids = Array.from(view.querySelectorAll("[data-share]:checked")).map((input) => input.dataset.share);
    state.settings.shareRecapBookIds = ids;
    persist();
    const titles = recap.finished.filter((book) => ids.includes(book.id)).map((book) => book.title);
    const text = `Bookbumps ${year}: ${recap.finished.length} books, ${recap.minutes} minutes.${titles.length ? ` Selected books: ${titles.join("; ")}` : ""}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast("Recap copied");
    } catch {
      showToast("Could not copy recap");
    }
  };
}

function renderMore() {
  const year = state.settings.activeYear;
  const goals = state.years[String(year)] || emptyYearGoals();
  const calendarYear = new Date().getFullYear();
  view.innerHTML = `
    <div class="stack">
      <section class="card">
        <h2>Goals</h2>
        <form id="goalsForm" class="stack">
          <label>Year <input id="goalYear" type="number" min="2000" value="${year}" /></label>
          <label>Books goal <input id="goalBooks" type="number" min="0" value="${goals.booksGoal}" /></label>
          <label>Minutes goal <input id="goalMinutes" type="number" min="0" value="${goals.minutesGoal}" /></label>
          <label>Pages per hour <input id="goalSpeed" type="number" min="5" value="${state.settings.pagesPerHour}" /></label>
          <button class="btn primary" type="submit">Save goals</button>
        </form>
        ${needsYearSetup(state) ? `<button class="btn" type="button" id="setupYear">Set up ${calendarYear} goals</button>` : ""}
      </section>
      <section class="card">
        <h2>Backup</h2>
        <p class="hint">Export a file you keep yourself. Import checks that the file is a Bookbumps backup before replacing anything.</p>
        <div class="row">
          <button class="btn" type="button" id="btnExport">Export backup</button>
          <label class="btn">Import backup <input type="file" id="fileImport" accept="application/json" hidden /></label>
        </div>
      </section>
      <section class="card">
        <h2>Private sync</h2>
        <p class="hint">Sync stays off until you turn it on. Reading data is encrypted on this device before upload. The server stores ciphertext only.</p>
        <label>Sync server URL <input id="syncUrl" value="${escapeHtml(syncMeta?.baseUrl || "")}" placeholder="https://sync.bookbumps.com" /></label>
        <div class="row" style="margin-top:10px">
          <button class="btn primary" type="button" id="syncEnable">${syncMeta?.enabled ? "Sync now" : "Turn on sync"}</button>
          <button class="btn" type="button" id="syncPairShow">Show pairing code</button>
          <button class="btn danger" type="button" id="syncOff">Turn off sync</button>
          <button class="btn danger" type="button" id="syncDelete">Delete synced copy</button>
        </div>
        <label style="margin-top:12px">Pair this device <input id="pairCode" placeholder="BB1-…" /></label>
        <button class="btn" type="button" id="syncPair">Pair with code</button>
        <p class="hint" id="syncStatus">${syncMeta?.enabled ? `Sync is on. Last revision ${syncMeta.lastRevision || 0}.` : "Sync is off. The app works fully on this device."}</p>
        <pre id="pairOut" class="hint" hidden></pre>
      </section>
      <section class="card">
        <h2>History</h2>
        <div class="stack">
          ${state.dailyMinutes.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20).map((row) => `
            <div class="row"><span>${escapeHtml(row.date)} · ${row.minutes} min</span><button class="btn danger" data-del-min="${row.id}" type="button">Delete</button></div>
          `).join("") || `<p class="hint">No minute logs yet.</p>`}
        </div>
      </section>
      ${state.conflicts?.length ? `<section class="card"><h2>Sync conflicts</h2>${state.conflicts.map((conflict, index) => `
        <p>${escapeHtml(conflict.type)} changed on two devices.</p>
        <div class="row">
          <button class="btn" data-keep="${index}" type="button">Keep current</button>
          <button class="btn" data-other="${index}" type="button">Use other copy</button>
        </div>`).join("")}</section>` : ""}
    </div>`;

  $("#goalsForm").onsubmit = (event) => {
    event.preventDefault();
    const nextYear = Number($("#goalYear").value);
    saveYearGoals(state, nextYear, { booksGoal: $("#goalBooks").value, minutesGoal: $("#goalMinutes").value });
    state.settings.pagesPerHour = Number($("#goalSpeed").value || 30);
    persist();
    render();
    showToast("Goals saved");
  };
  $("#setupYear")?.addEventListener("click", () => {
    setupYear(state, calendarYear, { booksGoal: DEFAULT_BOOKS_GOAL, minutesGoal: DEFAULT_MINUTES_GOAL });
    persist();
    render();
    showToast(`${calendarYear} goals created`);
  });
  $("#btnExport").onclick = exportBackup;
  $("#fileImport").onchange = importBackup;
  $("#syncEnable").onclick = enableOrSync;
  $("#syncPairShow").onclick = showPairing;
  $("#syncPair").onclick = pairDevice;
  $("#syncOff").onclick = turnOffSync;
  $("#syncDelete").onclick = deleteSyncedCopy;
  view.querySelectorAll("[data-del-min]").forEach((btn) => {
    btn.onclick = () => {
      if (!confirmAction("Delete this minutes log?")) return;
      const result = deleteMinutes(state, btn.dataset.delMin);
      persist();
      render();
      showToast("Log deleted", () => restoreMinutes(state, result.snapshot));
    };
  });
  view.querySelectorAll("[data-keep]").forEach((btn) => {
    btn.onclick = () => {
      state.conflicts.splice(Number(btn.dataset.keep), 1);
      persist();
      render();
    };
  });
  view.querySelectorAll("[data-other]").forEach((btn) => {
    btn.onclick = () => {
      const conflict = state.conflicts[Number(btn.dataset.other)];
      if (!conflict) return;
      if (conflict.type === "book") state.books = state.books.map((row) => row.id === conflict.other.id ? conflict.other : row);
      if (conflict.type === "minutes") state.dailyMinutes = state.dailyMinutes.map((row) => row.id === conflict.other.id ? conflict.other : row);
      if (conflict.type === "progress") state.progress = state.progress.map((row) => row.id === conflict.other.id ? conflict.other : row);
      state.conflicts.splice(Number(btn.dataset.other), 1);
      persist();
      render();
    };
  });
}

function renderBook() {
  const book = state.books.find((item) => item.id === route.id);
  if (!book) {
    location.hash = "#/library";
    return;
  }
  openBook(book);
  renderLibrary();
}

function openBook(book) {
  const page = currentPage(state, book);
  modal.hidden = false;
  modalTitle.textContent = book.title;
  modalBody.innerHTML = `
    <div class="row">${coverHtml(book)}<div>${statusBadge(book)}<p class="hint">${escapeHtml(book.author || "")}</p></div></div>
    <form id="editBook" class="stack" style="margin-top:12px">
      <label>Title <input id="editTitle" value="${escapeHtml(book.title)}" /></label>
      <label>Author <input id="editAuthor" value="${escapeHtml(book.author || "")}" /></label>
      <label>Pages <input id="editPages" type="number" min="0" value="${book.totalPages || ""}" /></label>
      <label>Status
        <select id="editStatus">
          ${["want", "reading", "paused", "finished"].map((status) => `<option value="${status}" ${book.status === status ? "selected" : ""}>${status}</option>`).join("")}
        </select>
      </label>
      <label>Start date <input id="editStart" type="date" value="${book.startDate || ""}" /></label>
      <label>Target finish <input id="editFinish" type="date" value="${book.finishDate || ""}" /></label>
      <label>Completed date <input id="editCompleted" type="date" value="${book.completedDate || ""}" /></label>
      <label>Current page <input id="editPage" type="number" min="0" value="${page}" /></label>
      <button class="btn primary" type="submit">Save book</button>
    </form>
    <div class="row" style="margin-top:12px">
      <button class="btn" type="button" id="markFinished">Mark finished</button>
      <button class="btn danger" type="button" id="deleteBook">Delete book</button>
    </div>`;
  $("#editBook").onsubmit = (event) => {
    event.preventDefault();
    const input = {
      title: $("#editTitle").value,
      author: $("#editAuthor").value,
      totalPages: $("#editPages").value,
      status: $("#editStatus").value,
      startDate: $("#editStart").value,
      finishDate: $("#editFinish").value,
      completedDate: $("#editCompleted").value,
      currentPage: $("#editPage").value,
    };
    const check = validateBookInput(input);
    if (!check.ok) return showToast(check.errors[0]);
    const result = updateBook(state, book.id, input);
    if (!result.ok) return showToast(result.errors[0]);
    if (input.currentPage !== "") {
      const progress = saveProgress(state, todayISO(), book.id, input.currentPage);
      if (!progress.ok) return showToast(progress.errors[0]);
      if (progress.reachedEnd && state.books.find((item) => item.id === book.id).status !== "finished") {
        if (confirmAction("You reached the last page. Mark this book finished?")) {
          setBookStatus(state, book.id, "finished");
        }
      }
    }
    persist();
    closeModal();
    render();
    showToast("Book saved");
  };
  $("#markFinished").onclick = () => {
    setBookStatus(state, book.id, "finished");
    persist();
    closeModal();
    render();
  };
  $("#deleteBook").onclick = () => {
    if (!confirmAction(`Delete “${book.title}”? You can undo this.`)) return;
    const result = deleteBook(state, book.id);
    persist();
    closeModal();
    location.hash = "#/library";
    render();
    showToast("Book deleted", () => restoreBook(state, result.snapshot));
  };
}

function closeModal() {
  modal.hidden = true;
  modalBody.innerHTML = "";
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `bookbumps-backup-${todayISO()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  state.settings.lastBackupAt = new Date().toISOString();
  persist();
  renderBanner();
  showToast("Backup exported");
}

async function importBackup(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!looksLikeBookbumpsExport(parsed)) {
      showToast("That file is not a Bookbumps backup.");
      return;
    }
    if (!confirmAction("Replace the data on this device with the imported backup?")) return;
    state = migrateToV3(parsed);
    persist();
    render();
    showToast("Backup imported");
  } catch {
    showToast("Import failed");
  }
}

async function backgroundSync() {
  const material = await materialFromMeta();
  if (!material || !syncMeta?.baseUrl) return;
  const result = await syncOnce({
    baseUrl: syncMeta.baseUrl,
    material,
    localState: state,
    lastRevision: syncMeta.lastRevision || 0,
  });
  state = result.state;
  syncMeta.lastRevision = result.revision;
  saveSyncMeta(syncMeta);
  persist();
  render();
}

async function materialFromMeta() {
  if (!syncMeta?.vaultId || !syncMeta?.masterKey) return null;
  return deriveVaultMaterial(syncMeta.vaultId, parseMasterKey(syncMeta.masterKey));
}

async function enableOrSync() {
  const baseUrl = ($("#syncUrl")?.value || syncMeta?.baseUrl || "").trim();
  if (!baseUrl) return showToast("Enter the sync server URL first.");
  try {
    let material = await materialFromMeta();
    if (!material) {
      material = await createVaultKeys();
      syncMeta = {
        enabled: true,
        baseUrl,
        vaultId: material.vaultId,
        masterKey: serializeMasterKey(material.masterKey),
        lastRevision: 0,
      };
    } else {
      syncMeta.enabled = true;
      syncMeta.baseUrl = baseUrl;
    }
    const result = await syncOnce({
      baseUrl,
      material,
      localState: state,
      lastRevision: syncMeta.lastRevision || 0,
    });
    state = result.state;
    syncMeta.lastRevision = result.revision;
    saveSyncMeta(syncMeta);
    persist();
    render();
    showToast(result.conflicts?.length ? "Synced with conflicts to review" : "Synced");
  } catch (error) {
    showToast(error.message || "Sync failed");
  }
}

async function showPairing() {
  const material = await materialFromMeta();
  if (!material) return showToast("Turn on sync first.");
  const code = encodePairingCode(material.vaultId, material.masterKey);
  const out = $("#pairOut");
  out.hidden = false;
  out.textContent = code;
}

async function pairDevice() {
  const baseUrl = $("#syncUrl").value.trim();
  if (!baseUrl) return showToast("Enter the sync server URL first.");
  try {
    const decoded = decodePairingCode($("#pairCode").value);
    const material = await deriveVaultMaterial(decoded.vaultId, decoded.masterKey);
    syncMeta = {
      enabled: true,
      baseUrl,
      vaultId: material.vaultId,
      masterKey: serializeMasterKey(material.masterKey),
      lastRevision: 0,
    };
    const result = await syncOnce({ baseUrl, material, localState: state, lastRevision: 0 });
    state = result.state;
    syncMeta.lastRevision = result.revision;
    saveSyncMeta(syncMeta);
    persist();
    render();
    showToast("Device paired");
  } catch (error) {
    showToast(error.message || "Pairing failed");
  }
}

function turnOffSync() {
  if (!confirmAction("Turn off sync on this device? Local data stays here.")) return;
  syncMeta = syncMeta ? { ...syncMeta, enabled: false } : null;
  saveSyncMeta(syncMeta);
  render();
}

async function deleteSyncedCopy() {
  if (!syncMeta?.enabled) return showToast("Sync is not on.");
  if (!confirmAction("Delete the encrypted copy from the sync server? Local data stays here.")) return;
  try {
    const material = await materialFromMeta();
    await deleteRemoteVault(syncMeta.baseUrl, material);
    syncMeta = null;
    saveSyncMeta(null);
    render();
    showToast("Synced copy deleted");
  } catch (error) {
    showToast(error.message || "Could not delete synced copy");
  }
}

function render() {
  route = parseRoute();
  setNav();
  renderBanner();
  if (route.name === "home") renderHome();
  else if (route.name === "library") renderLibrary();
  else if (route.name === "insights") renderInsights();
  else if (route.name === "more") renderMore();
  else if (route.name === "book") renderBook();
  view.querySelectorAll("[data-book]").forEach((btn) => {
    btn.onclick = () => {
      location.hash = `#/book/${btn.dataset.book}`;
    };
  });
  view.querySelectorAll("[data-page-book]").forEach((form) => {
    form.onsubmit = (event) => {
      event.preventDefault();
      const bookId = form.dataset.pageBook;
      const page = form.querySelector("input").value;
      const result = saveProgress(state, todayISO(), bookId, page);
      if (!result.ok) return showToast(result.errors[0]);
      if (result.reachedEnd && confirmAction("You reached the last page. Mark this book finished?")) {
        setBookStatus(state, bookId, "finished");
      }
      persist();
      render();
      showToast("Page updated");
    };
  });
}

function bindChrome() {
  window.addEventListener("hashchange", render);
  $("#closeModal").onclick = closeModal;
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeModal();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && route.name === "home") renderHome();
  });
  setInterval(() => {
    if (state?.timer?.running && route.name === "home") {
      const face = $("#timerFace");
      if (!face) return;
      const elapsed = timerElapsedMs(state.timer);
      const mm = String(Math.floor(elapsed / 60000)).padStart(2, "0");
      const ss = String(Math.floor((elapsed % 60000) / 1000)).padStart(2, "0");
      face.textContent = `${mm}:${ss}`;
    }
  }, 500);
}

async function boot() {
  const loaded = loadState();
  state = loaded.state;
  persist();
  if (!location.hash) location.hash = "#/home";
  bindChrome();
  render();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  if (loaded.migrated) showToast("Your existing reading data was kept.");
  if (syncMeta?.enabled && syncMeta.baseUrl) {
    backgroundSync().catch(() => {});
  }
}

boot();
