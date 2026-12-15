#!/usr/bin/env node
// PM agent runner. Reads apps/<app>/pm/ (product.md, cards/, briefs/), runs a role, applies only
// FSM-legal moves, and with --write rewrites only the card and brief files that changed (new items get collision-free ids).
// Writes are atomic (temp file + rename) and refuse empty output or output shorter than the file it replaces,
// unless the proposal intentionally edits that item or --allow-shrink is passed (duganlabs T64, brief F36).
//
//   node tools/pm/agent.mjs <app> status                       # deterministic report, no model
//   node tools/pm/agent.mjs <app> queue [--lane openclaw@mini] # accepted tasks -> meshq add argv (JSON, not sent)
//   node tools/pm/agent.mjs <app> propose --role tpm|sem
//        [--model none|ollama:<model>|openrouter:<model>] [--reply <file>] [--write] [--allow-shrink]
//
// Model order (cheap first): ollama:<model> (local, OLLAMA_HOST, default http://127.0.0.1:11434),
// then openrouter:<model> (needs OPENROUTER_API_KEY in the environment, e.g. `doppler run --`;
// the key is never printed). --model none prints the prompt so any agent (Hermes, Antigravity,
// Chief) can answer it and hand the reply back with --reply. --write rewrites the markdown (the generated
// board views are refreshed locally and never committed); ship it through the normal PR flow.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseProduct, serializeProduct, serializeCard, serializeBrief } from '../../libs/pm/src/model.js';
import { readApp, readEpics } from './lib.mjs';
import { safeWriteAll } from './safe-write.mjs';
import { buildPrompt, parseProposals, applyProposals, queueItems, report } from '../../libs/pm/src/runner.js';

const [app, cmd = 'status', ...rest] = process.argv.slice(2);
const opt = (name, def) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : def; };
const flag = (name) => rest.includes(`--${name}`);
if (!app || !existsSync(`apps/${app}/pm/product.md`)) {
  console.error('usage: node tools/pm/agent.mjs <app> status|queue|propose [...] (run from the repo root; app needs apps/<app>/pm/)');
  process.exit(2);
}
const dir = `apps/${app}/pm`;
const productMd = readFileSync(`${dir}/product.md`, 'utf8');
const pm = readApp(app, { epics: readEpics().epics });

async function callModel(model, { system, user }) {
  const [provider, ...rest] = model.split(':');
  const name = rest.join(':');
  if (provider === 'ollama') {
    const host = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434';
    const res = await fetch(`${host.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: name, stream: false, options: { temperature: 0.2 }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!res.ok) throw new Error(`ollama ${res.status}`);
    return (await res.json()).message?.content ?? '';
  }
  if (provider === 'openrouter') {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) throw new Error('OPENROUTER_API_KEY is not set (run under `doppler run --`)');
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: name, temperature: 0.2, max_tokens: 1200, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!res.ok) throw new Error(`openrouter ${res.status}`);
    return (await res.json()).choices?.[0]?.message?.content ?? '';
  }
  throw new Error(`unknown model provider '${provider}' (use ollama:<model>, openrouter:<model> or none)`);
}

/** Keep the line endings the file already has, so a CRLF working copy is not rewritten to LF (and never shrinks by its CRs). */
function keepEol(path, text) {
  if (!existsSync(path)) return text;
  const prev = readFileSync(path, 'utf8');
  return prev.includes('\r\n') ? text.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n') : text;
}

if (cmd === 'status') {
  console.log(JSON.stringify(report(pm), null, 2));
} else if (cmd === 'queue') {
  console.log(JSON.stringify(queueItems(pm, { lane: opt('lane', 'openclaw@mini') }), null, 2));
} else if (cmd === 'propose') {
  const role = opt('role');
  const prompt = buildPrompt(role, pm);
  const model = opt('model', 'none');
  const replyFile = opt('reply');
  let reply;
  if (replyFile) reply = readFileSync(replyFile, 'utf8');
  else if (model === 'none') { console.log(`--- system ---\n${prompt.system}\n--- user ---\n${prompt.user}`); process.exit(0); }
  else reply = await callModel(model, prompt);
  const { pm: next, applied, rejected } = applyProposals(pm, parseProposals(reply), { role });
  console.log(JSON.stringify({ role, model: replyFile ? 'reply-file' : model, applied, rejected: rejected.map((r) => ({ proposal: r.p, why: r.why })) }, null, 2));
  if (flag('write') && applied.length) {
    // Items an applied proposal names are intentionally edited; only those may legitimately get shorter.
    const touched = new Set(applied.map((a) => a.id));
    mkdirSync(`${dir}/cards`, { recursive: true });
    mkdirSync(`${dir}/briefs`, { recursive: true });
    const plans = [];
    const plan = (path, text, intentional) => plans.push({ path, text: keepEol(path, text), intentional });
    plan(`${dir}/product.md`, serializeProduct(next.product, parseProduct(productMd).doc.order), false);
    for (const c of next.project.backlog) plan(`${dir}/cards/${c.id}.md`, serializeCard(c), touched.has(c.id));
    for (const b of next.briefs ?? []) plan(`${dir}/briefs/${b.file}`, serializeBrief(b), touched.has(b.id));
    const { written, refused } = safeWriteAll(plans, { allowShrink: flag('allow-shrink') });
    if (refused.length) {
      for (const r of refused) console.error(r);
      console.error(`agent.mjs: ${refused.length} file(s) refused; nothing written`);
      process.exit(1);
    }
    if (written.length) console.error(`agent.mjs: wrote ${written.length} file(s)`);
    execFileSync(process.execPath, ['tools/pm/sync.mjs'], { stdio: 'inherit' });
  }
} else {
  console.error(`unknown command '${cmd}'`);
  process.exit(2);
}
