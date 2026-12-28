import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { checkDocument, checkJourneys, checkProductJourney, checkProductReceipt, checkTaskTree } from './_journeys.mjs';
import { digest, layouts } from './_portfolio-evidence.mjs';
import { verifySelectedJourneys } from './verify-journeys.mjs';

test('a local checkpoint requires the actual Worker document, status and policy in the browser', () => {
  const html = digest('synthetic example');
  const document = { status: 201, csp: "default-src 'self'; script-src 'none'", html };
  checkDocument(document, { ...document });
  assert.throws(() => checkDocument(undefined, document), /missing/);
  assert.throws(() => checkDocument({ ...document, csp: null }, { ...document, csp: null }), /CSP/);
  assert.throws(() => checkDocument(document, { ...document, csp: "default-src 'self'" }), /CSP/);
  assert.throws(() => checkDocument(document, { ...document, status: 200 }), /status/);
  assert.throws(() => checkDocument(document, { ...document, html: digest('stand-in') }), /document/);
});

test('product tasks require every tenant in both themes with distinct captures of the selected build', () => {
  const tenants = loadAllDomainConfigs();
  const sha = digest('first');
  const images = new Map();
  const rows = tenants.flatMap(({ slug }) => layouts.map(({ width, colorScheme }) => {
    const path = slug + '/' + width + '-' + colorScheme + '.png';
    const bytes = Buffer.concat([Buffer.alloc(24), Buffer.from(path)]);
    Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes);
    bytes.writeUInt32BE(width, 16);
    images.set(path, bytes);
    const focused = Buffer.concat([bytes, Buffer.from('focus')]);
    images.set(path.replace('.png', '-focus.png'), focused);
    return { slug, width, colorScheme, workerSha256: sha, screenshot: digest(bytes),
      keyboard: { controls: 3, tabs: 2, focus: digest(focused) } };
  }));
  const verify = (entries, read = key => images.get(key)) => checkJourneys(entries, tenants, sha, read);
  assert.equal(verify(rows), 66);
  const game = rows.filter(row => row.slug === 't4bs');
  assert.equal(checkProductJourney(game, 't4bs', sha, key => images.get(key)), 6);
  assert.throws(() => verify(game), /incomplete/);
  const selected = { sha256: sha, uncompressedBytes: 123 };
  const receipt = { status:'passed', scope:'single-product-offline', slug:'t4bs', ...selected, rows:game, total:6 };
  assert.deepEqual(checkProductReceipt(receipt, selected, 't4bs', key => images.get(key)), game);
  assert.throws(() => checkProductReceipt({ ...receipt, status:'incomplete' }, selected, 't4bs', key => images.get(key)), /incomplete/);
  assert.throws(() => checkProductReceipt(receipt, { ...selected, sha256:digest('second') }, 't4bs', key => images.get(key)), /digest mismatch/);
  assert.throws(() => checkProductReceipt(receipt, { ...selected, uncompressedBytes:124 }, 't4bs', key => images.get(key)), /byte count mismatch/);
  assert.throws(() => checkProductReceipt(receipt, selected, 'theduganhouse', key => images.get(key)), /wrong product/);
  assert.throws(() => checkProductReceipt({ ...receipt, rows:game.slice(1) }, selected, 't4bs', key => images.get(key)), /incomplete/);
  const [first, ...rest] = rows;
  assert.throws(() => verify([...rest, { ...first, keyboard: undefined }]), /keyboard/);
  for (const bad of [{ tabs: 0 }, { tabs: 25 }, { controls: 0 }]) {
    assert.throws(() => verify([...rest, { ...first, keyboard: { ...first.keyboard, ...bad } }]), /keyboard/);
  }
  assert.throws(() => verify(rows, key => key.endsWith('-focus.png') ? Buffer.from('changed') : images.get(key)),
    /focus screenshot changed/);
  assert.throws(() => verify(rest), /incomplete/);
  assert.throws(() => verify([...rest, rest[0]]), /duplicate/);
  assert.throws(() => verify([...rest, { ...first, workerSha256: digest('second') }]), /Worker mismatch/);
  assert.throws(() => verify([...rest, { ...first, screenshot: rest[0].screenshot }]), /repeated/);
  assert.throws(() => verify(rows, () => Buffer.from('changed')), /screenshot changed/);
  assert.throws(() => checkJourneys(rows, tenants.slice(1), sha, () => {}), /tenant inventory/);
});

test('only the focused task in a named, navigable accessibility tree counts', () => {
  const node = (role, name, props = {}) => ({
    role: { value: role }, name: { value: name },
    properties: Object.entries(props).map(([key, value]) => ({ name: key, value: { value } })),
  });
  const main = node('main', '');
  const title = node('heading', 'Directory', { level: 1 });
  const result = node('link', 'Avenue Cycles', { focused: true });
  const check = (...nodes) => checkTaskTree('visitnorthwood', nodes);
  assert.equal(check(main, title, result, node('searchbox', 'Find a business')), 2);
  assert.throws(() => check({ ...main, ignored: true }, title, result), /landmark/);
  assert.throws(() => check(main, title, title, result), /heading/);
  assert.throws(() => check(main, title, result, node('button', ' ')), /unnamed/);
  assert.throws(() => check(main, title, result, result), /ambiguous/);
  assert.throws(() => check(main, title, node('link', 'Avenue Cycles'),
    node('link', 'Elsewhere', { focused: true })), /unfocused/);
});


test('full product runner rejects changed selected entry and incomplete product receipts',()=>{
  const artifact={sha256:digest('selected Worker'),uncompressedBytes:123};
  const total={...artifact,total:66,screenshots:132};
  const calls=[];
  const options={readFingerprint:()=>artifact,run:(slug,sha)=>{calls.push(slug);assert.equal(sha,artifact.sha256);},verify:input=>{assert.deepEqual(input,artifact);return total;},expected:artifact.sha256};
  assert.deepEqual(verifySelectedJourneys(options),total);
  assert.deepEqual(calls.sort(),loadAllDomainConfigs().map(x=>x.slug).sort());
  assert.throws(()=>verifySelectedJourneys({...options,expected:digest('wrong')}),/Unexpected selected/);
  let changed=false;
  assert.throws(()=>verifySelectedJourneys({...options,readFingerprint:()=>changed?{...artifact,sha256:digest('changed')}:artifact,run:()=>{changed=true;}}),/changed after/);
  assert.throws(()=>verifySelectedJourneys({...options,verify:()=>({...total,total:60})}),/Incomplete or mismatched/);
  assert.throws(()=>verifySelectedJourneys({...options,verify:()=>{throw Error('missing product receipt');}}),/missing product receipt/);
});
