import fs from 'node:fs';

const key = (s) => {
  let t = String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  t = t.replace(/rsquooelig/g, 'oe').replace(/ccedila/g, 'c');
  return t.replace(/[^a-z0-9]/g, '');
};

const res = await fetch('https://www.dofuspourlesnoobs.com/sitemap.xml');
if (!res.ok) throw new Error(`sitemap HTTP ${res.status}`);
const xml = await res.text();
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
for (const name of [...names].sort((a, b) => a.localeCompare(b, 'fr'))) {
  const url = byKey.get(key(name));
  if (url) out[name] = url;
}
fs.writeFileSync('src/data/dofus-noobs-links.json', JSON.stringify(out, null, 2) + '\n');
console.log(`noobs links: ${Object.keys(out).length} / ${names.size} noms résolus`);
