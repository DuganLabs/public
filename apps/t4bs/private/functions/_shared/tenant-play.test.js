import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { tenantPlay } from "./tenant-play.js";
import { d1Sessions, d1ShareCards } from "./d1.js";

const host = "https://play.t4bs.com";
const first = "0a000000-0000-4000-8000-000000000001";
const second = "0a000000-0000-4000-8000-000000000002";
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const file of ["schema.sql", "migrations/0001_roles_and_share_cards.sql", "migrations/0002_share_cards_puzzle_id.sql", "migrations/0004_v2_engine.sql", "migrations/0005_daily_schedule.sql", "migrations/0006_submission_reason.sql"]) db.exec(readFileSync(new URL("../../" + file, import.meta.url), "utf8"));
  db.exec("INSERT INTO puzzles(category,phrase,anchors) VALUES ('Testing','OPEN THE BOX','[]')");
  const stmt = (sql, args = []) => ({ bind: (...values) => stmt(sql, values), all: () => ({results: db.prepare(sql).all(...args)}), first: () => db.prepare(sql).get(...args) ?? null, run: () => ({meta: db.prepare(sql).run(...args)}) });
  const active = new Map([["first", first], ["second", second]]);
  const env = { DB: { prepare: sql => stmt(sql) }, OWNER: { fetch: async (url, init) => {
    const req = new Request(url, init);
    if (new URL(req.url).pathname !== "/api/play/access") return new Response(null, { status: 404 });
    const cookie = req.headers.get("cookie") || "";
    const player = active.get(cookie.slice("__Host-gp-tenant=".length));
    return player ? Response.json({ access: "player", player }) : new Response(null, { status: 403 });
  } } };
  const run = (path, who = "", body, origin = host) => tenantPlay({env, request: new Request(host + path, { method: body ? "POST" : "GET", headers: { cookie: "__Host-gp-tenant=" + who, origin, "content-type": "application/json" }, ...(body ? {body: JSON.stringify(body)} : {}) })}, () => new Response("fixture"));
  return { db, env, active, run };
}

test("invited game API checks current membership, keeps rounds separate and fails closed after revocation", async t => {
  const { run, active, db, env } = fixture(t);
  assert.equal((await run("/api/daily")).status, 403);
  const me = await (await run("/api/auth/me", "first")).json();
  assert.equal(me.user.role, "user");
  assert.match(me.user.progress, /^[a-f0-9]{64}$/);
  assert.equal((await run("/api/admin/catalogue", "first")).status, 403);
  assert.equal((await run("/api/session", "first", { mode: "daily" }, "https://example.com")).status, 403);
  const started = await run("/api/session", "first", { mode: "daily" });
  assert.equal(started.status, 200);
  const { sessionId } = await started.json();
  assert.equal((await run("/api/session/" + sessionId, "first")).status, 200);
  assert.notEqual((await run("/api/session/" + sessionId, "second")).status, 200);
  const finished = await run("/api/allin", "first", { sessionId, wordsGuess: ["OPEN", "THE", "BOX"] });
  assert.equal(finished.status, 200);
  assert.equal((await finished.json()).finished, "won");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM daily_results").get().n, 1);
  const minted = await run("/api/share-cards", "first", { sessionId });
  assert.equal(minted.status, 200);
  const { id, url } = await minted.json();
  assert.equal(url, host + "/s/" + id);
  assert.notEqual((await run("/api/share-cards", "second", { sessionId })).status, 200);
  assert.equal((await run("/s/" + id, "second")).status, 200);
  assert.equal((await run("/s/" + id)).status, 403);
  let reads = 0; env.OG_CACHE = { get: async () => { reads++; return new Uint8Array([1, 2, 3]).buffer; } };
  assert.equal((await run("/og/score/" + id + ".png", "second")).status, 200);
  assert.equal((await run("/og/score/" + id + ".png")).status, 403);
  const { onRequestGet } = await import("../og/score/[id].js");
  assert.equal((await onRequestGet({ env, params: { id } })).status, 404);
  assert.equal(reads, 1);
  active.delete("first");
  assert.equal((await run("/api/daily", "first")).status, 403);
  assert.equal((await run("/api/daily", "second")).status, 200);
});

test("private and play round/share stores do not infer old ownership or cross surface", async t => {
  const {env} = fixture(t);
  const user = { id: "synthetic-owner" };
  const key = "u:" + user.id;
  const legacy = d1Sessions(env.DB, undefined, key);
  const play = d1Sessions(env.DB, user);
  await legacy.create("old", {puzzleId: 1, playerKey: key});
  await play.create("new", {puzzleId: 1, playerKey: key});
  assert.equal(await play.get("old"), null);
  assert.equal(await legacy.get("new"), null);
  assert.equal((await play.get("new")).surface, "play");
  const card = {id: "fixture", userId: user.id, category: "Testing", score: 20, won: true, grid: "grid"};
  await d1ShareCards(env.DB, true).create(card);
  assert.equal(await d1ShareCards(env.DB).get(card.id), null);
  assert.equal((await d1ShareCards(env.DB, true).get(card.id)).score, 20);
});
