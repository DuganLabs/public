import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { onRequestGet as catalogue } from "../functions/api/admin/catalogue.js";
import { onRequestPost as add } from "../functions/api/admin/puzzles.js";
import { onRequestPatch as edit } from "../functions/api/admin/puzzles/[id].js";
import { catalogueRow, scheduleWindow, statsSummary } from "./admin-stats.js";

describe("catalogueRow", () => {
  const base = { id: 9, category: "FAIRY TALES", phrase: "HAPPILY EVER AFTER", anchors: [{ wi: 0, li: 0 }, { wi: 2, li: 0 }], par: null, status: "approved", submittedBy: "house" };

  it("derives par when the row has none, and says so", () => {
    const r = catalogueRow({ ...base, plays: 0, wins: 0, avgWinScore: null });
    // A clean solve: (16 letters − 2 anchors) × 5 + 3 words × 10.
    assert.equal(r.par, 100);
    assert.equal(r.parIsDerived, true);
    assert.equal(r.winRate, null);
    assert.equal(r.winRateLabel, "—");
  });

  it("uses a stored par and computes the win rate", () => {
    const r = catalogueRow({ ...base, par: 120, plays: 40, wins: 10, avgWinScore: 90.4 });
    assert.equal(r.par, 120);
    assert.equal(r.parIsDerived, false);
    assert.equal(r.winRate, 0.25);
    assert.equal(r.winRateLabel, "25%");
    assert.equal(r.avgWinScore, 90);
    assert.equal(r.suspicious, false);
  });

  it("flags a puzzle almost nobody solves — once there are enough plays to say so", () => {
    assert.equal(catalogueRow({ ...base, plays: 40, wins: 2, avgWinScore: 50 }).suspicious, true);
    assert.equal(catalogueRow({ ...base, plays: 5, wins: 0, avgWinScore: null }).suspicious, false);
  });

  it("flags a puzzle everybody beats par on by a mile", () => {
    assert.equal(catalogueRow({ ...base, par: 60, plays: 30, wins: 25, avgWinScore: 140 }).suspicious, true);
  });
});

describe("scheduleWindow", () => {
  const puzzlesById = new Map([[1097, { category: "BEATLES SONGS", phrase: "HEY JUDE" }]]);

  it("lists every day in the window, filled or not", () => {
    const w = scheduleWindow({
      fromDay: "2026-09-13", days: 3,
      rows: [{ day: "2026-09-14", puzzleId: 1097, pinned: 1 }],
      completions: [{ day: "2026-09-13", plays: 4, wins: 1, avgWinScore: 70 }],
      puzzlesById,
    });
    assert.deepEqual(w.map(d => d.day), ["2026-09-13", "2026-09-14", "2026-09-15"]);
    assert.equal(w[0].puzzleId, null);
    assert.equal(w[0].winRateLabel, "25%");
    assert.equal(w[1].pinned, true);
    assert.equal(w[1].category, "BEATLES SONGS");
    assert.equal(w[2].plays, 0);
    assert.equal(w[2].winRateLabel, "—");
  });

  it("does not throw on a scheduled puzzle that has since been removed", () => {
    const w = scheduleWindow({ fromDay: "2026-09-13", days: 1, rows: [{ day: "2026-09-13", puzzleId: 4, pinned: 0 }], completions: [], puzzlesById });
    assert.equal(w[0].puzzleId, 4);
    assert.equal(w[0].category, null);
  });
});

describe("statsSummary", () => {
  it("totals the last seven days and the daily win rate", () => {
    const s = statsSummary({
      totals: { rounds: 603, dailyResults: 4, dailyWins: 1, dailyPlayers: 3, shareCards: 14, puzzles: 432, pending: 0, users: 3 },
      roundsByDay: Array.from({ length: 10 }, (_, i) => ({ day: `2026-09-${String(i + 1).padStart(2, "0")}`, rounds: 10, won: 3, lost: 7 })),
    });
    assert.equal(s.rounds, 603);
    assert.equal(s.roundsLast7, 70);
    assert.equal(s.dailyWinRateLabel, "25%");
    assert.equal(s.days.length, 10);
  });

  it("survives empty tables", () => {
    const s = statsSummary({ totals: null, roundsByDay: null });
    assert.equal(s.rounds, 0);
    assert.equal(s.dailyWinRateLabel, "—");
    assert.deepEqual(s.days, []);
  });
});

