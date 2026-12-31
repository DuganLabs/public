import { renderSitePage, siteDocumentSchema } from "@duganlabs/basenative";
import { prepareTenantDraft } from "@duganlabs/greenput/factory-provision";
import {
  tenantPublisher,
  PublicationError,
  informationPage,
  isBlogPost,
} from "@duganlabs/greenput/publishing";
import { passkeySubject } from "@duganlabs/basenative/auth/webauthn";
import { publicationTarget } from "./publication-access.js";

const reply = (data, status = 200) =>
  Response.json(
    status === 200 ? { data } : { error: { code: "SITE", message: data } },
    { status, headers: { "cache-control": "private, no-store" } },
  );
const digest = async (text) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

async function prepare(db, workspace, fields) {
  const { purpose, ...values } = fields;
  if (!["marketing", "blog", "intake", "booking", "private"].includes(purpose))
    return reply("Choose a site purpose.", 422);
  const { tenant, manifest } = prepareTenantDraft(values, {
    profile:
      purpose === "blog"
        ? "editorial"
        : purpose === "booking"
          ? "commercial"
          : "basic",
  });
  const { siteId, domain } = tenant;
  const serialized = JSON.stringify(manifest);
  const result = await db
    .prepare(
      `INSERT INTO tenant_site_preparations
    (slug,revision,domain,manifest_json,created_by,created_at,site_purpose)
    SELECT ?,1,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM tenants WHERE slug=? OR domain=?)
    AND NOT EXISTS(SELECT 1 FROM tenant_site_preparations WHERE slug=? OR domain=?)
    AND NOT EXISTS(SELECT 1 FROM tenant_hostnames WHERE hostname IN (?,?,?,?))`,
    )
    .bind(
      siteId,
      domain,
      serialized,
      workspace,
      Date.now(),
      purpose,
      siteId,
      domain,
      siteId,
      domain,
      domain,
      "www." + domain,
      "private." + domain,
      siteId + ".greenput.com",
    )
    .run();
  if (!result.meta.changes)
    return reply("Choose another site key and domain.", 409);
  return reply({
    siteId,
    domain,
    revision: 1,
    purpose,
    digest: await digest(serialized),
  });
}

// Only the separately reviewed provisioning operation supplies a tenant and
// verified hosts. There is no browser action to issue or edit this receipt.
export async function provisionReviewedSite(db, review) {
  const { tenantId, siteId, apex, workspace, revision, manifestDigest } =
    review;
  if (
    !ready(review) ||
    !Number.isSafeInteger(tenantId) ||
    tenantId < 1 ||
    !workspace
  )
    throw new Error("Missing review");
  const row = await db
    .prepare(
      `SELECT manifest_json,site_purpose FROM tenant_site_preparations p
    WHERE slug=? AND domain=? AND revision=? AND created_by=? AND site_purpose IS NOT NULL
    AND revision=(SELECT MAX(revision) FROM tenant_site_preparations WHERE slug=p.slug)`,
    )
    .bind(siteId, apex, revision, workspace)
    .first();
  if (
    !row ||
    (await digest(row.manifest_json)) !== manifestDigest ||
    review.purpose !== row.site_purpose
  )
    throw new Error("Preparation changed");
  const manifest = JSON.parse(row.manifest_json);
  if (manifest.siteId !== siteId) throw new Error("Wrong site");
  const hosts = [
    [apex, "public_apex"],
    ["private." + apex, "private_owner"],
  ];
  if (review.www === true) hosts.push(["www." + apex, "public_www"]);
  await db.batch([
    db
      .prepare(
        `INSERT INTO tenants(id,slug,name,domain,site_review,site_private,site_managed,signup_version)
      VALUES(?,?,?,?,?,1,1,1)`,
      )
      .bind(tenantId, siteId, manifest.siteName, apex, JSON.stringify(review)),
    db
      .prepare(
        `INSERT INTO tenant_site_configs(tenant_id,version,status,manifest_json,manifest_sha256,published_at)
      VALUES(?,1,'published',?,?,datetime('now'))`,
      )
      .bind(tenantId, row.manifest_json, manifestDigest),
    ...hosts.map(([host, role]) =>
      db
        .prepare(
          `INSERT INTO tenant_hostnames(hostname,tenant_id,role,ssl_status)
      VALUES(?,?,?,'active')`,
        )
        .bind(host, tenantId, role),
    ),
  ]);
}

