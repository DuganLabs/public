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
const hooks = {pageAppearance:true,publicGlass:true,showcase:demo};

test('reusable opt-in portfolio shows studio art and ten explicitly public sibling links; ordinary rendering is unchanged',()=>{
  const plain = renderSitePage(manifest,'/',{pageAppearance:true,publicGlass:true});
  assert.doesNotMatch(plain.html,/data-bn="portfolio(?:-art)?"/);
  assert.ok(validPortfolio(demo.portfolio));
  const {html,css} = renderSitePage(manifest,'/',hooks);
  const section=html.match(/<section id="portfolio"[\s\S]*?<\/section>/)[0];
  assert.match(html,/data-bn="portfolio-art"/);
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
    assert.equal(validPortfolio(invalid),false);
    assert.equal(portfolioGrid(invalid),'');
  }
  for(const mark of ['__proto__','constructor','not-registered']) {
    const invalid=structuredClone(demo.portfolio);
    invalid.groups[0].items[0].mark=mark;
    assert.equal(validPortfolio(invalid),false);
    assert.equal(showcaseArt(mark,mark),'');
  }
  const duplicate=structuredClone(demo.portfolio);
  duplicate.groups[0].items.push(duplicate.groups[0].items[0]);
  assert.equal(validPortfolio(duplicate),false);
  assert.equal(validPortfolio({groups:[{}]}),false);
  assert.equal(showcaseArt('duganlabs','greenput'),'');
});
