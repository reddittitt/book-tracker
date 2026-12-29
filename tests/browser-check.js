import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const base = "http://127.0.0.1:4173";
const outDir = "/opt/cursor/artifacts";
fs.mkdirSync(outDir, { recursive: true });

const sample = {
  schemaVersion: 3,
  settings: {
    activeYear: 2026,
    pagesPerHour: 32,
    coverSearchEnabled: false,
    lastBackupAt: new Date().toISOString(),
    backupReminderSnoozedUntil: null,
    shareRecapBookIds: [],
  },
  years: {
    2026: { booksGoal: 24, minutesGoal: 12000 },
  },
  books: [
    { id: "b1", title: "Lantern Street", author: "Mira Chen", totalPages: 240, status: "reading", startDate: "2026-12-10", finishDate: "2027-01-08", currentPage: 86, coverUrl: "", shelves: [] },
    { id: "b2", title: "Quiet Orchard", author: "Ben Hale", totalPages: 188, status: "reading", startDate: "2026-12-18", finishDate: "2027-01-15", currentPage: 24, coverUrl: "", shelves: [] },
    { id: "b3", title: "Copper Line", author: "Ada Moss", totalPages: 312, status: "want", currentPage: 0, coverUrl: "", shelves: [] },
    { id: "b4", title: "North Harbor", author: "Eli Moss", totalPages: 276, status: "finished", startDate: "2026-10-01", finishDate: "2026-11-02", completedDate: "2026-11-01", currentPage: 276, coverUrl: "", shelves: [] },
    { id: "b5", title: "Paper Kites", author: "Jon Park", totalPages: 154, status: "paused", startDate: "2026-09-12", currentPage: 40, coverUrl: "", shelves: [] },
  ],
  dailyMinutes: [
    { id: "m1", date: "2026-12-20", minutes: 35 },
    { id: "m2", date: "2026-12-21", minutes: 50 },
    { id: "m3", date: "2026-12-22", minutes: 20 },
    { id: "m4", date: "2026-12-24", minutes: 45 },
    { id: "m5", date: "2026-12-26", minutes: 60 },
    { id: "m6", date: "2026-12-27", minutes: 40 },
    { id: "m7", date: "2026-12-28", minutes: 55 },
    { id: "m8", date: "2026-12-29", minutes: 25 },
  ],
  progress: [
    { id: "p1", date: "2026-12-28", bookId: "b1", currentPage: 86 },
    { id: "p2", date: "2026-12-27", bookId: "b2", currentPage: 24 },
  ],
  tombstones: [],
  conflicts: [],
  timer: { running: false, startedAt: null, accumulatedMs: 0, date: "2026-12-29" },
  meta: { deviceId: "sample-device", updatedAt: new Date().toISOString() },
};

function assert(cond, message) {
  if (!cond) throw new Error(message);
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

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto(`${base}/#/home`, { waitUntil: "networkidle0" });
  await page.evaluate((data) => {
    localStorage.clear();
    localStorage.setItem("bookbumps.v3", JSON.stringify(data));
  }, sample);
  await page.reload({ waitUntil: "networkidle0" });

  const homeText = await page.evaluate(() => document.body.innerText);
  assert(homeText.includes("Bookbumps"), "brand missing");
  assert(homeText.includes("Lantern Street"), "current book missing");
  assert(homeText.includes("Today"), "today card missing");
  assert(!homeText.includes("Reading Tracker"), "old brand still present");
  const minutesValue = await page.$eval("#minutesTotal", (el) => el.value);
  assert(minutesValue === "25", "saved day minutes were not prefilled");
  await page.screenshot({ path: path.join(outDir, "mobile_dashboard.png") });

  await page.click('.tabbar a[data-route="library"]');
  await page.waitForSelector(".book-card");
  const libraryText = await page.evaluate(() => document.body.innerText);
  assert(libraryText.includes("Library"), "library heading missing");
  await page.screenshot({ path: path.join(outDir, "mobile_library.png") });

  await page.click('.tabbar a[data-route="insights"]');
  await page.waitForSelector(".heatmap");
  await page.screenshot({ path: path.join(outDir, "mobile_insights.png") });

  await page.goto(`${base}/#/library`, { waitUntil: "networkidle0" });
  assert((await page.evaluate(() => location.hash)) === "#/library", "library hash missing");
  await page.reload({ waitUntil: "networkidle0" });
  assert((await page.evaluate(() => document.body.innerText)).includes("Library"), "reload lost library tab");

  await page.click(".book-card");
  await page.waitForSelector("#modal:not([hidden])");
  const modalHidden = await page.$eval("#modal", (el) => el.hidden);
  assert(modalHidden === false, "dialog stayed hidden");
  await page.keyboard.press("Escape");

  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  await page.goto(`${base}/#/home`, { waitUntil: "networkidle0" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  assert(!overflow, "desktop home overflows horizontally");
  await page.screenshot({ path: path.join(outDir, "desktop_dashboard.png") });

  await page.goto(`${base}/#/library`, { waitUntil: "networkidle0" });
  const libOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  assert(!libOverflow, "desktop library overflows horizontally");
  await page.screenshot({ path: path.join(outDir, "desktop_library.png") });

  // Migration path
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.removeItem("bookbumps.v3");
    localStorage.setItem("readingTrackerPremium.v2_1", JSON.stringify({
      settings: { year: 2026, booksGoal: 40, minutesGoal: 10000, pagesPerHour: 28 },
      books: [{ id: "legacy-1", title: "Kept Harbor", totalPages: 160, startDate: "2026-12-01", finishDate: "2027-01-04", finished: false, currentlyReading: true }],
      dailyMinutes: [{ id: "lm1", date: "2026-12-28", minutes: 33 }],
      progress: [{ id: "lp1", date: "2026-12-28", bookId: "legacy-1", currentPage: 41 }],
    }));
  });
  await page.goto(`${base}/?migrate=1#/home`, { waitUntil: "networkidle0" });
  const migrated = await page.evaluate(() => document.body.innerText);
  assert(migrated.includes("Kept Harbor"), "legacy book was lost");
  assert(migrated.includes("33") || migrated.includes("Streak"), "legacy minutes were lost");

  // Year rollover view
  await page.evaluate((data) => {
    localStorage.setItem("bookbumps.v3", JSON.stringify({ ...data, settings: { ...data.settings, activeYear: 2027 }, years: { ...data.years, 2027: { booksGoal: 24, minutesGoal: 12000 } } }));
  }, sample);
  await page.reload({ waitUntil: "networkidle0" });
  const yearText = await page.evaluate(() => document.body.innerText);
  assert(yearText.includes("0 / 365") || yearText.includes("0 / 366"), "future year elapsed days should be zero");
  assert(!yearText.includes("1 / 365"), "future year still shows 1/365");

  console.log("browser checks passed");
} finally {
  await browser.close();
}