function currentReview(r) {
  return (
    Number.isSafeInteger(r?.expiresAt) &&
    r.expiresAt > Date.now() &&
    Number.isSafeInteger(r.reviewedAt) &&
    r.reviewedAt > 0 &&
    r.reviewedAt <= Date.now() &&
    typeof r.receipt === "string" &&
    !!r.receipt.trim() &&
    r.receipt.length <= 160
  );
}

function ready(r) {
  return (
    r?.ownership === true &&
    r.dns === true &&
    r.tls === true &&
    r.routing === true &&
    r.consent === true &&
    currentReview(r)
  );
}

export async function workspaceSites(request, env, store, descriptor) {
  if (
    request.method !== "POST" ||
    !env.SITE_GRANTS ||
    env.ALLOW_PREVIEW_HOST === "true" ||
    !env.DB
  )
    return reply("Not connected.", 503);
  const { workspace, scope, fields } = await request.json();
  if (!workspace || typeof workspace !== "string" || !fields)
    return reply("Workspace required.", 403);
  const db = env.DB;
  try {
    if (!scope) {
      if (fields.action === "pending") {
        const { results } = await db
          .prepare(
            `SELECT slug AS siteId,domain,revision,site_purpose AS purpose
          FROM tenant_site_preparations p WHERE created_by=? AND site_purpose IS NOT NULL
          AND NOT EXISTS(SELECT 1 FROM tenants WHERE slug=p.slug) ORDER BY created_at DESC`,
          )
          .bind(workspace)
          .all();
        return reply({ pending: results });
      }
      return await prepare(db, workspace, fields);
    }
    const { tenantId, siteId, apex, subject } = scope;
    const origin = "https://private." + apex;
    const entry = await store.getActiveByHostname("private." + apex);
    const target = publicationTarget(entry);
    if (
      !target ||
      target.siteId !== siteId ||
      target.tenantId !== tenantId ||
      target.apexHost !== apex ||
      siteId === "theduganhouse"
    )
      return reply("Site unavailable.", 403);
    const { results: keys } = await db
      .prepare("SELECT credential_id FROM owner_passkeys WHERE rp_id=?")
      .bind(apex)
      .all();
    if (
      !(
        await Promise.all(
          keys.map((k) => passkeySubject(origin, apex, k.credential_id)),
        )
      ).includes(subject)
    )
      return reply("Domain key is no longer enrolled.", 403);
    const grant = { ...target, subject, origin, capability: "site:publish" };
    const response = await env.SITE_GRANTS.fetch(
      "https://grants.internal/check",
      {
        method: "POST",
        redirect: "error",
        body: JSON.stringify(grant),
      },
    );
    if (!response.ok) return reply("Site access changed.", 403);
    const confirmed = await response.json();
    if (
      confirmed.verified !== true ||
      !Number.isSafeInteger(confirmed.expiresAt) ||
      confirmed.expiresAt <= Date.now() ||
      Object.keys(grant).some((k) => confirmed[k] !== grant[k])
    )
      return reply("Site access changed.", 403);
    const row = await db
      .prepare(
        `SELECT site_review
      FROM tenants t WHERE id=? AND slug=? AND domain=? AND
      2=(SELECT count(*) FROM tenant_hostnames WHERE tenant_id=t.id AND role IN ('public_apex','private_owner'))
      AND 2=(SELECT count(*) FROM tenant_hostnames WHERE tenant_id=t.id AND ssl_status='active'
        AND ((role='public_apex' AND hostname=t.domain) OR (role='private_owner' AND hostname=?)))`,
      )
      .bind(tenantId, siteId, apex, target.ownerHost)
      .first();
    const review = JSON.parse(row?.site_review ?? "null");
    if (
      !review ||
      review.workspace !== workspace ||
      review.tenantId !== tenantId ||
      review.siteId !== siteId ||
      review.apex !== apex ||
      review.editor !== true ||
      review.subject !== subject ||
      !currentReview(review) ||
      review.ownership !== true
    )
      return reply("Workspace editing needs a current domain review.", 403);
    const launch =
      ready(review) &&
      review.release === true &&
      ["marketing", "blog", "booking", "intake"].includes(review.purpose);
    const authority = {
      owner: true,
      siteId,
      workspaceEditor: true,
      approvalRequired: true,
      launch,
      intake: review.intake === true,
      blog: review.blog === true,
      pause: false,
    };
    const publisher = tenantPublisher(db, { tenantId, siteId, authority });
    const { action } = fields;
    if (action === "schema") return reply(siteDocumentSchema);
    const state = await publisher.read();
    if (action !== "read" && fields.generation !== state.generation)
      return reply("Site changed. Refresh before continuing.", 409);
    const manifest = state.manifest;
    if (action === "preview") {
      if (!manifest || fields.version !== state.draft)
        return reply("Choose the current draft.", 409);
      const page = manifest.pages.find((p) => p.path === fields.path);
      if (!page) return reply("Unknown page.", 404);
      // Only a sandboxed document is returned. Disable all navigation, forms
      // and remote resources even when the owner inspects a real draft.
      const tenant = descriptor(manifest, entry, apex);
      const { html } = renderSitePage(
        manifest,
        page.path,
        tenant.signup.doubleOptIn?.enabled
          ? {
              signupConsentText: tenant.consentText.signup,
              privacyLinkPrefix: "See our ",
            }
          : {},
      );
      return reply({
        html: html
          .replace(
            "<head>",
            `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">`,
          )
          .replace(/<form /g, "<fieldset disabled ")
          .replaceAll("</form>", "</fieldset>")
          .replace(/ href="[^"]*"/g, ""),
      });
    }
    if (action !== "read") {
      if (
        ![
          "save",
          "brand",
          "page",
          "post",
          "import",
          "approve",
          "publish",
          "visibility",
          "rollback",
        ].includes(action)
      )
        return reply("Unsupported operation.", 400);
      if (
        ["publish", "rollback", "visibility", "approve"].includes(action) &&
        fields.confirm !== apex
      )
        return reply("Confirm the exact domain.", 409);
      if (
        ["approve", "publish", "visibility", "rollback"].includes(action) &&
        !launch
      )
        return reply("Release review required.", 403);
      await publisher.change(fields);
    }
    const current = action === "read" ? state : await publisher.read();
    const info = await db
      .prepare(
        "SELECT site_generation,site_private FROM tenants WHERE id=? AND slug=?",
      )
      .bind(tenantId, siteId)
      .first();
    if (info.site_generation !== current.generation)
      return reply("Refresh to review the current revision.", 409);
    const { history } = await publisher.history(current);
    const { results: receipts } = await db
      .prepare(
        `SELECT generation,review,draft,marketing,approved,visibility,recorded_at AS recordedAt
      FROM tenant_site_receipts WHERE tenant_id=? AND generation<=? ORDER BY generation DESC LIMIT 12`,
      )
      .bind(tenantId, current.generation)
      .all();
    const m = current.manifest;
    return reply({
      generation: current.generation,
      draft: current.draft,
      approved: current.approved,
      published: current.published,
      visibility: info.site_private
        ? "private"
        : current.comingSoon
          ? "coming-soon"
          : "public",
      headline: current.headline,
      summary: current.summary,
      name: m?.brand.displayName ?? m?.siteName,
      primary: m?.brand.primary,
      launch,
      blog: authority.blog,
      intake: authority.intake,
      history,
      receipts,
      review: {
        reference: review.receipt,
        reviewedAt: review.reviewedAt,
        dns: review.dns === true,
        tls: review.tls === true,
        routing: review.routing === true,
        consent: review.consent === true,
      },
      pages:
        m?.pages.map((p) => ({
          path: p.path,
          title: p.meta.title,
          info: informationPage(p),
          post: isBlogPost(p)
            ? {
                slug: p.path.slice(6),
                title: p.meta.title,
                summary: p.meta.description,
                body: p.sections[0].props.paragraphs.join("\n"),
              }
            : null,
          linked:
            m.header?.links?.some((link) => link.href === p.path) ?? false,
        })) ?? [],
    });
  } catch (err) {
    if (
      err instanceof PublicationError ||
      err.name === "TenantRequestError" ||
      err.constructor?.name === "TenantRequestError"
    )
      return reply(err.message, err.status ?? 422);
    return reply(
      "Site operation unavailable. Check the current revision and connection.",
      503,
    );
  }
}
