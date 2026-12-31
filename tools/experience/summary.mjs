export const layers = ['template','layout','composite','primitive','token'];

// Denominators are retained. A missing observation never contributes a zero.
export function summarize({domains,definitions,sheets}) {
  const byLayer = () => Object.fromEntries(layers.map(key=>[key,{
    used:0, reused:0, calls:0, canonical:0, covered:0,
  }]));
  const totals = byLayer(), consumers = new Map(), byDomain = {};
  for (const {slug,pages} of domains) {
    if (Object.hasOwn(byDomain,slug)) throw Error('Duplicate consumer');
    const stats = byDomain[slug] = {layers:byLayer(),rendered:0,attempts:pages.length,unresolved:0};
    for (const page of pages) {
      if (!page.calls) continue;
      stats.rendered++;
      const sheet = sheets[page.sheet];
      stats.unresolved += sheet?.unresolved ?? 0;
      const covered = new Set();
      for (const [id,count] of Object.entries({...page.calls,...sheet?.counts})) {
        const layer = id.split(':')[0];
        const usage = consumers.get(id) ?? new Set();
        usage.add(slug);
        consumers.set(id,usage);
        for (const target of [totals,stats.layers]) {
          target[layer].calls += count;
          if (definitions[id].owner==='BaseNative') target[layer].canonical += count;
          if (!covered.has(layer)) target[layer].covered++;
        }
        covered.add(layer);
      }
    }
  }
  for (const id of Object.keys(definitions)) {
    const layer = id.split(':')[0], sites = consumers.get(id);
    const all = totals[layer];
    all.unobserved ??= 0;
    if (!sites) { all.unobserved++; continue; }
    for (const stat of [all,...[...sites].map(slug=>byDomain[slug].layers[layer])]) {
      stat.used++;
      if (sites.size>=2) stat.reused++;
    }
  }
  const known = Object.values(byDomain).filter(s=>s.layers.layout.used);
  const layoutSum = known.reduce((n,s)=>n+s.layers.layout.used,0);
  return {totals,byDomain,layoutSum,known:known.length,average:known.length?layoutSum/known.length:null};
}
