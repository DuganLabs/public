import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderSitePage } from '../src/builder.js';
import { validPortfolio, portfolioGrid, showcaseArt } from '../src/showcase.js';

const demo = JSON.parse(readFileSync(new URL('../../../services/tenant-site/tenants/duganlabs/portfolio-showcase.json', import.meta.url)));
const manifest = {
  schemaVersion: 1, siteId: 'duganlabs', siteName: 'DuganLabs',
  brand: { mark: 'duganlabs', primary: '#3730a3', description: 'Independent studio and portfolio of software projects.' },
  pages: [{path:'/',template:'LandingPage',meta:{title:'DuganLabs'},sections:[
    {id:'hero',type:'hero',props:{headline:'Building tools for real problems',
      subheadline:'An independent studio exploring better software, everyday independence and stronger communities.',
      primaryCta:{label:'Join the waitlist',href:'#lead'}}},
    {id:'signup',type:'lead-capture-form',props:{mode:'email-signup',heading:'Get launch updates',submitLabel:'Join waitlist'}},
  ]}],
};
const allowlist = Object.fromEntries(demo.portfolio.groups.flatMap(g => g.items.map(i => [i.mark, i.publicOrigin])));
const hooks = {pageAppearance:true,publicGlass:true,showcase:demo,portfolioAllowedOrigins:allowlist};

test('reusable opt-in portfolio shows studio art and eleven explicitly approved public identities; ordinary rendering is unchanged',()=>{
  const plain = renderSitePage(manifest,'/',{pageAppearance:true,publicGlass:true});
  assert.doesNotMatch(plain.html,/data-bn="portfolio(?:-art)?"/);
  assert.ok(validPortfolio(demo.portfolio, allowlist));
  const {html,css} = renderSitePage(manifest,'/',hooks);
  const section=html.match(/<section id="portfolio"[\s\S]*?<\/section>/)[0];
  assert.match(html,/data-bn="portfolio-art"/);
  assert.equal((section.match(/data-bn="portfolio-illustration"/g)||[]).length,11);
  assert.equal((section.match(/class="identity-illustration"/g)||[]).length,11);
  assert.equal((section.match(/aria-hidden="true"/g)||[]).length,33);
  assert.match(section, /href="https:\/\/duganlabs\.com\/"/);
  assert.doesNotMatch(renderSitePage(manifest,'/',{pageAppearance:true,publicGlass:true,showcase:demo}).html,/<section id="portfolio"/);
  assert.match(html,/aria-hidden="true" focusable="false"/);
  assert.match(html,/Coming soon/);
  assert.equal((html.match(/<form id="lead"/g)||[]).length,1);
  assert.deepEqual([...section.matchAll(/<a href="([^"]+)"/g)].map(x=>x[1]),demo.portfolio.groups.flatMap(g=>g.items.map(i=>i.publicOrigin)));
  assert.doesNotMatch(section,/private\.|admin\.|app\.|\bhref="\/|<form\b|<script\b|\bstyle=/);
  assert.ok(css.includes('[data-bn="portfolio-grid"]'));
});
test('unknown identities, private or arbitrary origins, duplicate marks and malformed collections fail closed',()=>{
  for(const bad of ['https://private.greenput.com/','https://app.greenput.com/','https://evil.example/','https://basenative.com/anything']) {
    const invalid=structuredClone(demo.portfolio);
    invalid.groups[0].items[0].publicOrigin=bad;
    assert.equal(validPortfolio(invalid, allowlist),false);
    assert.equal(portfolioGrid(invalid, allowlist),'');
  }
  for(const mark of ['__proto__','constructor','not-registered']) {
    const invalid=structuredClone(demo.portfolio);
    invalid.groups[0].items[0].mark=mark;
    assert.equal(validPortfolio(invalid),false);
    assert.equal(showcaseArt(mark,mark),'');
  }
  const duplicate=structuredClone(demo.portfolio);
  duplicate.groups[0].items.push(duplicate.groups[0].items[0]);
  assert.equal(validPortfolio(duplicate, allowlist),false);
  assert.equal(validPortfolio({groups:[{}]}, allowlist),false);
  assert.equal(showcaseArt('duganlabs','greenput'),'');
});

test('trusted per-identity origin mapping supports a reviewed non-.com domain and rejects untrusted or private host variants',()=> {
  const changed=structuredClone(demo.portfolio);
  changed.groups[0].items[0].publicOrigin='https://example.org/';
  assert.equal(validPortfolio(changed,allowlist),false);
  assert.equal(validPortfolio(changed,{...allowlist,duganlabs:'https://example.org/'}),true);
  for(const url of ['http://example.org/','https://private.example.org/','https://app.example.org/','https://localhost/','https://127.0.0.1/','https://u:p@example.org/','https://example.org/?q=1']) {
    changed.groups[0].items[0].publicOrigin=url;
    assert.equal(validPortfolio(changed,{...allowlist,duganlabs:url}),false,url);
  }
});

test('owner-authored text is escaped; all decorative arrows use shared SVG symbols',()=> {
  const edited=structuredClone(demo.portfolio);
  edited.groups[0].items[0].name='<script>alert(1)</script>';
  edited.groups[0].items[0].description='A & B <strong>hello</strong>';
  const output=String(portfolioGrid(edited,allowlist));
  assert.match(output,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(output,/A &amp; B &lt;strong&gt;hello&lt;\/strong&gt;/);
  assert.doesNotMatch(output,/<script>|<strong>hello<\/strong>/);
  assert.equal((output.match(/<use href="#bn-icon-arrow"/g)||[]).length,11);
});
