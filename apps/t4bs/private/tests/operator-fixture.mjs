/* Only the UI is under test here. Synthetic identities and read responses
   exercise the product's real SSR and Vite hydration bundle. No auth store,
   schedule generation, D1, remote assets or API server. The review
   interaction tests can advance their own private in-memory queue. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { loadAssets } from "../src/bn/server/manifest.js";
import { renderPage, PRIVATE_ORIGIN } from "../src/bn/server/render.js";
import { scheduleWindow, statsSummary } from "../shared/admin-stats.js";
import { shiftDay } from "../shared/daily.js";

export const audit = createRequire(new URL("../../../../tools/audit/package.json", import.meta.url));
export const output = fileURLToPath(new URL("../../../../dist/audit/t4bs-operator/after/", import.meta.url));
export const origin = PRIVATE_ORIGIN;
export const routes = ["admin", "moderate"];

const catalogue = [
  ["OUTDOORS", "A WALK IN THE PARK"], ["FOOD AND DRINK", "FRESH APPLE PIE"],
  ["OUTDOORS", "THE LONG WAY HOME"], ["SPORTS", "PHOTO FINISH"],
  ["EVERYDAY SAYINGS", "BETTER LATE THAN NEVER"], ["NATURE", "SPRING RAIN"],
].map(([category, phrase], i) => ({
  id: i + 101, category, phrase, anchors: [{ wi: 0, li: 0 }], par: 65 + 5 * i,
  parIsDerived: i % 2 === 0, status: i === 4 ? "retired" : "approved",
  submittedBy: i % 2 ? "moss" : "reed", plays: i === 3 ? 24 : 48, wins: i === 3 ? 1 : 24,
  winRate: i === 3 ? 1 / 24 : 0.5, winRateLabel: i === 3 ? "4%" : "50%", avgWinScore: 70, suspicious: i === 3,
}));
const approved = catalogue.filter(c => c.status === "approved")
  .map(({ id, category, phrase, submittedBy }) => ({ id, category, phrase, submittedBy }));
const extended = Array.from({ length: 37 }, (_, i) => ({
  ...catalogue[0], id: 107 + i,
  phrase: ["COOL", "QUIET", "WARM", "STILL", "BRIGHT", "CALM", "CLEAR"][Math.floor(i / 6)]
    + " " + ["MORNING", "EVENING", "WATERS", "DAY", "SKIES", "HOURS"][i % 6],
}));
const pending = [
  { id: 21, category: "NATURE", phrase: "GARDEN AFTER THE RAIN", submittedBy: "sunbeam" },
  { id: 22, category: "ON THE ROAD", phrase: "AROUND THE CORNER", submittedBy: "moss" },
  { id: 23, category: "FOOD AND DRINK", phrase: "SWEET AND SOUR", submittedBy: "dune" },
];
const elevated = [{ id: "a", handle: "maple", role: "admin" }, { id: "b", handle: "fern", role: "moderator" }];
const today = "2026-09-15";
const fromDay = shiftDay(today, -14);
const schedule = {
  today, days: scheduleWindow({
    fromDay, days: 44,
    rows: Array.from({ length: 44 }, (_, i) => ({
      day: shiftDay(fromDay, i), puzzleId: approved[i % approved.length].id, pinned: Number(i === 15),
    })),
    completions: [{ day: today, plays: 15, wins: 9, avgWinScore: 71 }],
    puzzlesById: new Map(approved.map(row => [row.id, row])),
  }),
};
const stats = statsSummary({
  totals: { rounds: 264, dailyResults: 15, dailyWins: 9, dailyPlayers: 15, shareCards: 4, puzzles: 6, pending: 3, users: 24 },
  roundsByDay: [{ day: today, rounds: 16, won: 9, lost: 6 }],
});

export async function bundle() {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const { output: chunks } = await build({ root, build: { write: false }, logLevel: "silent", envFile: false });
  const files = new Map(chunks.map(item => ["/" + item.fileName, item.code ?? item.source]));
  const assets = await loadAssets({
    ASSETS: { fetch: req => new Response(files.get(new URL(req.url).pathname)) },
  }, new URL(origin));
  assert.ok(files.has(assets.js) && assets.css.length > 0, "Vite hydration entry with CSS");
  for (const icon of ["favicon-light.png", "favicon-dark.png", "favicon.svg", "favicon.ico"]) {
    files.set("/" + icon, await readFile(new URL("../public/" + icon, import.meta.url)));
  }
  return { files, assets };
}

const mime = { js: "text/javascript", css: "text/css", png: "image/png", svg: "image/svg+xml", ico: "image/x-icon", woff2: "font/woff2" };
const json = (data, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(data) });

export function fixture({ files, assets }, route, {
  role = route === "admin" ? "admin" : "moderator", state = "ready", large = false,
} = {}) {
  assert.ok(routes.includes(route));
  const admin = role === "admin";
  const moderator = admin || role === "moderator";
  const user = role ? { role, handle: "maple", isAdmin: admin, isModerator: moderator } : null;
  const allowed = route === "admin" ? admin : moderator;
  const puzzles = large ? [...catalogue, ...extended] : catalogue;
  const model = data => state === "empty" ? [] : state === "ready" ? data : null;
  const html = renderPage({
    route, pathname: "/" + route, user, daily: null, play: null, error: null, submit: { existingCategories: [] },
    admin: {
      forbidden: !admin, currentHandle: user?.handle, elevated: admin && route === "admin" ? elevated : null,
      catalogue: admin && route === "admin" ? model(puzzles) : null,
    },
    moderate: {
      forbidden: !moderator, pending: moderator && route === "moderate" ? model(pending) : null,
      catalogue: moderator && route === "moderate" ? model(approved) : null,
    },
  }, assets);
  const requests = [];
  const replies = {
    "/api/admin/catalogue": puzzles, "/api/admin/stats": stats, "/api/admin/schedule": schedule,
    "/api/moderate/pending": pending, "/api/moderate/catalogue": approved,
    "/api/moderate/decided": [{ id: 19, category: "NATURE", phrase: "WINTER SUN", submittedBy: "moss",
      status: "rejected", reason: "Duplicate phrase", decidedBy: "fern" }],
    "/api/moderate/users": elevated,
  };
  function get({ pathname, searchParams }) {
    if (pathname === "/" + route) return { contentType: "text/html;charset=utf-8", body: html };
    if (files.has(pathname)) {
      const contentType = mime[pathname.split(".").at(-1)];
      if (contentType) return { contentType, body: files.get(pathname) };
    }
    if (pathname === "/api/daily") return json({ day: today });
    if (pathname === "/api/auth/me") return json({ user });
    if (!Object.hasOwn(replies, pathname)) return null;
    requests.push(pathname);
    if (!allowed || (!admin && !["/api/moderate/pending", "/api/moderate/catalogue"].includes(pathname))) return null;
    if (state === "error") return json({ error: "http-503" }, 503);
    if (pathname === "/api/moderate/users" && searchParams.get("q") === "reed") {
      return json([{ id: "c", handle: "reed", role: "user" }]);
    }
    return json(state === "empty" ? [] : replies[pathname]);
  }
  function reviewed({ id, status, reason }) {
    assert.ok(moderator && allowed && id === 21 && ["approved", "rejected"].includes(status));
    const row = { ...pending[0], status, reason, decidedBy: user.handle };
    replies["/api/moderate/pending"] = pending.slice(1);
    replies["/api/moderate/decided"].unshift(row);
    return json(row);
  }
  const rows = { elevated, puzzles: model(puzzles) ?? [], pending: model(pending) ?? [] };
  return { get, requests, html, rows, reviewed, recover: () => { state = "ready"; } };
}
