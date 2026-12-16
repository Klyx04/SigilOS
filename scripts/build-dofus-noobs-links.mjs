import fs from 'node:fs';

/**
 * Génère `src/data/dofus-noobs-links.json` : table locale nom de quête → fiche
 * DofusPourLesNoobs, sans appel réseau à l'exécution côté application.
 *
 * Sources : sitemap Noobs (slugs parfois encodés en entités : `eacute`, `ccedil`…)
 * puis recherche du site pour les noms restants. Normalisation : accents, ligatures
 * œ/æ, élisions l'/d', pluriels simples, mots-outils pour le rapprochement tolérant.
 */

const STOP = new Set([
  'le', 'la', 'les', 'de', 'du', 'des', 'd', 'l', 'un', 'une', 'et', 'en', 'a',
  'au', 'aux', 'dans', 'pour', 'par', 'sur', 'avec', 'sans', 'ou',
]);

const stripBase = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\u0153/g, 'oe')
    .replace(/\u00e6/g, 'ae')
    .replace(/\b([ld])['\u2019]\s*/g, '$1');

const singular = (word) => (word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word);
const tokens = (value) =>
  stripBase(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(singular);
const key = (value) => tokens(value).join('');
const looseTokens = (value) => tokens(value).filter((word) => !STOP.has(word));
const looseKey = (value) => looseTokens(value).join('');

const decodeSlugEntities = (slug) =>
  slug
    .toLowerCase()
    .replace(/eacute/g, 'e').replace(/egrave/g, 'e').replace(/ecirc/g, 'e').replace(/euml/g, 'e')
    .replace(/agrave/g, 'a').replace(/acirc/g, 'a')
    .replace(/ccedil/g, 'c')
    .replace(/icirc/g, 'i').replace(/iuml/g, 'i')
    .replace(/ocirc/g, 'o').replace(/ouml/g, 'o')
    .replace(/ucirc/g, 'u').replace(/ugrave/g, 'u').replace(/uuml/g, 'u')
    .replace(/yuml/g, 'y')
    .replace(/rsquo|lsquo|rsquor/g, '')
    .replace(/oelig/g, 'oe').replace(/aelig/g, 'ae');

function safeDecodeUrl(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function fetchText(url, timeoutMs = 20000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SigilOS-link-resolver/1.0)' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return res.text();
}

const xml = await fetchText('https://www.dofuspourlesnoobs.com/sitemap.xml');
const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
if (locs.length === 0) throw new Error('sitemap Noobs vide');

const byKey = new Map();
const byLoose = new Map();
const looseEntries = [];
for (const url of locs) {
  const rawSlug = safeDecodeUrl(url.split('/').pop() ?? '').replace(/\.html?$/, '');
  const slug = decodeSlugEntities(rawSlug);
  const exact = key(slug);
  if (exact && !byKey.has(exact)) byKey.set(exact, url);
  const loose = looseKey(slug);
  if (loose && !byLoose.has(loose)) byLoose.set(loose, url);
  if (loose) looseEntries.push({ url, toks: new Set(looseTokens(slug)) });
}

const dex = JSON.parse(fs.readFileSync('public/game-data/dofusdex.json', 'utf8'));
const names = new Set();
for (const dofus of dex.dofus) {
  for (const step of [...dofus.prerequisites, ...dofus.steps]) {
    for (const objective of step.objectives || []) {
      if (objective.type === 'quest' && objective.name) names.add(objective.name);
    }
    if (step.type === 'quest' && step.name) names.add(step.name);
  }
}
for (const file of fs.readdirSync('prisma/seed-data/dofus-quests').filter((name) => name.endsWith('-compiled.json'))) {
  const data = JSON.parse(fs.readFileSync(`prisma/seed-data/dofus-quests/${file}`, 'utf8'));
  for (const chain of data.chains || []) {
    for (const entry of chain.entries || []) {
      if (entry.name) names.add(entry.name);
    }
  }
}

function resolveFromSitemap(name) {
  const exact = byKey.get(key(name));
  if (exact) return { url: exact, how: 'sitemap' };
  const loose = byLoose.get(looseKey(name));
  if (loose) return { url: loose, how: 'sitemap-loose' };
  const wanted = looseTokens(name);
  if (wanted.length === 0) return null;
  const candidates = looseEntries.filter((entry) => wanted.every((token) => entry.toks.has(token)));
  if (candidates.length === 1) return { url: candidates[0].url, how: 'sitemap-fuzzy' };
  return null;
}

const decodeText = (value) =>
  String(value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:[a-z]+|#\d+);/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

async function searchNoobs(name) {
  const html = await fetchText(
    'https://www.dofuspourlesnoobs.com/apps/search?q=' + encodeURIComponent(name)
  );
  const wanted = key(name);
  const wantedLoose = looseKey(name);
  for (const match of html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const href = match[1];
    if (!href.endsWith('.html')) continue;
    const title = decodeText(match[2]);
    if (!title) continue;
    if (key(title) === wanted || (wantedLoose && looseKey(title) === wantedLoose)) {
      return new URL(href, 'https://www.dofuspourlesnoobs.com/').toString();
    }
  }
  return null;
}

const out = {};
const missing = [];
const stats = { sitemap: 0, loose: 0, fuzzy: 0, search: 0 };
for (const name of [...names].sort((a, b) => a.localeCompare(b, 'fr'))) {
  const found = resolveFromSitemap(name);
  if (found) {
    out[name] = found.url;
    if (found.how === 'sitemap') stats.sitemap++;
    else if (found.how === 'sitemap-loose') stats.loose++;
    else stats.fuzzy++;
  } else {
    missing.push(name);
  }
}

const stillMissing = [];
const queue = [...missing];
let searchResolved = 0;
const workers = Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const name = queue.shift();
    try {
      const url = await searchNoobs(name);
      if (url) {
        out[name] = url;
        searchResolved++;
        console.log('+', name, '->', url);
      } else {
        stillMissing.push(name);
      }
    } catch {
      stillMissing.push(name);
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
});
await Promise.all(workers);
stats.search = searchResolved;

const sorted = Object.fromEntries(
  Object.keys(out)
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .map((name) => [name, out[name]])
);
fs.writeFileSync('src/data/dofus-noobs-links.json', JSON.stringify(sorted, null, 2) + '\n');
console.log(
  `noobs links: ${Object.keys(sorted).length} / ${names.size} ` +
    `(sitemap ${stats.sitemap}, loose ${stats.loose}, fuzzy ${stats.fuzzy}, recherche ${stats.search}, restants ${stillMissing.length})`
);
console.log('restants:', stillMissing.slice(0, 30));
