import { validateSiteDocument } from "@duganlabs/basenative";
import { randomBytes } from "node:crypto";
import { passkeySubject } from "@duganlabs/basenative/auth/webauthn";
import { provisionReviewedSite } from "../src/workspace-sites.js";

export async function addSite(x, slug, domain, purpose) {
  const fields = {
    slug,
    domain,
    purpose,
    name: slug,
    primary: "#27644d",
    headline: "Opening soon",
    summary: "Our new site will open soon. Join the updates list.",
  };
  const submit = async (path, body, status = 200) => {
    const response = await x.call("/api/sites/" + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    expect(response.status, JSON.stringify(result.error)).toBe(status);
    return result.data;
  };
  const receipt =
    process.env.EDITOR_BROWSER === "1"
      ? await (
          await import("./_site-editor-browser.mjs")
        ).submitProposal(x, fields)
      : await submit("prepare", fields);
  await submit("prepare", fields, 409);
  expect(
    (await submit("prepare", { action: "pending" })).pending.some(
      (p) => p.siteId === slug,
    ),
  ).toBe(true);
  const read = (path = "/", options) =>
    x.run("https://" + domain + path, options);
  expect((await read()).status).toBe(404);
  const now = Date.now(),
    tenantId = x.catalog.db
      .prepare("SELECT max(id)+1 AS next FROM tenants")
      .get().next;
  const credential = randomBytes(32).toString("base64url");
  const subject = await passkeySubject(
    "https://private." + domain,
    domain,
    credential,
  );
  const review = {
    tenantId,
    siteId: slug,
    apex: domain,
    subject,
    workspace: "portfolio",
    revision: 1,
    manifestDigest: receipt.digest,
    reviewedAt: now - 1000,
    expiresAt: now + 3600000,
    editor: true,
    release: true,
    blog: true,
    intake: true,
    purpose,
    ownership: true,
    dns: true,
    tls: true,
    routing: true,
    consent: true,
    receipt: "isolated-" + slug,
  };
  await expect(
    provisionReviewedSite(x.catalog.DB, { ...review, ownership: false }),
  ).rejects.toThrow();
  await provisionReviewedSite(x.catalog.DB, review);
  expect((await read()).status).toBe(404);
  const command = (body, status) => submit(slug + "/editor", body, status);
  await command({ action: "read" }, 404);
  x.catalog.db
    .prepare(
      "INSERT INTO owner_passkeys(credential_id,email,public_key_spki,rp_id) VALUES(?,?,?,?)",
    )
    .run(credential, "owner@example.com", "synthetic", domain);
  x.account.db
    .prepare(
      `INSERT INTO site_management_grants(id,workspace_id,user_id,tenant_id,site_id,apex_host,owner_subject,reviewed_at,expires_at)
    VALUES(?,'portfolio','subject',?,?,?,?,?,?)`,
    )
    .run(slug, tenantId, slug, domain, subject, now - 1000, now + 3600000);
  const state = () => command({ action: "read" });
  let current = await state();
  const act = async (action, fields = {}, status = 200) => {
    const data = await command(
      { generation: current.generation, confirm: domain, action, ...fields },
      status,
    );
    if (data?.generation != null) current = data;
    return data;
  };
  const change = async (visibility) =>
    act("visibility", { visibility, version: current.published });
  const publish = async () => {
    const version = current.draft;
    await act("publish", { version }, 409);
    await act("approve", { version });
    await act("publish", { version });
    return version;
  };
  return {
    act,
    command,
    state,
    read,
    change,
    publish,
    domain,
    slug,
    refresh: async () => {
      current = await state();
    },
  };
}

export async function siteJourney(x) {
  // Standard onboarding trial, no payment method, subscription, or billing setup.
  x.account.db.exec(
    "UPDATE workspaces SET billing_status='trialing',trial_ends_at=datetime('now','+1 day') WHERE id='portfolio'",
  );
  const a = await addSite(x, "ember-wire", "ember-wire.test", "booking");
  const b = await addSite(x, "fern-journal", "fern-journal.org", "intake");
  const saved = await b.state();
  x.account.db.exec(`
    INSERT INTO workspaces(id,name,slug,billing_status) VALUES('other','Other','other','active');
    INSERT INTO users(id,workspace_id,email,first_name,last_name,role,password_hash,email_verified_at)
      VALUES('other-owner','other','other@example.org','Test','Owner','owner','',datetime('now'));
  `);
  const now = Date.now();
  await x.app.SESSIONS.put(
    "session:other",
    JSON.stringify({
      id: "other-owner",
      workspaceId: "other",
      role: "owner",
      email: "other@example.org",
      firstName: "Test",
      lastName: "Owner",
      createdAt: now,
      expiresAt: now + 3600000,
    }),
  );
  const headers = {
    cookie: "gp_session=other",
    "content-type": "application/json",
  };
  const unrelated = await x.call("/api/sites/ember-wire/editor", {
    method: "POST",
    headers,
    body: JSON.stringify({
      action: "visibility",
      visibility: "public",
      generation: 0,
      confirm: a.domain,
    }),
  });
  expect(unrelated.status).toBe(404);
  expect(await unrelated.text()).not.toContain(a.domain);
  expect(
    (await (await x.call("/api/sites/prepare", { headers })).json()).data
      .pending,
  ).toEqual([]);
  expect((await a.state()).visibility).toBe("private");
  const review = x.catalog.db
    .prepare("SELECT site_review FROM tenants WHERE slug='ember-wire'")
    .get().site_review;
  const replaceReview = x.catalog.db.prepare(
    "UPDATE tenants SET site_review=? WHERE slug='ember-wire'",
  );
  for (const change of [
    { workspace: "other" },
    { expiresAt: now - 1 },
    { reviewedAt: null },
    { ownership: false },
    { editor: false },
  ]) {
    replaceReview.run(JSON.stringify({ ...JSON.parse(review), ...change }));
    await a.command({ action: "read" }, 403);
  }
  replaceReview.run(review);
  expect((await x.list()).length).toBe(13);
  await a.change("coming-soon");
  await b.change("coming-soon");
  const signup = await (await b.read()).text();
  await (await import("./_minimal-signup.mjs")).minimalSignup(x, b);
  expect(signup).toContain("Opening soon");
  expect(signup).not.toMatch(/Book now|Schedule a visit|Billing/);
  await b.command(
    {
      action: "save",
      generation: saved.generation,
      headline: "stale",
      summary: "Stale",
    },
    409,
  );
  const doc = {
    schemaVersion: 1,
    template: "LandingPage",
    lang: "fr",
    title: "Atelier",
    description: "Bienvenue",
    sections: [
      {
        type: "hero",
        props: {
          headline: "Atelier électrique",
          subheadline: "Sur rendez-vous",
        },
      },
      {
        type: "lead-capture-form",
        props: { module: "intake", submitLabel: "Prévenez-moi" },
      },
    ],
  };
  expect(validateSiteDocument({ ...doc, locale: "fr" }).errors).toContain(
    "$.locale is unsupported",
  );
  const wrongSection = {
    type: "lead-capture-form",
    props: { module: "intake", ctaLabel: "bad" },
  };
  expect(
    validateSiteDocument({ ...doc, sections: [doc.sections[0], wrongSection] })
      .errors,
  ).toContain("$.sections[1].props.ctaLabel is unsupported");
  for (const invalid of [
    { ...doc, locale: "fr" },
    {
      ...doc,
      sections: [
        doc.sections[0],
        {
          type: "lead-capture-form",
          props: { module: "intake", ctaLabel: "bad" },
        },
      ],
    },
    {
      ...doc,
      sections: [
        doc.sections[0],
        {
          type: "lead-capture-form",
          props: { module: "foreign", submitLabel: "bad" },
        },
      ],
    },
  ])
    await a.act("import", { document: invalid }, 422);
  if (process.env.EDITOR_BROWSER === "1") {
    await (
      await import("./_site-editor-browser.mjs")
    ).importDocument(x, a, doc);
    await a.refresh();
  } else await a.act("import", { document: doc });
  const page = await a.act("page", {
    slug: "work",
    title: "Our work",
    summary: "Residential work",
  });
  const preview = await a.act("preview", { path: "/", version: page.draft });
  expect(preview.html).toContain('lang="fr"');
  expect(preview.html).toContain("Prévenez-moi");
  expect(preview.html).not.toContain("<form ");
  expect((await a.read("/pages/work")).status).toBe(404);
  const original = await a.publish();
  expect(await (await a.read()).text()).not.toContain("Atelier électrique");
  await a.change("public");
  await (await import("./_trade-qualification.mjs")).tradeQualification(x, a);
  const live = await (await a.read()).text();
  expect(live).toContain('lang="fr"');
  expect(live).toContain("Prévenez-moi");
  expect(await (await a.read("/pages/work")).text()).toContain(
    "Residential work",
  );
  await a.act("page", {
    slug: "work",
    editing: "work",
    title: "Our work",
    summary: "Updated work",
  });
  await a.act("post", {
    slug: "launch",
    title: "First post",
    summary: "News",
    body: "We are open.",
  });
  expect((await a.read("/blog/launch")).status).toBe(404);
  expect(await (await a.read("/pages/work")).text()).not.toContain(
    "Updated work",
  );
  await a.publish();
  expect(await (await a.read("/blog/launch")).text()).toContain("We are open.");
  expect(await (await a.read("/pages/work")).text()).toContain("Updated work");
  const restored = await a.act("rollback", { version: original });
  expect(restored.draft).toBe(original);
  expect(restored.receipts[0]).toMatchObject({
    review: "isolated-ember-wire",
    marketing: original,
    generation: restored.generation,
    visibility: "public",
  });
  expect(
    restored.receipts.every(
      (receipt) => receipt.review === "isolated-ember-wire",
    ),
  ).toBe(true);
  expect(restored.pages.some((p) => p.path === "/blog/launch")).toBe(false);
  expect((await a.read("/blog/launch")).status).toBe(404);
  await a.change("private");
  if (process.env.EDITOR_BROWSER === "1")
    await (await import("./_site-editor-browser.mjs")).checkSiteEditor(x, a);
  for (const path of ["/", "/pages/work", "/blog/launch", "/api/lead"])
    expect((await a.read(path)).status).toBe(404);
  const other = await (await b.read()).text();
  expect(other).toContain("Opening soon");
  expect(other).not.toContain("Atelier");
  await b.act("save", { headline: "Journal", summary: "Weekly stories" });
  const first = await b.publish();
  await b.act("save", { headline: "Second issue", summary: "More stories" });
  await b.publish();
  await b.act("rollback", { version: first });
  expect((await b.state()).visibility).toBe("coming-soon");
  expect((await a.state()).visibility).toBe("private");
  x.account.db.exec(
    "UPDATE site_management_grants SET revoked_at=reviewed_at+1 WHERE site_id='ember-wire'",
  );
  await a.command({ action: "read" }, 404);
  expect((await b.state()).published).toBe(first);
}