describe("admin catalogue writes and rereads", () => {
  // Real handlers, D1 SQL and migrated schema. Only the bindings are local substitutes.
  function game(t) {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const dir = new URL("../migrations/", import.meta.url);
    db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
    for (const file of readdirSync(dir).filter(name => name.endsWith(".sql")).sort()) {
      db.exec(readFileSync(new URL(file, dir), "utf8"));
    }
    db.exec("INSERT INTO users(id,handle,role) VALUES('a','maple','admin')");
    db.prepare("INSERT INTO puzzles(id,category,phrase,anchors,par) VALUES(1,'NATURE','TALL PINES',?,60)")
      .run(JSON.stringify([{ wi: 1, li: 4 }]));
    const prepare = (sql, values = []) => ({
      bind: (...args) => prepare(sql, args),
      first: () => db.prepare(sql).get(...values) ?? null,
      all: () => ({ results: db.prepare(sql).all(...values) }),
      run: () => ({ meta: db.prepare(sql).run(...values) }),
    });
    const origin = "https://private.t4bs.com";
    async function call(handler, method, path, body, role = "owner") {
      const headers = { origin, "content-type": "application/json" };
      if (role) headers.cookie = "dl_owner_session=synthetic";
      const request = new Request(origin + "/api/admin/" + path, { method, headers, body: JSON.stringify(body) });
      const OWNER = { fetch: () => Response.json({ ok: true, role, primary: role === "owner", email: "fixture@example.com" }) };
      return handler({ request, params: { id: "1" }, env: { DB: { prepare }, ADMIN_HANDLES: "maple", OWNER } });
    }
    return {
      post: (body, role) => call(add, "POST", "puzzles", body, role),
      patch: (body, role) => call(edit, "PATCH", "puzzles/1", body, role),
      async rows() {
        const response = await call(catalogue, "GET", "catalogue");
        assert.equal(response.status, 200);
        return response.json();
      },
    };
  }

  const puzzle = { category: "  sky  ", phrase: "  blue   skies  ", par: 90 };
  const anchors = [{ wi: 0, li: 2 }, { wi: 1, li: 3 }];
  const input = { ...puzzle, anchors: [anchors[1], anchors[0], anchors[1]] };
  const normalized = { category: "SKY", phrase: "BLUE SKIES", anchors, par: 90 };

  it("adds approved puzzles with normalized fields and defaults only absent or empty anchors", async t => {
    const { post, rows } = game(t);
    const suggested = [{ wi: 0, li: 1 }, { wi: 1, li: 0 }];
    for (const [body, expected] of [[input, anchors], [puzzle, suggested], [{ ...puzzle, anchors: [] }, suggested]]) {
      const response = await post(body);
      assert.equal(response.status, 201);
      const { id } = await response.json();
      const { category, phrase, anchors: saved, par, status, submittedBy } = (await rows()).find(item => item.id === id);
      assert.deepEqual({ category, phrase, anchors: saved, par, status, submittedBy },
        { ...normalized, anchors: expected, status: "approved", submittedBy: "maple" });
    }
    assert.equal((await rows()).length, 4);
  });

  it("persists category, phrase and manual anchors together, preserving omitted anchors and regenerating cleared ones", async t => {
    const { patch, rows } = game(t);
    const [before] = await rows();
    const response = await patch(input);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: 1, ...normalized });
    const saved = { ...before, ...normalized };
    assert.deepEqual(await rows(), [saved]);
    assert.equal((await patch({ phrase: "dark cloud" })).status, 200);
    assert.deepEqual(await rows(), [{ ...saved, phrase: "DARK CLOUD" }]);
    assert.equal((await patch({ phrase: "summer sun", anchors: [] })).status, 200);
    assert.deepEqual(await rows(), [{ ...saved, phrase: "SUMMER SUN", anchors: [{ wi: 0, li: 0 }, { wi: 1, li: 1 }] }]);
  });

  it("rejects invalid coordinates without adding a row or partially updating par or status", async t => {
    const { post, patch, rows } = game(t);
    const before = await rows();
    for (const invalid of [null, "0:1", [null], [{ wi: 0.5, li: 1 }], [{ wi: 0, li: 1.5 }], [{ wi: -1, li: 1 }], [{ wi: 1, li: 5 }]]) {
      const body = { ...puzzle, anchors: invalid };
      assert.equal((await post(body)).status, 400);
      assert.equal((await patch({ ...body, status: "retired" })).status, 400);
    }
    // A replacement phrase must still fit the retained anchor at the end of PINES.
    assert.equal((await patch({ phrase: "summer sun", par: 100 })).status, 400);
    assert.equal((await patch({ category: null, par: 100 })).status, 400);
    assert.deepEqual(await rows(), before);
  });

  it("keeps signed-out visitors and read-only owners from adding or editing puzzles", async t => {
    const { post, patch, rows } = game(t);
    const before = await rows();
    for (const role of [null, "reader"]) {
      assert.equal((await post(input, role)).status, 401);
      assert.equal((await patch(input, role)).status, 401);
    }
    assert.deepEqual(await rows(), before);
  });
});
