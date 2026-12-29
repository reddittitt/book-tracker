import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const base = "http://127.0.0.1:4173";
const outDir = "/opt/cursor/artifacts";
fs.mkdirSync(outDir, { recursive: true });

function cover(id) {
  return `https://covers.openlibrary.org/b/id/${id}-M.jpg`;
}

function minutesSeries() {
  const rows = [];
  const start = new Date(2026, 7, 1);
  const end = new Date(2026, 11, 29);
  let i = 0;
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0 && i % 3 === 0) continue;
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    rows.push({ id: `m${i}`, date: iso, minutes: 25 + ((i * 7) % 40) });
    i += 1;
  }
  return rows;
}

const sample = {
  schemaVersion: 3,
  settings: {
    activeYear: 2026,
    pagesPerHour: 32,
    coverSearchEnabled: true,
    lastBackupAt: new Date().toISOString(),
    backupReminderSnoozedUntil: null,
    shareRecapBookIds: [],
  },
  years: {
    2025: { booksGoal: 18, minutesGoal: 9000 },
    2026: { booksGoal: 24, minutesGoal: 12000 },
  },
  books: [
    { id: "b1", title: "Pride and Prejudice", author: "Jane Austen", totalPages: 352, status: "reading", startDate: "2026-12-12", finishDate: "2027-01-10", currentPage: 118, coverUrl: cover(14348537) },
    { id: "b2", title: "The Left Hand of Darkness", author: "Ursula K. Le Guin", totalPages: 304, status: "reading", startDate: "2026-12-20", finishDate: "2027-01-18", currentPage: 64, coverUrl: cover(10618463) },
    { id: "b3", title: "Dune", author: "Frank Herbert", totalPages: 605, status: "want", currentPage: 0, coverUrl: cover(11481354) },
    { id: "b4", title: "The Hobbit", author: "J.R.R. Tolkien", totalPages: 310, status: "finished", startDate: "2026-08-04", finishDate: "2026-08-28", completedDate: "2026-08-26", currentPage: 310, coverUrl: cover(14627509) },
    { id: "b5", title: "Beloved", author: "Toni Morrison", totalPages: 321, status: "finished", startDate: "2026-09-02", finishDate: "2026-09-30", completedDate: "2026-09-27", currentPage: 321, coverUrl: cover(8261367) },
    { id: "b6", title: "Kindred", author: "Octavia E. Butler", totalPages: 287, status: "finished", startDate: "2026-10-03", finishDate: "2026-10-25", completedDate: "2026-10-22", currentPage: 287, coverUrl: cover(8745330) },
    { id: "b7", title: "Circe", author: "Madeline Miller", totalPages: 404, status: "paused", startDate: "2026-11-01", currentPage: 90, coverUrl: cover(8739376) },
    { id: "b8", title: "The Great Gatsby", author: "F. Scott Fitzgerald", totalPages: 187, status: "finished", startDate: "2026-11-10", finishDate: "2026-11-24", completedDate: "2026-11-21", currentPage: 187, coverUrl: cover(10590366) },
  ],
  dailyMinutes: minutesSeries(),
  progress: [
    { id: "p1", date: "2026-12-28", bookId: "b1", currentPage: 118 },
    { id: "p2", date: "2026-12-28", bookId: "b2", currentPage: 64 },
  ],
  tombstones: [],
  conflicts: [],
  timer: { running: false, startedAt: null, accumulatedMs: 0, date: "2026-12-29" },
  meta: { deviceId: "sample-device", updatedAt: new Date().toISOString() },
};

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function assertNoOverflow(page, label) {
  const info = await page.evaluate(() => {
    const offenders = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el.classList.contains("skip")) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > window.innerWidth + 1) {
        offenders.push(`${el.tagName}.${String(el.className).slice(0, 40)} ${Math.round(r.right)}`);
      }
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      offenders: offenders.slice(0, 8),
    };
  });
  assert(info.scrollWidth <= info.clientWidth + 1, `${label} scrollWidth ${info.scrollWidth} > ${info.clientWidth}`);
  assert(info.offenders.length === 0, `${label} overflow: ${info.offenders.join("; ")}`);
}

const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu"],
});

try {
  const page = await browser.newPage();
  page.on("pageerror", (err) => {
    throw err;
  });

  await page.goto(`${base}/#/home`, { waitUntil: "networkidle0" });
  await page.evaluate((data) => {
    localStorage.clear();
    localStorage.setItem("bookbumps.v3", JSON.stringify(data));
  }, sample);
  await page.reload({ waitUntil: "networkidle0" });

  for (const width of [375, 390]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 2 });
    for (const hash of ["#/home", "#/library", "#/insights", "#/more", "#/book/b1"]) {
      await page.goto(`${base}/${hash}`, { waitUntil: "networkidle0" });
      await assertNoOverflow(page, `${width} ${hash}`);
    }
    await page.keyboard.press("Escape");
    await page.goto(`${base}/#/library`, { waitUntil: "networkidle0" });
    await page.click("#openAdd");
    await page.waitForSelector("#bookForm");
    await assertNoOverflow(page, `${width} add books`);
    await page.keyboard.press("Escape");
  }

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto(`${base}/#/home`, { waitUntil: "networkidle0" });
  const homeText = await page.evaluate(() => document.body.innerText);
  assert(homeText.includes("Today"), "today missing");
  assert(homeText.includes("Pride and Prejudice"), "current book missing");
  assert(!homeText.includes("Add timer to today"), "old timer save button still present");
  const homeBox = await page.evaluate(() => {
    const today = document.querySelector(".today-hero")?.getBoundingClientRect();
    const book = document.querySelector(".reading-card")?.getBoundingClientRect();
    return { todayBottom: today?.bottom || 0, bookTop: book?.top || 9999, height: window.innerHeight };
  });
  assert(homeBox.bookTop < homeBox.height - 80, "current book is still hidden below the first screen");
  const coverOk = await page.$eval("img.cover", (img) => img.complete && img.naturalWidth > 0);
  assert(coverOk, "a real cover did not load");
  await page.screenshot({ path: path.join(outDir, "mobile_home.png") });

  await page.goto(`${base}/#/library`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".shelf-book");
  await page.screenshot({ path: path.join(outDir, "mobile_library.png") });

  await page.goto(`${base}/#/insights`, { waitUntil: "networkidle0" });
  const insights = await page.evaluate(() => document.body.innerText);
  assert(insights.includes("Dec") || insights.includes("Aug"), "month names missing");
  await page.screenshot({ path: path.join(outDir, "mobile_insights.png"), fullPage: true });

  await page.goto(`${base}/#/more`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.innerText.includes("Private sync"));
  await page.evaluate(() => {
    [...document.querySelectorAll("h2")].find((el) => el.textContent === "Private sync")?.scrollIntoView({ block: "start" });
  });
  await page.screenshot({ path: path.join(outDir, "mobile_more.png") });

  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  await page.goto(`${base}/#/home`, { waitUntil: "networkidle0" });
  await assertNoOverflow(page, "1280 home");
  await page.screenshot({ path: path.join(outDir, "desktop_home.png") });
  await page.goto(`${base}/#/library`, { waitUntil: "networkidle0" });
  await assertNoOverflow(page, "1280 library");
  await page.screenshot({ path: path.join(outDir, "desktop_library.png") });

  console.log("browser checks passed");
} finally {
  await browser.close();
}
