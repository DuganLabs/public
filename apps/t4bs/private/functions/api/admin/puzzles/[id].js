import { json, error, readJson, requireAdmin } from "../../../_shared/util.js";
import { d1Puzzles } from "../../../_shared/d1.js";
import { validateSubmission, suggestAnchors } from "../../../../shared/submission.js";

/* PATCH /api/admin/puzzles/:id — edit category / phrase / anchors / par /
   status. A phrase or anchor change goes through validateSubmission with
   the row's other values, so an edit cannot produce a puzzle the submit
   form would refuse. status is 'approved' or 'retired'; never deleted. */
export const onRequestPatch = async ({ request, env, params }) => {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;
  const id = Number(params.id);
  if (!Number.isFinite(id)) return error("bad-id", 400);
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return error("bad-body", 400);
  const fields = {};

  if (body.status !== undefined) {
    if (!["approved", "retired"].includes(body.status)) return error("bad-status", 400);
    fields.status = body.status;
  }
  if (body.par !== undefined) {
    const par = body.par === null || body.par === "" ? null : Number(body.par);
    if (par !== null && !(Number.isFinite(par) && par > 0)) return error("bad-par", 400);
    fields.par = par;
  }
  if (body.category !== undefined || body.phrase !== undefined || body.anchors !== undefined) {
    const current = await env.DB.prepare("SELECT category, phrase, anchors FROM puzzles WHERE id=?1").bind(id).first();
    if (!current) return error("not-found", 404);
    const { category = current.category, phrase = current.phrase } = body;
    // Omission retains the editor's choices. Only an explicit [] requests new suggestions.
    let anchors = body.anchors;
    if (anchors === undefined) anchors = JSON.parse(current.anchors);
    else if (Array.isArray(anchors) && !anchors.length) anchors = suggestAnchors(String(phrase || ""));
    const v = validateSubmission({ category, phrase, anchors });
    if (v.error) return error(v.error, 400, { detail: v.detail });
    Object.assign(fields, v.normalized);
  }

  const changed = await d1Puzzles(env.DB).update(id, fields);
  return changed ? json({ id, ...fields }) : error("not-found", 404);
};
