import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { uploadMarketingAssets } from '../marketing-assets.mjs';

const account = '1'.repeat(32);
const token = 'fixture-account-token';
const api = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers';
const sessionUrl = api + '/scripts/greenput-marketing/assets-upload-session';
const fixtureJwt = claims => 'fixture.'
  + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixtureSignature';
const upload = fixtureJwt({ key: 'fixture-upload' });
const completion = fixtureJwt({ key: 'fixture-completion' });
const sum = input => createHash('sha256').update(input).digest('hex');
const asset = (path, body) => {
  const bytes = Buffer.from(body);
  return { path, bytes, sha256: sum(bytes) };
};
const id = ({ bytes, path }) => sum(bytes.toString('base64') + path.split('.').at(-1)).slice(0, 32);
const ok = (result, status = 200) => Response.json({ success: true, result, errors: status === 200 ? null : [] }, { status });
const sheet = asset('/css/example.css', 'main { color: black; }');
const font = asset('/fonts/Example.ttf', 'synthetic font bytes');
const screenshot = asset('/screens/example.webp', 'synthetic image bytes');

test('registers all paths, uploads only exact requested buckets, and returns the final token', async () => {
  const duplicate = { ...screenshot, path: '/screens/alias.webp' };
  const mutableSheet = { ...sheet, bytes: Buffer.from(sheet.bytes) };
  const files = [mutableSheet, font, screenshot, duplicate];
  let calls = 0;
  const result = await uploadMarketingAssets(files, { account, token, fetcher: async (url, request) => {
    assert.equal(request.method, 'POST');
    assert.equal(request.redirect, 'error');
    assert.equal(request.credentials, 'omit');
    if (calls++ === 0) {
      assert.equal(url, sessionUrl);
      assert.equal(request.headers.Authorization, 'Bearer ' + token);
      assert.equal(request.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(request.body).manifest, Object.fromEntries(files.map(file => [
        file.path, { hash: id(file), size: file.bytes.length },
      ])));
      // Mutation after verification must not change the bytes sent by the adapter.
      mutableSheet.bytes.fill(0);
      return ok({ jwt: upload, buckets: [[id(font), id(screenshot)], [id(sheet)]] });
    }
    assert.equal(url, api + '/assets/upload?base64=true');
    assert.equal(request.headers.Authorization, 'Bearer ' + upload);
    assert.equal(request.headers['Content-Type'], undefined);
    const expected = calls === 2 ? [[font, 'font/ttf'], [screenshot, 'image/webp']]
      : [[sheet, 'text/css; charset=utf-8']];
    assert.deepEqual([...request.body.keys()], expected.map(([file]) => id(file)));
    for (const [file, mime] of expected) {
      const part = request.body.get(id(file));
      assert.equal(part.name, id(file));
      assert.equal(part.type, mime);
      assert.equal(await part.text(), file.bytes.toString('base64'));
    }
    return calls === 2 ? ok({}, 202) : ok({ jwt: completion }, 201);
  } });
  assert.equal(calls, 3);
  assert.equal(result, completion);
});

test('uploads one raw asset per request when Wrangler’s session flag selects that mode', async () => {
  const single = fixtureJwt({ wrangler_single_asset_uploads: true });
  let calls = 0;
  const result = await uploadMarketingAssets([font, screenshot], { account, token, fetcher: async (url, request) => {
    if (calls++ === 0) return ok({ jwt: single, buckets: [[id(font), id(screenshot)]] });
    const expected = calls === 2 ? font : screenshot;
    assert.equal(url, api + '/assets/upload/' + id(expected));
    assert.equal(request.headers.Authorization, 'Bearer ' + single);
    assert.equal(request.headers['Content-Type'], calls === 2 ? 'font/ttf' : 'image/webp');
    assert.deepEqual(request.body, expected.bytes);
    return calls === 2 ? ok({}, 202) : ok({ jwt: completion }, 201);
  } });
  assert.equal(calls, 3);
  assert.equal(result, completion);
});

test('accepts the session completion token with no asset uploads required', async () => {
  let calls = 0;
  assert.equal(await uploadMarketingAssets([sheet], { account, token, fetcher: async (url) => {
    calls++;
    assert.equal(url, sessionUrl);
    return ok({ jwt: completion, buckets: [] });
  } }), completion);
  assert.equal(calls, 1);
});

test('rejects invalid paths, digests, duplicate entries and credentials before the request', async () => {
  const fetcher = () => assert.fail('unexpected request');
  for (const files of [[], [sheet, sheet], [{ ...sheet, path: '/css/../private.txt' }],
    [{ ...sheet, path: '/fonts/example.css' }], [{ ...sheet, sha256: 'b'.repeat(64) }]]) {
    await assert.rejects(uploadMarketingAssets(files, { account, token, fetcher }), /Marketing asset|Invalid marketing/);
  }
  await assert.rejects(uploadMarketingAssets([sheet], { account: '..', token, fetcher }), /Invalid marketing/);
  await assert.rejects(uploadMarketingAssets([sheet], { account, token: 'fixture\r\nextra', fetcher }), /Invalid marketing/);
});

test('validates every requested hash before uploading, and rejects malformed completion', async () => {
  for (const buckets of [[[id(sheet)], ['b'.repeat(32)]], [[id(sheet)], [id(sheet)]], [[]]]) {
    let calls = 0;
    await assert.rejects(uploadMarketingAssets([sheet], { account, token, fetcher: async () => {
      calls++;
      return ok({ jwt: upload, buckets });
    } }), /unexpected asset|Invalid marketing asset upload bucket/);
    assert.equal(calls, 1);
  }
  for (const outcome of [ok({}, 201), ok({ jwt: completion }, 202), Response.redirect('https://example.com', 302)]) {
    let calls = 0;
    await assert.rejects(uploadMarketingAssets([sheet], { account, token, fetcher: async () => {
      if (calls++ === 0) return ok({ jwt: upload, buckets: [[id(sheet)]] });
      return outcome;
    } }), /valid token|Unexpected marketing asset bucket status|bucket request failed/);
    assert.equal(calls, 2);
  }
});

test('redacts transport and provider failures and never retries a bucket', async () => {
  for (const fail of [
    () => { throw Error('provider accidentally included ' + upload); },
    () => Response.json({ success: false, errors: [{ message: upload }] }, { status: 429 }),
    () => ok({ jwt: completion }, 202),
  ]) {
    let calls = 0;
    await assert.rejects(uploadMarketingAssets([sheet, font], { account, token, fetcher: async () => {
      if (calls++ === 0) return ok({ jwt: upload, buckets: [[id(sheet)], [id(font)]] });
      return fail();
    } }), { message: /^(Marketing asset bucket request failed|Marketing asset session returned an early completion token)$/ });
    assert.equal(calls, 2);
  }
});
