import fs from 'node:fs';

const key = (s) => {
  let t = String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  t = t.replace(/rsquooelig/g, 'oe').replace(/ccedila/g, 'c');
  return t.replace(/[^a-z0-9]/g, '');
};

const sitemapRes = await fetch('https://www.dofuspourlesnoobs.com/sitemap.xml');
if (!sitemapRes.ok) throw new Error(`sitemap HTTP ${sitemapRes.status}`);
const xml = await sitemapRes.text();
const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const byKey = new Map();
for (const url of locs) {
  const slug = url.split('/').pop().replace(/\.html?$/, '');
  const k = key(slug);
  if (k && !byKey.has(k)) byKey.set(k, url);
}

const dex = JSON.parse(fs.readFileSync('public/game-data/dofusdex.json', 'utf8'));
const names = new Set();
for (const d of dex.dofus) {
  for (const st of [...d.prerequisites, ...d.steps]) {
    for (const o of st.objectives || []) {
      if (o.type === 'quest' && o.name) names.add(o.name);
    }
    if (st.type === 'quest' && st.name) names.add(st.name);
  }
}
for (const f of fs.readdirSync('prisma/seed-data/dofus-quests').filter((f) => f.endsWith('-compiled.json'))) {
  const data = JSON.parse(fs.readFileSync('prisma/seed-data/dofus-quests/' + f, 'utf8'));
  for (const c of data.chains || []) for (const e of c.entries || []) if (e.name) names.add(e.name);
}

const out = {};
const missing = [];
for (const name of [...names].sort((a, b) => a.localeCompare(b, 'fr'))) {
  const url = byKey.get(key(name));
  if (url) out[name] = url;
  else missing.push(name);
}

// Les titres renvoyés par la recherche Weebly sont du texte brut : on normalise
// seulement les espaces (pas de décodage/retrait HTML, qui ouvrirait la porte à
// une double-interprétation d'entités).
const decode = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

async function searchNoobs(name) {
  const r = await fetch('https://www.dofuspourlesnoobs.com/apps/search?q=' + encodeURIComponent(name), {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SigilOS-link-resolver/1.0)' },
  });
  if (!r.ok) return null;
  const html = await r.text();
  const items = [...html.matchAll(/<li>\s*<a href="([^"]+)"[\s\S]*?<h3>([\s\S]*?)<\/h3>/g)];
  const wanted = key(name);
  for (const [, href, title] of items) {
    if (key(decode(title)) === wanted) {
      return new URL(href, 'https://www.dofuspourlesnoobs.com/').toString();
    }
  }
  return null;
}

let resolvedBySearch = 0;
const stillMissing = [];
const queue = [...missing];
const workers = Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const name = queue.shift();
    try {
      const url = await searchNoobs(name);
      if (url) {
        out[name] = url;
        resolvedBySearch++;
        console.log('+', name, '->', url);
      } else {
        stillMissing.push(name);
      }
    } catch {
      stillMissing.push(name);
    }
    await new Promise((r) => setTimeout(r, 80));
  }
});
await Promise.all(workers);

fs.writeFileSync('src/data/dofus-noobs-links.json', JSON.stringify(out, null, 2) + '\n');
console.log(`noobs links: ${Object.keys(out).length} / ${names.size} (sitemap ${Object.keys(out).length - resolvedBySearch}, recherche ${resolvedBySearch}, restants ${stillMissing.length})`);
console.log('restants:', stillMissing.slice(0, 30));
