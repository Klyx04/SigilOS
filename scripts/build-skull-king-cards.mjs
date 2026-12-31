#!/usr/bin/env node
/**
 * Génère les assets immersifs « Le Roi des Crânes — Skull King × SigilOS » :
 *   - 93 cartes × 3 tailles WebP (560×870, 420×653, 280×435)
 *   - dos de carte × 3 tailles
 *   - plateau de jeu desktop (1600×1000) et mobile (900×1200)
 *   - manifest.json (version, hash court, dimensions, poids, mapping)
 *
 * 100 % local et reproductible : Node ESM + Sharp (aucune dépendance nouvelle),
 * SVG peints originaux + emblèmes issus des assets Dofus déjà versionnés.
 * Aucune image générée par IA, aucun artwork Ankama nouveau, aucune police
 * externe (les chiffres sont des tracés vectoriels), aucun texte dans les images.
 * Aucun appel d'options de métadonnées : le WebP par défaut est propre (0 EXIF/XMP).
 *
 * Usage :
 *   node scripts/build-skull-king-cards.mjs                     # build complet déterministe
 *   node scripts/build-skull-king-cards.mjs --validate          # valide le mapping sans générer
 *   node scripts/build-skull-king-cards.mjs --only B07,P_ROSIE  # régénère uniquement les cartes ciblées
 *   node scripts/build-skull-king-cards.mjs --only family:Y --preview src/temp/planche.html
 *   node scripts/build-skull-king-cards.mjs --only variant:season7 --dry-run
 *   Sélecteurs --only : id, family:G, variant:season7, palette:emeraude (virgules ou répétés).
 *   Options : --preview <chemin> | --sheet <chemin> [--preview-size 280|560], --out <dossier>,
 *   --dry-run, --help.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP_FILE = path.join(ROOT, 'scripts/skull-king-art-map.json');
const DEFAULT_OUT_CARDS = path.join(ROOT, 'public/assets/games/skull-king/cards/v1');
const OUT_BOARD = path.join(ROOT, 'public/assets/games/skull-king/board');
let OUT_CARDS = DEFAULT_OUT_CARDS;

let MAP = null;

export const CARD_SIZES = [
  { key: '560', width: 560, height: 870, quality: 76, effort: 5 },
  { key: '420', width: 420, height: 653, quality: 68, effort: 5 },
  { key: '280', width: 280, height: 435, quality: 60, effort: 5 },
];
const BACK_SIZES = CARD_SIZES;
const INK = '#10130f';
const CREAM = '#fbf7e8';
const BONE = '#eceedf';
const GOLD = '#f2b83e';
const GOLD_DARK = '#b57206';

export const EXPECTED_CARD_COUNT = 93;
export const KNOWN_FAMILIES = ['G', 'Y', 'B', 'K', 'P', 'X'];
export const COLOR_FAMILIES = ['G', 'Y', 'B', 'K'];
export const KNOWN_VARIANTS = [
  'standard',
  'season7',
  'season8',
  'almanax',
  'pirate',
  'mary',
  'first-mate',
  'tiger',
  'skull-king',
  'mermaid',
  'escape',
  'kraken',
  'whale',
  'loot',
  'wild15',
  'stingray',
  'walk-plank',
  'davy-jones',
  'last-volley',
];
export const KNOWN_EMBLEMS = ['plume', 'coffre', 'carte', 'pavillon', 'pirate', 'tiger', 'crown', 'wave', 'tentacle'];

// Identité visuelle par famille : couleur (palette) + forme (emblème + motif de cadre + pips).
export const FAMILY_STYLES = {
  G: { label: 'Plume d’Émeraude', emblem: 'plume', shape: 'feuille', framePattern: 'feuilles', code: 'emeraude-feuille' },
  Y: { label: 'Coffre de Kamas', emblem: 'coffre', shape: 'coffre', framePattern: 'pieces', code: 'ocre-coffre' },
  B: { label: 'Carte des Songes', emblem: 'carte', shape: 'losange', framePattern: 'losanges', code: 'cauchemar-losange' },
  K: { label: 'Pavillon du Roi', emblem: 'pavillon', shape: 'fanion', framePattern: 'fanions', code: 'encre-fanion' },
  P: { label: 'Pirates', emblem: 'pirate', shape: 'ancre', framePattern: 'capitaine', code: 'pirate-capitaine' },
  X: { label: 'Spéciales & légendaires', emblem: 'crown', shape: 'couronne', framePattern: 'legendaire', code: 'special-couronne' },
};

export const VARIANT_MARKERS = {
  standard: { kind: 'family-frame', label: 'Standard' },
  season7: { kind: 'single-star-ink-frame', label: 'Saison 7' },
  season8: { kind: 'double-star-gold-frame', label: 'Saison 8' },
  almanax: { kind: 'sun-moon-split', label: 'Almanax 0/14' },
  pirate: { kind: 'captain-arch', label: 'Pirate' },
  mary: { kind: 'spider-arch', label: 'Pirate légendaire' },
  'first-mate': { kind: 'crown-arch', label: 'Second' },
  tiger: { kind: 'wild-split', label: 'Panthère' },
  'skull-king': { kind: 'skull-crown', label: 'Roi des Crânes' },
  mermaid: { kind: 'porthole-wave', label: 'Sirène' },
  escape: { kind: 'wave-repli', label: 'Fuite' },
  kraken: { kind: 'tentacles', label: 'Kraken' },
  whale: { kind: 'white-whale', label: 'Baleine' },
  loot: { kind: 'gold-chest', label: 'Butin' },
  wild15: { kind: 'moon-star-15', label: 'Joker 15' },
  stingray: { kind: 'spotted-ray', label: 'Raie' },
  'walk-plank': { kind: 'plank-waves', label: 'Planche' },
  'davy-jones': { kind: 'locked-locker', label: 'Casier' },
  'last-volley': { kind: 'cannon-blast', label: 'Dernière salve' },
};

export const COLOR_CARD_METRICS = {
  cornerNumberHeight: 148,
  cornerNumberPad: 32,
  emblemRadius: 60,
  medallionRadius: 178,
  frameInset: 42,
};

export function describeCardArt(card) {
  const family = FAMILY_STYLES[card.family] || FAMILY_STYLES.X;
  const marker = VARIANT_MARKERS[card.variant] || { kind: card.variant, label: card.variant };
  const isColor = COLOR_FAMILIES.includes(card.family);
  const isFourteen = isColor && card.variant === 'standard' && Number(card.value) === 14;
  return {
    id: card.id,
    family: card.family,
    variant: card.variant,
    palette: card.palette,
    emblem: card.emblem,
    shapeCode: family.shape,
    framePattern: family.framePattern,
    markerKind: marker.kind,
    markerLabel: marker.label,
    tier: card.isExtension ? 'legendary-extension' : 'base',
    isExtension: !!card.isExtension,
    isColorCard: isColor,
    isFourteen,
    isLegendary: !!card.isExtension,
  };
}

export function hexToHsl(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Couleur invalide: ${hex}`);
  const v = hex.slice(1);
  const r = parseInt(v.slice(0, 2), 16) / 255;
  const g = parseInt(v.slice(2, 4), 16) / 255;
  const b = parseInt(v.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, l };
}
function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function relativeLuminance(hex) {
  const v = hex.replace('#', '');
  const full = v.length === 3 ? v.split('').map((c) => c + c).join('') : v;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}
export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export function validateArtMap(map, opts = {}) {
  const root = opts.root || ROOT;
  const errors = [];
  const fail = (msg) => errors.push(msg);
  if (!map || typeof map !== 'object') throw new Error('Mapping invalide : objet JSON attendu');
  const palettes = map.palettes && typeof map.palettes === 'object' ? map.palettes : {};
  const paletteTokens = ['paper', 'wash', 'accent', 'bright', 'dark', 'ink', 'rim'];
  for (const [name, palette] of Object.entries(palettes)) {
    for (const token of paletteTokens) {
      const hex = palette?.[token];
      if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) {
        fail(`Palette ${name}.${token} : couleur hexadécimale attendue`);
        continue;
      }
      const { h, s, l } = hexToHsl(hex);
      if (h >= 255 && h <= 325 && s > 0.25 && l > 0.12 && l < 0.9) {
        fail(`Palette ${name}.${token} : teinte interdite (${hex})`);
      }
      if (s > 0.9 && l > 0.55) fail(`Palette ${name}.${token} : teinte trop claire/saturée (${hex})`);
    }
  }
  const cards = Array.isArray(map.cards) ? map.cards : [];
  if (cards.length !== EXPECTED_CARD_COUNT) {
    fail(`${EXPECTED_CARD_COUNT} cartes attendues, reçu ${cards.length}`);
  }
  const ids = new Set();
  const families = {};
  const variants = {};
  for (const card of cards) {
    const id = typeof card?.id === 'string' && card.id ? card.id : '(id manquant)';
    const prefix = id !== '(id manquant)' ? `${id} : ` : '';
    if (!card || typeof card !== 'object') {
      fail('Carte invalide (objet attendu)');
      continue;
    }
    if (typeof card.id !== 'string' || !card.id) fail('Carte sans id');
    if (ids.has(card.id)) fail(`Carte ${id} : id dupliqué`);
    ids.add(card.id);
    if (!KNOWN_FAMILIES.includes(card.family)) fail(`Carte ${id} : famille inconnue (${card.family})`);
    else if (!String(card.id).startsWith(card.family)) fail(`Carte ${id} : famille ${card.family} incohérente avec l'id`);
    if (!KNOWN_VARIANTS.includes(card.variant)) fail(`Carte ${id} : variante inconnue (${card.variant})`);
    if (!KNOWN_EMBLEMS.includes(card.emblem)) fail(`Carte ${id} : emblème inconnu (${card.emblem})`);
    if (!Object.hasOwn(palettes, card.palette)) fail(`Carte ${id} : palette inconnue (${card.palette})`);
    if (typeof card.isExtension !== 'boolean') fail(`Carte ${id} : champ isExtension booléen requis`);
    if (typeof card.nameFr !== 'string' || card.nameFr.trim().length < 2) fail(`Carte ${id} : nameFr invalide`);
    if (!Array.isArray(card.sources)) {
      fail(`Carte ${id} : sources doit être un tableau`);
    } else {
      for (const src of card.sources) {
        if (typeof src !== 'string' || !src.startsWith('public/')) {
          fail(`Carte ${id} : source hors public/ (${src})`);
        } else if (!/\.(png|webp)$/i.test(src)) {
          fail(`Carte ${id} : source non PNG/WebP (${src})`);
        } else if (!fs.existsSync(path.join(root, src))) {
          fail(`Carte ${id} : source absente (${src})`);
        }
      }
    }
    if (COLOR_FAMILIES.includes(card.family)) {
      if (card.variant === 'almanax') {
        if (String(card.value) !== '0/14') fail(`Carte ${id} : valeur 0/14 attendue pour l'Almanax`);
      } else if (['standard', 'season7', 'season8'].includes(card.variant)) {
        if (!Number.isInteger(card.value) || card.value < 1 || card.value > 14) {
          fail(`Carte ${id} : valeur 1..14 attendue (${card.value})`);
        }
      }
      if (FAMILY_STYLES[card.family] && card.emblem !== FAMILY_STYLES[card.family].emblem) {
        fail(`Carte ${id} : emblème ${card.emblem} inattendu pour la famille ${card.family}`);
      }
    }
    families[card.family] = (families[card.family] || 0) + 1;
    variants[card.variant] = (variants[card.variant] || 0) + 1;
  }
  if (errors.length > 0) {
    throw new Error(`Mapping invalide :\n- ${errors.join('\n- ')}`);
  }
  return { cards: cards.length, families, variants, palettes: Object.keys(palettes).length };
}

export function selectCards(map, selectors) {
  const cards = Array.isArray(map?.cards) ? map.cards : [];
  const list = (selectors || []).map((s) => String(s).trim()).filter(Boolean);
  if (list.length === 0) return cards.slice();
  const selected = new Set();
  for (const selector of list) {
    const sep = selector.indexOf(':');
    let matches;
    let label = selector;
    if (sep > 0) {
      const key = selector.slice(0, sep).toLowerCase();
      const val = selector.slice(sep + 1).trim();
      if (!val) throw new Error(`Sélecteur invalide: ${selector}`);
      if (key === 'family') {
        if (!KNOWN_FAMILIES.includes(val.toUpperCase())) throw new Error(`Famille inconnue: ${val}`);
        matches = cards.filter((c) => String(c.family).toUpperCase() === val.toUpperCase());
      } else if (key === 'variant') {
        matches = cards.filter((c) => String(c.variant).toLowerCase() === val.toLowerCase());
      } else if (key === 'palette') {
        matches = cards.filter((c) => String(c.palette).toLowerCase() === val.toLowerCase());
      } else {
        throw new Error(`Sélecteur inconnu: ${selector} (id, family:XXX, variant:xxx, palette:xxx)`);
      }
      label = selector;
    } else {
      matches = cards.filter((c) => String(c.id).toUpperCase() === selector.toUpperCase());
    }
    if (!matches.length) throw new Error(`Sélecteur sans carte: ${label}`);
    for (const card of matches) selected.add(card.id);
  }
  return cards.filter((c) => selected.has(c.id));
}

export function parseCliArgs(argv) {
  const cli = {
    only: [],
    preview: null,
    previewSize: 280,
    validate: false,
    dryRun: false,
    outCards: null,
    help: false,
  };
  const splitSelectors = (raw, option) => {
    if (!raw || !String(raw).trim()) throw new Error(`Option ${option} : sélecteur vide`);
    const parts = String(raw)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) throw new Error(`Option ${option} : sélecteur vide`);
    return parts;
  };
  const needValue = (i, option) => {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) throw new Error(`Option ${option} : valeur manquante`);
    return next;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') cli.help = true;
    else if (arg === '--validate') cli.validate = true;
    else if (arg === '--dry-run') cli.dryRun = true;
    else if (arg === '--only') {
      const val = needValue(i, '--only');
      i++;
      cli.only.push(...splitSelectors(val, '--only'));
    } else if (arg.startsWith('--only=')) {
      cli.only.push(...splitSelectors(arg.slice('--only='.length), '--only'));
    } else if (arg === '--preview' || arg === '--sheet') {
      cli.preview = needValue(i, arg);
      i++;
    } else if (arg.startsWith('--preview=') || arg.startsWith('--sheet=')) {
      cli.preview = arg.slice(arg.indexOf('=') + 1);
      if (!cli.preview) throw new Error('Option --preview : chemin vide');
    } else if (arg === '--preview-size') {
      cli.previewSize = Number(needValue(i, '--preview-size'));
      i++;
    } else if (arg.startsWith('--preview-size=')) {
      cli.previewSize = Number(arg.slice('--preview-size='.length));
    } else if (arg === '--out') {
      cli.outCards = needValue(i, '--out');
      i++;
    } else if (arg.startsWith('--out=')) {
      cli.outCards = arg.slice('--out='.length);
    } else {
      throw new Error(`Option inconnue: ${arg}`);
    }
  }
  if (![280, 560].includes(cli.previewSize)) throw new Error('--preview-size : 280 ou 560 attendu');
  return cli;
}

export function buildPreviewHtml({ cards, map, outCardsDir, previewPath, previewSize = 280 }) {
  const esc = (v) =>
    String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  const absoluteCards = path.resolve(outCardsDir);
  const previewDir = path.dirname(path.resolve(previewPath));
  const baseUrl = (() => {
    const rel = path.relative(previewDir, absoluteCards).replaceAll('\\', '/');
    if (rel && !path.isAbsolute(rel)) return rel.replace(/\/?$/, '/');
    return pathToFileURL(absoluteCards).href.replace(/\/?$/, '/');
  })();
  const size = previewSize === 560 ? 560 : 280;
  const groupOrder = ['G', 'Y', 'B', 'K', 'P', 'X'];
  const groups = new Map(groupOrder.map((f) => [f, []]));
  for (const card of cards) {
    const family = groups.has(card.family) ? card.family : 'X';
    groups.get(family).push(card);
  }
  const badgeFor = (card) => {
    const badges = [];
    if (card.isExtension) badges.push('<span class="badge legendary">Légendaire</span>');
    if (card.variant === 'season7') badges.push('<span class="badge season7">Saison 7 ★</span>');
    if (card.variant === 'season8') badges.push('<span class="badge season8">Saison 8 ★★</span>');
    if (card.variant === 'almanax') badges.push('<span class="badge almanax">Almanax 0/14</span>');
    if (card.family && COLOR_FAMILIES.includes(card.family) && card.variant === 'standard') {
      const marker = card.value === 14 ? 'Carte 14 · couronne' : `Carte ${card.value}`;
      badges.push(`<span class="badge color-${card.family}">${esc(marker)}</span>`);
    }
    if (card.family === 'P') badges.push('<span class="badge pirate">Pirate</span>');
    if (card.family === 'X' && !card.isExtension) badges.push('<span class="badge special">Spéciale</span>');
    return badges.join(' ');
  };
  const sections = groupOrder
    .map((family) => {
      const list = groups.get(family);
      if (!list.length) return '';
      const style = FAMILY_STYLES[family] || FAMILY_STYLES.X;
      const tiles = list
        .map((card) => {
          const styleInfo = FAMILY_STYLES[card.family] || FAMILY_STYLES.X;
          const alt = `${card.id} — ${card.nameFr || ''}`;
          const src = `${baseUrl}${encodeURIComponent(card.id)}-${size}.webp`;
          const hd = `${baseUrl}${encodeURIComponent(card.id)}-560.webp`;
          return `<article class="tile" data-id="${esc(card.id)}" data-family="${esc(card.family)}" data-variant="${esc(card.variant)}" data-palette="${esc(card.palette)}">
  <div class="shot-wrap">
    <a href="${esc(hd)}" target="_blank" rel="noopener"><img class="shot" src="${esc(src)}" alt="${esc(alt)}" loading="lazy"></a>
    <img class="mini" src="${esc(src)}" alt="" width="64" height="99" loading="lazy">
  </div>
  <div class="meta">
    <strong class="id">${esc(card.id)}</strong>
    <span class="name">${esc(card.nameFr || '')}</span>
    <div class="facts"><span>famille ${esc(card.family)} · ${esc(styleInfo.label)}</span><span>palette ${esc(card.palette)} · variante ${esc(card.variant)} · emblème ${esc(card.emblem)}</span><span>code visuel : ${esc(styleInfo.shape)} / ${esc(styleInfo.framePattern)}</span></div>
    <div class="badges">${badgeFor(card)}</div>
  </div>
</article>`;
        })
        .join('\n');
      return `<section class="family" data-family="${esc(family)}">
  <h2>${esc(family)} — ${esc(style.label)} <small>(${list.length} cartes)</small></h2>
  <div class="grid">${tiles}</div>
</section>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Skull King × SigilOS — planche de contrôle des cartes (${esc(size)} px)</title>
<style>
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; padding: 24px; background: #10130f; color: #eceedf; font-family: system-ui, sans-serif; }
header { max-width: 1400px; margin: 0 auto 24px; }
h1 { font-size: 1.4rem; margin: 0 0 8px; }
.legend { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: .85rem; color: #c9cbbf; }
.legend b { color: #f2b83e; }
.family { max-width: 1400px; margin: 0 auto 32px; }
.family h2 { font-size: 1.1rem; border-bottom: 1px solid #3a3f35; padding-bottom: 8px; margin-bottom: 14px; }
.family h2 small { color: #9aa08e; font-weight: 400; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(${size === 560 ? 240 : 190}px, 1fr)); gap: 16px; }
.tile { background: #1b211a; border: 1px solid #343b2e; border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.shot-wrap { display: flex; gap: 10px; align-items: flex-start; }
.shot { width: 100%; max-width: ${size === 560 ? 220 : 150}px; height: auto; border-radius: 6px; display: block; box-shadow: 0 4px 14px rgba(0,0,0,.45); }
.mini { width: 64px; height: auto; border-radius: 3px; display: block; flex: 0 0 auto; box-shadow: 0 2px 6px rgba(0,0,0,.4); }
.meta { display: flex; flex-direction: column; gap: 4px; font-size: .8rem; }
.id { font-size: 1rem; letter-spacing: .03em; color: #f2b83e; }
.name { color: #d9dccd; }
.facts { display: flex; flex-direction: column; gap: 2px; color: #9aa08e; font-size: .72rem; }
.badges { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.badge { display: inline-block; padding: 2px 6px; border-radius: 999px; font-size: .68rem; border: 1px solid #444; background: #262e24; color: #e5e8dc; }
.badge.legendary { background: #4a3510; border-color: #f2b83e; color: #f8d98c; }
.badge.season7 { background: #1a2230; border-color: #8bc6e8; color: #bfe3fb; }
.badge.season8 { background: #5b3f0c; border-color: #e3c98a; color: #f3e7c8; }
.badge.almanax { background: #263043; border-color: #e3d38a; color: #f3e9c8; }
.badge.pirate { background: #2f2413; border-color: #c99a3a; color: #f2d79c; }
.badge.special { background: #20303a; border-color: #5cc6dc; color: #d5f3fa; }
.badge.color-G { background: #143d24; border-color: #8fd15a; color: #d9f3c0; }
.badge.color-Y { background: #4a3307; border-color: #f2b83e; color: #f5e4bd; }
.badge.color-B { background: #0b3a4c; border-color: #5cc6dc; color: #d3f2fb; }
.badge.color-K { background: #111512; border-color: #b8bfae; color: #e8eadf; }
a { color: inherit; }
</style>
</head>
<body>
<header>
  <h1>Le Roi des Crânes — planche de contrôle des cartes (${esc(size)} px, miniature 64 px)</h1>
  <div class="legend">
    <span><b>Familles couleur</b> : G = Plume d’Émeraude (feuille) · Y = Coffre de Kamas (pièce) · B = Carte des Songes (losange) · K = Pavillon du Roi (fanion)</span>
    <span><b>Variantes</b> : Saison 7 = cadre encre + 1 étoile · Saison 8 = cadre or + 2 étoiles · Almanax 0/14 = soleil/lune + double valeur</span>
    <span><b>Légendaire</b> : liseré et crampons or (extension) · cliquez une carte pour ouvrir le 560 px</span>
    <span>${cards.length} carte(s) affichée(s) sur 93</span>
  </div>
</header>
${sections}
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// PRNG déterministe (seed par cardId / board)
// ---------------------------------------------------------------------------
function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function rngFor(seed) {
  return mulberry32(hashStr(seed));
}
const rr = (rng, min, max) => min + (max - min) * rng();
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];
const n1 = (v) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------
// Géométrie peinte (bords irréguliers, blobs, grain maîtrisé)
// ---------------------------------------------------------------------------
function mid(a, b) {
  return [n1((a[0] + b[0]) / 2), n1((a[1] + b[1]) / 2)];
}
function smoothClosed(pts) {
  const n = pts.length;
  if (!n) return '';
  const m0 = mid(pts[n - 1], pts[0]);
  let d = `M${m0[0]} ${m0[1]}`;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const m = mid(p, pts[(i + 1) % n]);
    d += ` Q${n1(p[0])} ${n1(p[1])} ${m[0]} ${m[1]}`;
  }
  return `${d} Z`;
}
function jitterPts(pts, amp, rng) {
  return pts.map(([x, y]) => [x + rr(rng, -amp, amp), y + rr(rng, -amp, amp)]);
}
function roughCircle(cx, cy, r, amp, rng, n = 26) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n;
    const rad = r + rr(rng, -amp, amp);
    pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  return smoothClosed(pts);
}
function roughEllipse(cx, cy, rx, ry, amp, rng, n = 18) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n;
    pts.push([
      cx + Math.cos(a) * (rx + rr(rng, -amp, amp)),
      cy + Math.sin(a) * (ry + rr(rng, -amp, amp)),
    ]);
  }
  return smoothClosed(pts);
}
function roughRect(x, y, w, h, r, amp, rng, step = 58) {
  const pts = [];
  const corners = [
    [x + w - r, y + r, -Math.PI / 2, 0],
    [x + w - r, y + h - r, 0, Math.PI / 2],
    [x + r, y + h - r, Math.PI / 2, Math.PI],
    [x + r, y + r, Math.PI, (Math.PI * 3) / 2],
  ];
  for (let c = 0; c < 4; c++) {
    const [cx, cy, a0, a1] = corners[c];
    for (let i = 0; i <= 3; i++) {
      const a = a0 + ((a1 - a0) * i) / 3;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    const next = corners[(c + 1) % 4];
    const p0 = [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r];
    const p1 = [next[0] + Math.cos(next[2]) * r, next[1] + Math.sin(next[2]) * r];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const steps = Math.max(1, Math.round(len / step));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      pts.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
    }
  }
  return smoothClosed(jitterPts(pts, amp, rng));
}
function brushPath(x1, y1, x2, y2, rng, wobble = 3) {
  const mx = (x1 + x2) / 2 + rr(rng, -wobble, wobble);
  const my = (y1 + y2) / 2 + rr(rng, -wobble, wobble);
  return `M${n1(x1)} ${n1(y1)} Q${n1(mx)} ${n1(my)} ${n1(x2)} ${n1(y2)}`;
}

// Grain/poussières décoratifs maîtrisés (pas de filtre, pas de bruit lourd)
function specks(rng, pal, count, opts = {}) {
  const dark = !!opts.dark;
  const colors = dark
    ? [pal.bright, CREAM, pal.rim]
    : [pal.dark, pal.accent, pal.rim, pal.bright];
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = rr(rng, 26, 534);
    const y = rr(rng, 26, 844);
    const r = rr(rng, 1.1, 3.1);
    const c = pick(rng, colors);
    const op = n1(rr(rng, 0.1, dark ? 0.28 : 0.2));
    if (rng() < 0.35) {
      const len = rr(rng, 4, 12);
      const ang = rr(rng, 0, Math.PI);
      out += `<path d="M${n1(x)} ${n1(y)} l${n1(Math.cos(ang) * len)} ${n1(Math.sin(ang) * len)}" stroke="${c}" stroke-width="${n1(rr(rng, 1, 2))}" stroke-linecap="round" opacity="${op}"/>`;
    } else {
      out += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${c}" opacity="${op}"/>`;
    }
  }
  return out;
}
function paintWashes(pal, rng, count = 4, dark = false) {
  let out = '';
  const cols = dark ? [pal.accent, pal.rim, pal.dark] : [pal.wash, pal.wash, pal.rim];
  for (let i = 0; i < count; i++) {
    const y = rr(rng, 90, 780);
    const x1 = rr(rng, -40, 120);
    const x2 = rr(rng, 440, 620);
    const w = rr(rng, 26, 70);
    const c = pick(rng, cols);
    out += `<path d="${brushPath(x1, y, x2, y + rr(rng, -90, 90), rng, 12)}" fill="none" stroke="${c}" stroke-width="${n1(w)}" stroke-linecap="round" opacity="${n1(rr(rng, 0.12, 0.24))}"/>`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Chiffres peints en tracés vectoriels (aucune police, lisible à 280 px)
// ---------------------------------------------------------------------------
const DIGIT_PATHS = {
  '0': ['M35 6 C12 6 6 26 6 50 C6 76 12 94 35 94 C58 94 64 76 64 50 C64 26 58 6 35 6 Z'],
  '1': ['M18 20 L36 6 L36 94', 'M16 94 L56 94'],
  '2': ['M9 24 C11 4 59 2 60 26 C61 46 36 60 8 94 L62 94'],
  '3': ['M9 16 C24 2 60 5 59 26 C58 43 39 47 30 49 C47 50 63 58 61 75 C59 97 24 98 7 85'],
  '4': ['M49 94 L49 6 L6 68 L65 68'],
  '5': ['M58 7 L13 7 L10 44 C26 34 62 38 62 66 C62 95 24 98 7 86'],
  '6': ['M57 10 C31 2 9 22 9 58 C9 89 28 97 39 96 C55 95 63 80 61 62 C59 44 45 40 33 42 C21 44 11 54 9 66'],
  '7': ['M7 7 L63 7 L30 95'],
  '8': ['M35 50 C15 48 10 34 13 22 C16 4 54 4 57 22 C60 34 55 48 35 50 C60 52 63 68 60 80 C56 97 14 97 10 80 C7 68 10 52 35 50 Z'],
  '9': ['M13 90 C39 98 61 78 61 42 C61 10 42 2 31 3 C15 4 7 20 9 38 C11 56 25 60 37 58 C49 56 59 46 61 34'],
  '/': ['M34 4 L6 96'],
};
function glyphWidth(ch) {
  return ch === '/' ? 40 : 64;
}
function numberWidth(text) {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    w += glyphWidth(text[i]);
    if (i < text.length - 1) w += 8;
  }
  return w;
}
function numberPaths(text) {
  let x = 0;
  let d = '';
  for (const ch of text) {
    const paths = DIGIT_PATHS[ch];
    if (!paths) throw new Error(`Glyphe inconnu: ${ch}`);
    for (const p of paths) {
      // translate via transform on each path group later; simple translate path string
      if (ch === '/') {
        d += translatePath(p, x + 3, 0) + ' ';
      } else {
        d += translatePath(p, x, 0) + ' ';
      }
    }
    x += glyphWidth(ch) + 8;
  }
  return d.trim();
}
function translatePath(d, dx, dy) {
  return d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, a, b) => `${n1(Number(a) + dx)} ${n1(Number(b) + dy)}`);
}
/**
 * Dessine un nombre peint (contour crème + encre) dans une boîte.
 * (x,y) = coin haut-gauche, height = hauteur du chiffre.
 */
function numberAt(text, x, y, height, color, opts = {}) {
  const k = height / 100;
  const wLocal = numberWidth(text);
  const w = wLocal * k;
  const d = numberPaths(text);
  const halo = opts.halo || CREAM;
  const stroke = opts.strokeWidth || 12.5;
  const haloW = opts.haloWidth || 20;
  let g = '';
  if (opts.rotate) g = `rotate(180 ${n1(wLocal / 2)} 50)`;
  return `<g transform="translate(${n1(x)} ${n1(y)}) scale(${n1(k * 1000) / 1000})"><g transform="${g}"><path d="${d}" fill="none" stroke="${halo}" stroke-width="${haloW}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/></g></g>`;
}
function cornerNumbers(text, pal, opts = {}) {
  const height = opts.height || 96;
  const pad = opts.pad || 42;
  const k = height / 100;
  const totalW = numberWidth(text) * k;
  const color = opts.color || pal.ink;
  const topY = opts.topY ?? 42;
  const bottomY = opts.bottomY ?? 870 - topY - height;
  let out = '';
  out += numberAt(text, pad, topY, height, color, { rotate: false, ...opts });
  out += numberAt(text, 560 - pad - totalW, bottomY, height, color, { rotate: true, ...opts });
  return out;
}

// ---------------------------------------------------------------------------
// Emblèmes peints originaux (SVG)
// ---------------------------------------------------------------------------
function emblemGlyph(glyph, color, accent = CREAM) {
  switch (glyph) {
    case 'plume':
      return `<g>
        <path d="M82 8 C46 15 18 44 16 80 C20 89 32 91 43 84 C74 65 90 38 82 14 Z" fill="${color}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
        <path d="M16 88 C38 60 62 34 82 10" fill="none" stroke="${INK}" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M36 62 L52 58 M46 46 L62 42 M58 30 L72 27" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M32 66 C24 72 18 82 16 90 C26 88 34 80 38 72 Z" fill="${accent}" stroke="${INK}" stroke-width="3.5"/>
      </g>`;
    case 'coffre':
      return `<g>
        <rect x="12" y="42" width="76" height="40" rx="4" fill="${color}" stroke="${INK}" stroke-width="5"/>
        <path d="M12 44 C12 24 24 16 50 16 C76 16 88 24 88 44 Z" fill="${color}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
        <path d="M12 46 L88 46" stroke="${INK}" stroke-width="4"/>
        <path d="M30 18 L30 82 M70 18 L70 82" stroke="${INK}" stroke-width="4" opacity=".7"/>
        <rect x="42" y="38" width="16" height="20" rx="2" fill="${accent}" stroke="${INK}" stroke-width="4"/>
        <circle cx="50" cy="47" r="2.5" fill="${INK}"/>
      </g>`;
    case 'carte':
      return `<g transform="rotate(8 50 50)">
        <rect x="20" y="10" width="60" height="80" rx="7" fill="${color}" stroke="${INK}" stroke-width="5"/>
        <rect x="28" y="18" width="44" height="64" rx="4" fill="none" stroke="${INK}" stroke-width="3" opacity=".65"/>
        <path d="M50 30 C39 31 34 40 35 49 C40 44 46 43 51 44 C50 36 56 32 62 31 C58 28 54 28 50 30 Z" fill="${accent}" stroke="${INK}" stroke-width="3"/>
        <path d="M60 54 L63 60 L69 61 L64 65 L66 71 L60 68 L55 71 L57 65 L52 61 L58 60 Z" fill="${accent}" stroke="${INK}" stroke-width="2.5"/>
        <circle cx="42" cy="68" r="3" fill="${accent}"/>
      </g>`;
    case 'pavillon':
      return `<g>
        <path d="M22 90 L22 8" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
        <path d="M27 14 C44 6 60 22 84 12 L84 56 C62 66 46 48 27 58 Z" fill="${color}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
        <circle cx="55" cy="34" r="9" fill="${accent}" stroke="${INK}" stroke-width="3"/>
        <path d="M47 40 L63 40 M48 45 L62 45" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
        <circle cx="51" cy="32" r="2" fill="${INK}"/><circle cx="59" cy="32" r="2" fill="${INK}"/>
        <path d="M34 70 L68 70" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>
      </g>`;
    case 'wave':
      return `<g>
        <path d="M8 66 C14 40 38 24 60 32 C78 39 84 58 72 66 C62 72 50 64 54 54 C42 46 26 54 20 76 Z" fill="${color}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
        <path d="M8 82 C26 72 42 88 60 80 C74 74 84 78 93 86" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"/>
        <circle cx="74" cy="22" r="4" fill="${accent}" stroke="${INK}" stroke-width="2"/>
        <circle cx="86" cy="34" r="2.8" fill="${accent}" stroke="${INK}" stroke-width="2"/>
      </g>`;
    case 'tentacle':
      return `<g>
        <path d="M22 88 C16 54 38 22 64 24 C84 26 92 46 80 60 C70 72 52 64 56 50 C58 42 70 42 70 50" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round"/>
        <circle cx="34" cy="72" r="3.5" fill="${accent}"/><circle cx="34" cy="56" r="3.5" fill="${accent}"/>
        <circle cx="42" cy="42" r="3.5" fill="${accent}"/><circle cx="56" cy="32" r="3.5" fill="${accent}"/>
        <circle cx="72" cy="34" r="3.5" fill="${accent}"/>
      </g>`;
    case 'tiger':
      return `<g>
        <path d="M22 30 L28 8 L44 22 Z M78 30 L72 8 L56 22 Z" fill="${color}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
        <circle cx="50" cy="54" r="31" fill="${color}" stroke="${INK}" stroke-width="5"/>
        <path d="M34 50 C38 44 44 44 47 49 C43 48 38 49 34 50 Z M66 50 C62 44 56 44 53 49 C57 48 62 49 66 50 Z" fill="${INK}"/>
        <path d="M50 58 L45 65 L55 65 Z" fill="${INK}"/>
        <path d="M22 60 L4 56 M22 66 L4 68 M78 60 L96 56 M78 66 L96 68" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
      </g>`;
    case 'crown':
      return `<g>
        <path d="M12 78 L8 26 L32 50 L50 16 L68 50 L92 26 L88 78 Z" fill="${color}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
        <rect x="12" y="76" width="76" height="12" rx="3" fill="${color}" stroke="${INK}" stroke-width="5"/>
        <circle cx="50" cy="20" r="5" fill="${accent}" stroke="${INK}" stroke-width="2.5"/>
        <circle cx="22" cy="72" r="4" fill="${accent}" stroke="${INK}" stroke-width="2"/>
        <circle cx="50" cy="80" r="4" fill="${accent}" stroke="${INK}" stroke-width="2"/>
        <circle cx="78" cy="72" r="4" fill="${accent}" stroke="${INK}" stroke-width="2"/>
      </g>`;
    case 'pirate':
      return `<g>
        <path d="M10 50 C24 28 38 30 50 12 C62 30 76 28 90 50 C70 42 30 42 10 50 Z" fill="${color}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
        <circle cx="50" cy="63" r="16" fill="${accent}" stroke="${INK}" stroke-width="4"/>
        <circle cx="44" cy="61" r="3.2" fill="${INK}"/><circle cx="56" cy="61" r="3.2" fill="${INK}"/>
        <path d="M50 66 L47 71 L53 71 Z" fill="${INK}"/>
        <path d="M44 76 L56 76 M45 80 L55 80" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M26 86 L74 70 M74 86 L26 70" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>
      </g>`;
    default:
      return '';
  }
}
function emblemBadge(glyph, cx, cy, r, pal, opts = {}) {
  const rng = opts.rng || rngFor(`badge-${glyph}-${cx}-${cy}`);
  const fg = opts.fg || pal.bright;
  const accent = opts.accent || CREAM;
  const rot = opts.rotate ? ` rotate(180 ${cx} ${cy})` : '';
  const s = (r * 1.55) / 100;
  return `<g${rot ? ` transform="${rot.trim()}"` : ''}>
    <path d="${roughCircle(cx, cy, r, 2.2, rng, 16)}" fill="${opts.bg || pal.dark}" stroke="${INK}" stroke-width="5"/>
    <path d="${roughCircle(cx, cy, r - 6, 1.5, rng, 14)}" fill="none" stroke="${opts.rim || pal.rim}" stroke-width="3.5" opacity=".9"/>
    <g transform="translate(${n1(cx - r * 0.72)} ${n1(cy - r * 0.72)}) scale(${n1(s * 1000) / 1000})">${emblemGlyph(glyph, fg, accent)}</g>
  </g>`;
}

// ---------------------------------------------------------------------------
// Chargement des assets locaux (base64 PNG, analyse luminance/alpha)
// ---------------------------------------------------------------------------
const assetCache = new Map();
async function loadAsset(relPath) {
  if (assetCache.has(relPath)) return assetCache.get(relPath);
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) throw new Error(`Asset introuvable : ${relPath}`);
  const promise = (async () => {
    const isClass = relPath.includes('/classes/renders/');
    const isIllustration = relPath.includes('/illustrations/');
    const maxDim = isClass ? 440 : isIllustration ? 440 : 320;
    const pipeline = sharp(abs).rotate().resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: false });
    const { data, info } = await pipeline.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const png = await pipeline.clone().png().toBuffer();
    const total = info.width * info.height;
    let opaque = 0;
    let lumSum = 0;
    let chromaSum = 0;
    for (let i = 0; i < total; i++) {
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
      if (a > 64) {
        opaque++;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        chromaSum += max > 0 ? (max - min) / max : 0;
      }
    }
    const denom = Math.max(1, opaque);
    const avgLum = lumSum / denom;
    const avgChroma = chromaSum / denom;
    const opaqueRatio = opaque / total;
    return {
      uri: `data:image/png;base64,${png.toString('base64')}`,
      width: info.width,
      height: info.height,
      light: avgLum > 0.7 && avgChroma < 0.18,
      opaque: opaqueRatio > 0.9,
      avgLum,
      avgChroma,
    };
  })();
  assetCache.set(relPath, promise);
  return promise;
}

// ---------------------------------------------------------------------------
// Cadres, médaillons et briques de composition
// ---------------------------------------------------------------------------
function cardFrame(pal, rng, opts = {}) {
  const dark = !!opts.dark;
  const panel = dark ? opts.panel || pal.dark : opts.panel || pal.paper;
  const outer = opts.outer || INK;
  const border = opts.border || (dark ? pal.bright : pal.dark);
  const band = opts.band || (dark ? pal.accent : pal.accent);
  let out = `<rect width="560" height="870" fill="${outer}"/>`;
  out += `<path d="${roughRect(6, 6, 548, 858, 28, 3.4, rng, 54)}" fill="${band}" stroke="${INK}" stroke-width="6"/>`;
  out += `<path d="${roughRect(22, 22, 516, 826, 20, 2.4, rng, 60)}" fill="${panel}" stroke="${INK}" stroke-width="7"/>`;
  out += `<path d="${roughRect(34, 34, 492, 802, 14, 1.8, rng, 70)}" fill="none" stroke="${border}" stroke-width="3.5" opacity=".9"/>`;
  if (opts.washes !== false) out += paintWashes(pal, rng, dark ? 5 : 4, dark);
  out += specks(rng, pal, dark ? 34 : 26, { dark });
  return out;
}
function medallion(asset, cx, cy, radius, pal, rng, opts = {}) {
  const darkField = asset ? asset.light : !!opts.darkField;
  const ring = opts.ring || pal.bright;
  const rimColor = opts.rim || pal.dark;
  let out = '';
  out += `<path d="${roughCircle(cx, cy, radius + 9, 2.6, rng, 28)}" fill="${rimColor}" stroke="${INK}" stroke-width="8"/>`;
  out += `<path d="${roughCircle(cx, cy, radius - 5, 2, rng, 26)}" fill="none" stroke="${ring}" stroke-width="8"/>`;
  const innerR = radius - 19;
  if (asset && asset.opaque) {
    out += `<clipPath id="mc"><path d="${roughCircle(cx, cy, innerR, 1.5, rng, 28)}"/></clipPath>`;
    out += `<g clip-path="url(#mc)"><image href="${asset.uri}" x="${n1(cx - radius)}" y="${n1(cy - radius)}" width="${n1(radius * 2)}" height="${n1(radius * 2)}" preserveAspectRatio="xMidYMid slice"/></g>`;
    out += `<path d="${roughCircle(cx, cy, innerR, 1.5, rng, 28)}" fill="none" stroke="${INK}" stroke-width="5"/>`;
  } else {
    const field = darkField ? opts.darkFill || '#18231e' : opts.lightFill || CREAM;
    out += `<path d="${roughCircle(cx, cy, innerR, 1.8, rng, 28)}" fill="${field}" stroke="${INK}" stroke-width="5"/>`;
    if (opts.watermark && !opts.innerEmblem) {
      const wm = innerR * 1.45;
      out += `<g opacity=".16">${emblemGlyphInline(opts.watermark, cx, cy, wm, pal)}</g>`;
    }
    if (darkField) {
      out += `<path d="${roughCircle(cx, cy, innerR - 12, 2, rng, 22)}" fill="none" stroke="${pal.accent}" stroke-width="5" opacity=".55"/>`;
    } else {
      out += `<path d="${roughCircle(cx, cy, innerR - 10, 3.5, rng, 18)}" fill="${pal.wash}" opacity=".35"/>`;
    }
    if (asset) {
      const box = innerR * 2 * (opts.assetScale || 0.94);
      out += `<image href="${asset.uri}" x="${n1(cx - box / 2)}" y="${n1(cy - box / 2)}" width="${n1(box)}" height="${n1(box)}" preserveAspectRatio="xMidYMid meet"/>`;
    }
    if (opts.innerEmblem) out += emblemGlyphInline(opts.innerEmblem, cx, cy, innerR * 1.2, pal);
  }
  // encoches peintes autour du médaillon
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI * 2 * i) / 12 + 0.26;
    const r1 = radius + 14;
    const r2 = radius + 23 + (i % 2) * 4;
    out += `<path d="M${n1(cx + Math.cos(a) * r1)} ${n1(cy + Math.sin(a) * r1)} L${n1(cx + Math.cos(a) * r2)} ${n1(cy + Math.sin(a) * r2)}" stroke="${rimColor}" stroke-width="5" stroke-linecap="round" opacity=".9"/>`;
  }
  return out;
}
function emblemGlyphInline(glyph, cx, cy, size, pal) {
  const s = size / 100;
  return `<g transform="translate(${n1(cx - size / 2)} ${n1(cy - size / 2)}) scale(${n1(s * 1000) / 1000})">${emblemGlyph(glyph, pal.bright, CREAM)}</g>`;
}
function smallAssetBadge(asset, cx, cy, r, pal, rng, opts = {}) {
  return medallion(asset, cx, cy, r, pal, rng, {
    assetScale: 0.86,
    darkField: opts.darkField,
    ring: opts.ring || pal.bright,
    rim: opts.rim || pal.dark,
    lightFill: opts.lightFill,
    darkFill: opts.darkFill,
  }).replaceAll('id="mc"', `id="mc-${cx}-${cy}"`).replaceAll('url(#mc)', `url(#mc-${cx}-${cy})`);
}
function starShape(cx, cy, r, fill, opts = {}) {
  const points = opts.points || 5;
  const inner = opts.inner || 0.45;
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / points;
    const rad = i % 2 ? r * inner : r;
    pts.push(`${n1(cx + Math.cos(a) * rad)},${n1(cy + Math.sin(a) * rad)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${opts.stroke || INK}" stroke-width="${opts.strokeWidth || 4}" stroke-linejoin="round"${opts.opacity !== undefined ? ` opacity="${opts.opacity}"` : ''}/>`;
}
function shapeMark(family, cx, cy, size, fill, stroke = INK) {
  if (family === 'G') {
    return `<g transform="rotate(38 ${cx} ${cy})"><ellipse cx="${cx}" cy="${cy}" rx="${n1(size * 0.48)}" ry="${n1(size * 0.92)}" fill="${fill}" stroke="${stroke}" stroke-width="2.8"/><path d="M${cx} ${n1(cy - size * 0.75)} L${cx} ${n1(cy + size * 0.75)}" stroke="${stroke}" stroke-width="2"/></g>`;
  }
  if (family === 'Y') {
    return `<circle cx="${cx}" cy="${cy}" r="${n1(size * 0.82)}" fill="${fill}" stroke="${stroke}" stroke-width="2.8"/><circle cx="${cx}" cy="${cy}" r="${n1(size * 0.34)}" fill="none" stroke="${stroke}" stroke-width="2"/>`;
  }
  if (family === 'B') {
    return `<path d="M${cx} ${n1(cy - size)} L${n1(cx + size * 0.78)} ${cy} L${cx} ${n1(cy + size)} L${n1(cx - size * 0.78)} ${cy} Z" fill="${fill}" stroke="${stroke}" stroke-width="2.8"/>`;
  }
  return `<path d="M${n1(cx - size * 0.8)} ${n1(cy - size * 0.85)} L${n1(cx + size)} ${cy} L${n1(cx - size * 0.8)} ${n1(cy + size * 0.85)} Z" fill="${fill}" stroke="${stroke}" stroke-width="2.8"/>`;
}
function boldColorFrame(pal, rng, family, opts = {}) {
  const band = opts.band || pal.accent;
  const field = opts.field || pal.paper;
  const innerLine = opts.innerLine || pal.bright;
  const mark = opts.mark || (family === 'Y' ? CREAM : pal.bright);
  let out = `<rect width="560" height="870" fill="${INK}"/>`;
  out += `<path d="${roughRect(4, 4, 552, 862, 30, 3.2, rng, 54)}" fill="${band}" stroke="${INK}" stroke-width="6"/>`;
  out += `<path d="${roughRect(42, 42, 476, 786, 18, 2.4, rng, 60)}" fill="${field}" stroke="${INK}" stroke-width="7"/>`;
  out += `<path d="${roughRect(54, 54, 452, 762, 13, 1.8, rng, 70)}" fill="none" stroke="${innerLine}" stroke-width="4.5" opacity=".95"/>`;
  for (const x of [78, 136, 194, 252, 310, 368, 426, 484]) {
    out += shapeMark(family, x, 24, 8, mark);
    out += shapeMark(family, x, 846, 8, mark);
  }
  for (const y of [92, 150, 208, 266, 324, 382, 440, 498, 556, 614, 672, 730, 788]) {
    out += shapeMark(family, 24, y, 8, mark);
    out += shapeMark(family, 536, y, 8, mark);
  }
  if (opts.extraTrim && typeof opts.extraTrim === 'string') {
    out += `<path d="${roughRect(13, 13, 534, 844, 24, 1.8, rng, 78)}" fill="none" stroke="${opts.extraTrim}" stroke-width="4.5"/>`;
  } else if (opts.extraTrim) {
    out += `<path d="${roughRect(13, 13, 534, 844, 24, 1.8, rng, 78)}" fill="none" stroke="${GOLD}" stroke-width="4.5"/>`;
  }
  if (opts.dashTrim) {
    out += `<path d="${roughRect(13, 13, 534, 844, 24, 1.8, rng, 78)}" fill="none" stroke="${opts.dashTrim}" stroke-width="4.5" stroke-dasharray="14 10"/>`;
  }
  // rivets d'or terni aux angles du cadre (clin d'œil cartes de pirates)
  for (const [rx, ry] of [[27, 27], [533, 27], [27, 843], [533, 843]]) {
    out += `<circle cx="${rx}" cy="${ry}" r="8" fill="${GOLD}" stroke="${INK}" stroke-width="3"/><circle cx="${rx}" cy="${ry}" r="2.8" fill="${GOLD_DARK}"/>`;
  }
  return out;
}
export function renderLegendaryOverlay(card, pal, rng = rngFor(`legendary:${card.id}`)) {
  let out = `<g data-legendary="true">`;
  out += `<path d="${roughRect(13, 13, 534, 844, 24, 1.6, rng, 80)}" fill="none" stroke="${GOLD}" stroke-width="5"/>`;
  out += `<path d="${roughRect(20, 20, 520, 830, 20, 1.2, rng, 90)}" fill="none" stroke="${BONE}" stroke-width="2" opacity=".9"/>`;
  const stud = (x, y, size = 7) =>
    `<path d="M${x} ${y - size} L${x + size} ${y} L${x} ${y + size} L${x - size} ${y} Z" fill="${GOLD}" stroke="${INK}" stroke-width="2.5"/>`;
  for (const x of [86, 150, 410, 474]) {
    out += stud(x, 29);
    out += stud(x, 841);
  }
  for (const y of [150, 260, 610, 720]) {
    out += stud(29, y);
    out += stud(531, y);
  }
  out += `<path d="M212 32 L226 18 L248 32" fill="none" stroke="${GOLD}" stroke-width="4" stroke-linecap="round"/>`;
  out += `<path d="M348 32 L334 18 L312 32" fill="none" stroke="${GOLD}" stroke-width="4" stroke-linecap="round"/>`;
  out += `<path d="M280 10 L296 30 L280 50 L264 30 Z" fill="${GOLD}" stroke="${INK}" stroke-width="4"/>`;
  out += `<path d="M280 20 L288 30 L280 40 L272 30 Z" fill="${pal.accent}" stroke="${INK}" stroke-width="2.5"/>`;
  out += `<path d="M280 830 L290 842 L280 854 L270 842 Z" fill="${GOLD}" stroke="${INK}" stroke-width="3"/>`;
  out += `</g>`;
  return out;
}
function starMedallion(cx, cy, r, variant, pal, rng) {
  const isSeven = variant === 'season7';
  const bg = isSeven ? INK : GOLD;
  const fg = isSeven ? GOLD : INK;
  let out = `<g data-season-badge="${variant}">`;
  out += `<path d="${roughCircle(cx, cy, r, 2, rng, 20)}" fill="${bg}" stroke="${INK}" stroke-width="6"/>`;
  out += `<path d="${roughCircle(cx, cy, r - 7, 1.5, rng, 18)}" fill="none" stroke="${isSeven ? pal.bright : GOLD_DARK}" stroke-width="3.5"/>`;
  if (isSeven) {
    out += starShape(cx, cy, r * 0.56, fg, { stroke: INK, strokeWidth: 3 });
  } else {
    out += starShape(cx - r * 0.34, cy, r * 0.42, fg, { stroke: GOLD, strokeWidth: 2.5 });
    out += starShape(cx + r * 0.34, cy, r * 0.42, fg, { stroke: GOLD, strokeWidth: 2.5 });
  }
  out += `</g>`;
  return out;
}
function seasonSash(variant, pal, rng) {
  const isSeven = variant === 'season7';
  const cx = 280;
  const cy = 724;
  const fill = isSeven ? INK : GOLD;
  const fg = isSeven ? pal.bright : INK;
  let out = `<g data-season-sash="${variant}">`;
  out += `<path d="${roughRect(cx - 108, cy - 36, 216, 72, 16, 1.8, rng, 44)}" fill="${fill}" stroke="${INK}" stroke-width="6"/>`;
  out += `<path d="${roughRect(cx - 99, cy - 27, 198, 54, 11, 1.4, rng, 44)}" fill="none" stroke="${isSeven ? pal.bright : GOLD_DARK}" stroke-width="3.5"/>`;
  if (isSeven) {
    out += starShape(cx, cy, 25, fg, { stroke: CREAM, strokeWidth: 3 });
    out += `<circle cx="${cx - 64}" cy="${cy}" r="6" fill="${fg}"/><circle cx="${cx + 64}" cy="${cy}" r="6" fill="${fg}"/>`;
  } else {
    out += starShape(cx - 32, cy, 21, INK, { stroke: GOLD, strokeWidth: 2.5 });
    out += starShape(cx + 32, cy, 21, INK, { stroke: GOLD, strokeWidth: 2.5 });
    out += `<circle cx="${cx}" cy="${cy}" r="6" fill="${INK}"/>`;
  }
  out += `</g>`;
  return out;
}
function familyPips(family, pal, cx, cy, rng) {
  let out = `<g data-family-pips="${family}">`;
  out += `<path d="${roughRect(cx - 86, cy - 27, 172, 54, 16, 1.8, rng, 44)}" fill="${pal.paper}" stroke="${pal.accent}" stroke-width="5"/>`;
  for (const dx of [-46, 0, 46]) out += shapeMark(family, cx + dx, cy, 12, dx === 0 ? pal.accent : pal.bright);
  out += `</g>`;
  return out;
}
function sunDisc(cx, cy, r, pal, rng) {
  let out = `<g data-sun="true">`;
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    out += `<path d="M${n1(cx + Math.cos(a) * (r + 8))} ${n1(cy + Math.sin(a) * (r + 8))} L${n1(cx + Math.cos(a) * (r + 22))} ${n1(cy + Math.sin(a) * (r + 22))}" stroke="${GOLD}" stroke-width="8" stroke-linecap="round"/>`;
  }
  out += `<path d="${roughCircle(cx, cy, r, 2.2, rng, 18)}" fill="${GOLD}" stroke="${INK}" stroke-width="6"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${n1(r * 0.42)}" fill="${pal.paper}" stroke="${INK}" stroke-width="4"/>`;
  out += `</g>`;
  return out;
}
function moonCrescent(cx, cy, r) {
  let out = `<g data-moon="true">`;
  out += `<path d="M${cx + r * 0.2} ${cy - r} A${r} ${r} 0 1 0 ${cx + r * 0.2} ${cy + r} A${n1(r * 0.72)} ${r} 0 1 1 ${cx + r * 0.2} ${cy - r} Z" fill="${BONE}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
  out += `<path d="M${cx - r * 0.3} ${cy - 8} L${cx - r * 0.3 + 7} ${cy} L${cx - r * 0.3} ${cy + 8} L${cx - r * 0.3 - 7} ${cy} Z" fill="${GOLD}" stroke="${INK}" stroke-width="2.5"/>`;
  out += `</g>`;
  return out;
}
function sunMoonBadge(cx, cy, r, rng) {
  let out = `<g data-almanax-badge="true">`;
  out += `<path d="${roughCircle(cx, cy, r, 1.8, rng, 16)}" fill="${CREAM}" stroke="${INK}" stroke-width="6"/>`;
  out += `<path d="M${cx} ${cy - r + 5} A${r - 5} ${r - 5} 0 0 0 ${cx} ${cy + r - 5} Z" fill="${GOLD}" stroke="${INK}" stroke-width="3"/>`;
  out += `<path d="M${cx} ${cy - r + 5} A${r - 5} ${r - 5} 0 0 1 ${cx} ${cy + r - 5} Z" fill="#0e3442" stroke="${INK}" stroke-width="3"/>`;
  out += starShape(cx + r * 0.42, cy, r * 0.3, GOLD, { stroke: INK, strokeWidth: 2 });
  out += `<circle cx="${cx}" cy="${cy}" r="${r * 0.18}" fill="${CREAM}" stroke="${INK}" stroke-width="2.5"/>`;
  out += `</g>`;
  return out;
}

// ---------------------------------------------------------------------------
// Carte couleur standard (+ 7/8 de saison + 0/14 Almanax)
// ---------------------------------------------------------------------------
export function renderColorCard(card, pal, rng, assets = []) {
  const family = card.family;
  const style = FAMILY_STYLES[family] || FAMILY_STYLES.X;
  const isAlmanax = card.variant === 'almanax';
  const isSeason7 = card.variant === 'season7';
  const isSeason8 = card.variant === 'season8';
  const isSeason = isSeason7 || isSeason8;
  const isFourteen = !isAlmanax && !isSeason && Number(card.value) === 14;
  const text = isAlmanax ? '0/14' : String(card.value);
  const frameKind = isAlmanax
    ? 'sun-moon-split'
    : isSeason7
      ? 'single-star-ink-frame'
      : isSeason8
        ? 'double-star-gold-frame'
        : isFourteen
          ? 'family-frame-14'
          : 'family-frame';
  const cy = isAlmanax ? 404 : 430;
  const rad = isAlmanax ? 144 : 176;
  let svg = `<g data-art-family="${family}" data-art-variant="${card.variant}" data-art-frame="${frameKind}" data-art-shape="${style.shape}">`;
  // Cadre coloré épais + motif de forme propre à la famille
  if (isSeason7) {
    svg += boldColorFrame(pal, rng, family, { band: INK, innerLine: pal.bright, mark: GOLD, dashTrim: GOLD });
  } else if (isSeason8) {
    svg += boldColorFrame(pal, rng, family, { band: GOLD, innerLine: INK, mark: INK, extraTrim: INK });
  } else {
    svg += boldColorFrame(pal, rng, family, { extraTrim: isAlmanax || isFourteen ? GOLD : null });
  }
  if (isAlmanax) {
    // Champ coupé en diagonale + soleil / lune
    svg += `<path d="M46 828 L514 366 L514 828 Z" fill="${pal.wash}" opacity=".95"/>`;
    svg += `<path d="M46 828 L514 366" stroke="${GOLD}" stroke-width="6" opacity=".95"/>`;
    svg += sunDisc(432, 238, 44, pal, rng);
    svg += moonCrescent(126, 612, 44);
    svg += `<path d="M66 ${cy - rad - 24} A${rad + 28} ${rad + 28} 0 0 1 494 ${cy - rad - 24}" fill="none" stroke="${GOLD}" stroke-width="8" stroke-linecap="round" opacity=".9"/>`;
    svg += `<path d="M66 ${cy + rad + 24} A${rad + 28} ${rad + 28} 0 0 1 494 ${cy + rad + 24}" fill="none" stroke="${pal.dark}" stroke-width="8" stroke-linecap="round" opacity=".9"/>`;
  } else {
    svg += `<path d="${roughEllipse(280, 208, 214, 66, 10, rng, 16)}" fill="${pal.wash}" opacity=".8"/>`;
    svg += `<path d="${roughEllipse(280, 664, 196, 58, 10, rng, 14)}" fill="${pal.wash}" opacity=".72"/>`;
  }
  // Motif saisonnier en fond derrière le médaillon
  if (isSeason7) {
    svg += `<g opacity=".9">${starShape(280, 430, 232, pal.bright, { stroke: INK, strokeWidth: 6 })}</g>`;
  } else if (isSeason8) {
    svg += `<g opacity=".88">${starShape(212, 430, 192, pal.bright, { stroke: INK, strokeWidth: 5 })}${starShape(348, 430, 192, pal.bright, { stroke: INK, strokeWidth: 5 })}</g>`;
  }
  // Halo coloré autour du médaillon (identité de famille visible même à 64 px)
  svg += `<path d="${roughCircle(280, cy, rad + 24, 3, rng, 28)}" fill="${pal.wash}" stroke="${pal.accent}" stroke-width="9" opacity=".97"/>`;
  svg += medallion(assets[0], 280, cy, rad, pal, rng, {
    ring: pal.bright,
    rim: pal.accent,
    assetScale: isAlmanax ? 0.92 : 0.9,
    innerEmblem: assets[0] ? null : card.emblem,
    watermark: assets[0] ? card.emblem : null,
    lightFill: CREAM,
    darkFill: pal.dark,
  });
  // Grands emblèmes de famille dans deux coins (opposés aux nombres)
  const embR = isAlmanax ? 46 : COLOR_CARD_METRICS.emblemRadius;
  const embTopY = isAlmanax ? 88 : 104;
  svg += emblemBadge(card.emblem, 466, embTopY, embR, pal, { rng, fg: pal.bright, bg: pal.dark, rim: pal.bright });
  svg += emblemBadge(card.emblem, 94, 870 - embTopY, embR, pal, { rng, fg: pal.bright, bg: pal.dark, rim: pal.bright, rotate: true });
  // Grands chiffres de rang (tracés vectoriels, aucun texte)
  if (isAlmanax) {
    const h = 84;
    const w = numberWidth(text) * (h / 100);
    svg += numberAt(text, 28, 28, h, pal.ink, { halo: CREAM, strokeWidth: 14, haloWidth: 20 });
    svg += numberAt(text, 560 - 28 - w, 870 - 28 - h, h, pal.ink, { rotate: true, halo: CREAM, strokeWidth: 14, haloWidth: 20 });
    const bigH = 112;
    const bigW = numberWidth(text) * (bigH / 100);
    svg += `<g data-almanax-value="0/14">${numberAt(text, 280 - bigW / 2, 596, bigH, pal.ink, { halo: CREAM, strokeWidth: 15, haloWidth: 22 })}</g>`;
  } else {
    const h = COLOR_CARD_METRICS.cornerNumberHeight;
    const pad = COLOR_CARD_METRICS.cornerNumberPad;
    const totalW = numberWidth(text) * (h / 100);
    svg += numberAt(text, pad, 34, h, pal.ink, { halo: CREAM, strokeWidth: 14, haloWidth: 20 });
    svg += numberAt(text, 560 - pad - totalW, 870 - 34 - h, h, pal.ink, { rotate: true, halo: CREAM, strokeWidth: 14, haloWidth: 20 });
  }
  // Marqueurs de variante
  if (isSeason7 || isSeason8) {
    svg += starMedallion(280, 92, 44, card.variant, pal, rng);
    svg += seasonSash(card.variant, pal, rng);
  } else if (isAlmanax) {
    svg += sunMoonBadge(330, 86, 34, rng);
  } else if (isFourteen) {
    svg += `<g data-fourteen="true">${emblemBadge('crown', 296, 96, 42, pal, { rng, fg: INK, bg: GOLD, rim: CREAM, accent: CREAM })}</g>`;
  }
  if (card.variant === 'standard') svg += familyPips(family, pal, 280, 742, rng);
  if (card.isExtension) svg += renderLegendaryOverlay(card, pal, rngFor(`legendary:${card.id}`));
  svg += `</g>`;
  return svg;
}

// ---------------------------------------------------------------------------
// Carte pirate (portrait en arche + bannière + sceau)
// ---------------------------------------------------------------------------
function archPath(x, y, w, h, r) {
  // arche : sommet arrondi, base droite
  return `M${x} ${y + h} L${x} ${y + r} C${x} ${y + r * 0.42} ${x + w * 0.24} ${y} ${x + w / 2} ${y} C${x + w * 0.76} ${y} ${x + w} ${y + r * 0.42} ${x + w} ${y + r} L${x + w} ${y + h} Z`;
}
function renderPirateCard(card, pal, rng, assets) {
  const palettes = MAP.palettes;
  const amber = palettes.ocre;
  let svg = cardFrame(pal, rng, { band: amber.bright, border: pal.dark });
  svg += `<path d="${roughEllipse(280, 182, 250, 70, 14, rng, 16)}" fill="${pal.wash}" opacity=".55"/>`;
  svg += `<path d="${roughEllipse(280, 760, 230, 76, 12, rng, 14)}" fill="${pal.wash}" opacity=".42"/>`;
  // arche du portrait
  const arch = archPath(146, 168, 268, 512, 128);
  svg += `<path d="${arch}" fill="${pal.dark}" stroke="${INK}" stroke-width="13"/>`;
  svg += `<path d="${arch}" fill="none" stroke="${pal.bright}" stroke-width="6" transform="translate(0 0)"/>`;
  svg += `<clipPath id="arch"><path d="${arch}"/></clipPath>`;
  svg += `<g clip-path="url(#arch)">`;
  svg += `<rect x="140" y="160" width="280" height="530" fill="#243330"/>`;
  svg += `<circle cx="280" cy="390" r="152" fill="${pal.rim}" opacity=".28"/>`;
  // vagues peintes au bas de l'arche
  svg += `<path d="M130 600 C190 574 230 618 280 598 C330 578 380 620 440 596 L440 690 L130 690 Z" fill="${pal.accent}" opacity=".7"/>`;
  svg += `<path d="M130 626 C200 602 240 640 300 622 C360 604 400 640 440 624" fill="none" stroke="${pal.bright}" stroke-width="6" opacity=".8"/>`;
  if (card.variant === 'mary') {
    // toile d'araignée / fil de la Tisseuse
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / 6;
      svg += `<path d="M280 360 L${n1(280 + Math.cos(a) * 170)} ${n1(360 + Math.sin(a) * 170)}" stroke="${BONE}" stroke-width="2.5" opacity=".38"/>`;
    }
    for (const r of [58, 102, 148]) {
      svg += `<path d="M280 ${360 - r} Q${280 + r} 360 280 ${360 + r} Q${280 - r} 360 280 ${360 - r}" fill="none" stroke="${BONE}" stroke-width="2.5" opacity=".35"/>`;
    }
    svg += `<path d="M170 250 C225 320 320 330 388 268 C412 310 360 388 302 410" fill="none" stroke="${pal.bright}" stroke-width="4" stroke-linecap="round" opacity=".8"/>`;
  }
  if (assets[0]) {
    const boxW = 300;
    const boxH = 414;
    svg += `<image href="${assets[0].uri}" x="${280 - boxW / 2}" y="236" width="${boxW}" height="${boxH}" preserveAspectRatio="xMidYMid meet"/>`;
  }
  svg += `</g>`;
  // cordages autour de l'arche
  svg += `<path d="${arch}" fill="none" stroke="${pal.bright}" stroke-width="3.5" stroke-dasharray="4 12" opacity=".9" transform="translate(0 0)"/>`;
  // bannière haute
  const bannerGlyph = card.variant === 'first-mate' ? 'crown' : card.variant === 'mary' ? 'spider' : 'pirate';
  svg += `<g>
    <path d="M112 118 L128 152 L448 152 L432 118 L410 134 L280 124 L150 134 Z" fill="${pal.bright}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
    <path d="M150 134 L410 134" stroke="${pal.dark}" stroke-width="3" opacity=".4"/>
  </g>`;
  if (bannerGlyph === 'spider') {
    svg += `<g transform="translate(280 138)"><circle cx="0" cy="0" r="10" fill="${pal.dark}"/><circle cx="0" cy="-8" r="5" fill="${pal.dark}"/>`;
    for (let i = -1; i <= 1; i++) {
      svg += `<path d="M${i * 4} -2 L${i * 4 + 14} -8 M${i * 4} 2 L${i * 4 + 14} 8 M${-i * 4} -2 L${-i * 4 - 14} -8 M${-i * 4} 2 L${-i * 4 - 14} 8" stroke="${pal.dark}" stroke-width="2.4" stroke-linecap="round"/>`;
    }
    svg += `</g>`;
  } else if (bannerGlyph === 'crown') {
    svg += emblemGlyphInline('crown', 280, 138, 40, { bright: pal.dark });
  } else {
    svg += emblemGlyphInline('pirate', 280, 138, 44, { bright: pal.dark });
  }
  // coins
  svg += emblemBadge('pirate', 80, 84, 38, pal, { rng, fg: pal.bright });
  svg += emblemBadge('pirate', 480, 84, 38, pal, { rng, fg: pal.bright });
  svg += emblemBadge('wave', 80, 786, 34, pal, { rng, fg: palettes.cauchemar.bright, rotate: true });
  svg += emblemBadge('wave', 480, 786, 34, pal, { rng, fg: palettes.cauchemar.bright, rotate: true });
  // sceau du pouvoir (2e asset local ou emblème original)
  const sealAsset = assets[1];
  if (sealAsset) {
    svg += smallAssetBadge(sealAsset, 280, 742, 56, pal, rng, { ring: pal.bright, rim: pal.dark });
  } else if (card.variant === 'mary') {
    svg += emblemBadge('tentacle', 280, 742, 54, pal, { rng, fg: pal.bright, rim: pal.bright });
  } else {
    svg += emblemBadge('crown', 280, 742, 54, pal, { rng, fg: pal.bright, rim: pal.bright });
  }
  svg += `<path d="M170 742 C206 722 226 762 280 742 C334 722 354 762 390 742" fill="none" stroke="${pal.dark}" stroke-width="4" stroke-linecap="round" opacity=".6"/>`;
  return svg;
}

// ---------------------------------------------------------------------------
// Variantes spéciales originales
// ---------------------------------------------------------------------------
function renderTigerCard(card, pal, rng, assets) {
  const blue = MAP.palettes.cauchemar;
  const amber = MAP.palettes.ocre;
  let svg = cardFrame(pal, rng, { band: amber.bright, border: pal.dark });
  // moitié gauche encre, moitié droite brume bleue
  svg += `<path d="M24 40 C180 24 300 44 318 160 C334 280 250 430 286 560 C310 650 360 760 330 832 L42 832 Z" fill="${pal.dark}" opacity=".94"/>`;
  svg += `<path d="M536 40 C390 30 330 70 326 190 C322 300 420 420 356 560 C310 670 320 770 352 832 L518 832 Z" fill="${blue.wash}" opacity=".9"/>`;
  svg += specks(rng, pal, 24, { dark: true });
  svg += `<path d="M40 70 L110 130 M44 120 L100 168 M520 70 L450 130 M516 120 L460 168" stroke="${amber.bright}" stroke-width="8" stroke-linecap="round"/>`;
  svg += medallion(assets[0], 280, 428, 172, pal, rng, { ring: amber.bright, rim: pal.dark, assetScale: 0.96 });
  svg += emblemBadge('pirate', 86, 86, 38, pal, { rng, fg: amber.bright, rim: amber.bright });
  svg += emblemBadge('wave', 474, 86, 38, pal, { rng, fg: blue.bright, rim: blue.bright });
  svg += emblemBadge('wave', 86, 784, 34, pal, { rng, fg: blue.bright, rim: blue.bright, rotate: true });
  svg += emblemBadge('pirate', 474, 784, 34, pal, { rng, fg: amber.bright, rim: amber.bright, rotate: true });
  // double glyphe pirate / fuite
  svg += emblemBadge('pirate', 220, 712, 46, pal, { rng, fg: amber.bright, rim: amber.bright });
  svg += emblemBadge('wave', 340, 712, 46, pal, { rng, fg: blue.bright, rim: blue.bright });
  svg += `<path d="M280 668 L280 756" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
  return svg;
}

function renderSkullKingCard(card, pal, rng) {
  const amber = MAP.palettes.ocre;
  const emer = MAP.palettes.emeraude;
  const blue = MAP.palettes.cauchemar;
  let svg = cardFrame(pal, rng, { dark: true, panel: '#141a16', border: amber.bright, band: amber.bright });
  // rayons peints (aplats, pas de halo)
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16;
    const r1 = 150, r2 = 250 + (i % 2) * 26;
    const x1 = 280 + Math.cos(a) * r1, y1 = 420 + Math.sin(a) * r1;
    const x2 = 280 + Math.cos(a) * r2, y2 = 420 + Math.sin(a) * r2;
    svg += `<path d="M${n1(x1)} ${n1(y1)} L${n1(x2)} ${n1(y2)}" stroke="${i % 2 ? amber.bright : blue.bright}" stroke-width="7" stroke-linecap="round" opacity="${i % 2 ? 0.55 : 0.35}"/>`;
  }
  // os croisés
  svg += `<g stroke="${INK}" stroke-width="9" fill="${BONE}" stroke-linejoin="round">
    <path d="M128 622 L432 286 L448 306 L144 642 Z" fill="${BONE}"/>
    <path d="M432 622 L128 286 L112 306 L416 642 Z" fill="${BONE}"/>
  </g>`;
  for (const [x, y] of [[128, 622], [432, 286], [432, 622], [128, 286]]) {
    svg += `<circle cx="${x}" cy="${y}" r="26" fill="${BONE}" stroke="${INK}" stroke-width="8"/>`;
    svg += `<circle cx="${x - 9}" cy="${y - 8}" r="9" fill="${BONE}" stroke="${INK}" stroke-width="5"/>`;
    svg += `<circle cx="${x + 10}" cy="${y + 9}" r="9" fill="${BONE}" stroke="${INK}" stroke-width="5"/>`;
  }
  // crâne
  svg += `<path d="M176 420 C176 336 220 292 280 292 C340 292 384 336 384 420 C384 468 360 494 332 510 L332 548 C332 570 306 582 280 582 C254 582 228 570 228 548 L228 510 C200 494 176 468 176 420 Z" fill="${BONE}" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>`;
  // tempes / pommettes
  svg += `<path d="M176 434 C166 456 172 478 196 492 M384 434 C394 456 388 478 364 492" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
  // orbites
  svg += `<path d="M208 414 C220 386 262 388 270 416 C276 440 252 464 230 456 C212 450 202 432 208 414 Z" fill="${INK}"/>`;
  svg += `<path d="M352 414 C340 386 298 388 290 416 C284 440 308 464 330 456 C348 450 358 432 352 414 Z" fill="${INK}"/>`;
  svg += `<circle cx="238" cy="424" r="8" fill="${amber.bright}"/><circle cx="322" cy="424" r="8" fill="${amber.bright}"/>`;
  // nez + dents
  svg += `<path d="M280 448 L262 482 L280 476 L298 482 Z" fill="${INK}"/>`;
  svg += `<path d="M246 526 L246 566 M266 528 L266 574 M286 528 L286 574 M306 526 L306 566" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
  svg += `<path d="M220 530 C250 548 310 548 340 530" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
  svg += `<path d="M204 372 L222 392 L210 402 M356 372 L338 392 L350 402" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`;
  // couronne
  svg += `<g>
    <path d="M186 322 L166 230 L226 274 L280 206 L334 274 L394 230 L374 322 Z" fill="${amber.bright}" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>
    <rect x="184" y="312" width="192" height="38" rx="8" fill="${amber.accent}" stroke="${INK}" stroke-width="8"/>
    <circle cx="280" cy="210" r="13" fill="${blue.bright}" stroke="${INK}" stroke-width="6"/>
    <circle cx="176" cy="234" r="10" fill="${emer.bright}" stroke="${INK}" stroke-width="5"/>
    <circle cx="384" cy="234" r="10" fill="${blue.bright}" stroke="${INK}" stroke-width="5"/>
    <circle cx="226" cy="330" r="9" fill="${blue.bright}" stroke="${INK}" stroke-width="4"/>
    <circle cx="280" cy="330" r="10" fill="${emer.bright}" stroke="${INK}" stroke-width="4"/>
    <circle cx="334" cy="330" r="9" fill="${amber.bright}" stroke="${INK}" stroke-width="4"/>
  </g>`;
  // coins & ornements
  svg += emblemBadge('crown', 80, 82, 38, pal, { rng, fg: amber.bright, rim: amber.bright, bg: '#131815' });
  svg += emblemBadge('crown', 480, 82, 38, pal, { rng, fg: amber.bright, rim: amber.bright, bg: '#131815' });
  svg += emblemBadge('crown', 80, 788, 38, pal, { rng, fg: amber.bright, rim: amber.bright, bg: '#131815', rotate: true });
  svg += emblemBadge('crown', 480, 788, 38, pal, { rng, fg: amber.bright, rim: amber.bright, bg: '#131815', rotate: true });
  // vague basse
  svg += `<path d="M54 742 C130 712 190 762 280 734 C370 706 430 756 506 726" fill="none" stroke="${blue.bright}" stroke-width="7" stroke-linecap="round" opacity=".7"/>`;
  svg += `<path d="M54 764 C130 734 190 784 280 756 C370 728 430 778 506 748" fill="none" stroke="${amber.bright}" stroke-width="4" stroke-linecap="round" opacity=".5"/>`;
  return svg;
}

function mermaidSilhouette(variant, pal) {
  // Silhouette originale peinte (aucun artwork Ankama), deux déclinaisons distinctes.
  const hair = variant === 1 ? pal.bright : '#eceedf';
  const tail = variant === 1 ? pal.accent : pal.rim;
  const tailFin = variant === 1 ? pal.rim : pal.bright;
  const flip = variant === 1 ? 1 : -1;
  const cx = 280;
  const wrap = (inner) => `<g transform="translate(${cx} 0) scale(${flip} 1) translate(${-cx} 0)">${inner}</g>`;
  let s = '';
  // chevelure
  s += `<path d="M268 318 C232 322 206 352 214 392 C222 430 246 436 252 468 C228 452 200 472 210 512 C186 490 178 446 194 406 C206 366 225 330 268 318 Z" fill="${hair}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
  s += `<path d="M244 350 C226 382 232 414 250 440" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round" opacity=".55"/>`;
  // tête + buste
  s += `<circle cx="292" cy="336" r="34" fill="${CREAM}" stroke="${INK}" stroke-width="6"/>`;
  s += `<path d="M262 330 C270 296 316 292 326 326 C310 320 292 320 276 334 Z" fill="${hair}" stroke="${INK}" stroke-width="5"/>`;
  s += `<path d="M282 350 C278 380 268 398 266 420 C286 440 312 440 326 420 C322 392 312 370 306 350 Z" fill="${CREAM}" stroke="${INK}" stroke-width="6"/>`;
  s += `<circle cx="278" cy="340" r="3.4" fill="${INK}"/>`;
  s += `<path d="M270 354 C274 358 280 358 284 354" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
  // bras
  s += `<path d="M310 384 C338 366 362 350 384 328 C394 336 392 352 380 362 C356 382 336 398 316 408 Z" fill="${CREAM}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
  // coquillage tenu
  s += `<path d="M380 316 C398 300 420 306 424 326 C412 334 396 336 382 330 Z" fill="${pal.bright}" stroke="${INK}" stroke-width="5"/>`;
  // queue en S
  s += `<path d="M266 420 C250 470 302 492 296 542 C290 594 224 614 214 668 C254 688 320 686 354 652 C320 664 282 658 264 632 C246 602 298 574 326 538 C354 502 340 452 326 420 Z" fill="${tail}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>`;
  // nageoire caudale
  s += `<path d="M214 668 C180 654 150 668 132 702 C166 706 190 700 214 686 C224 714 246 732 282 738 C262 704 242 684 214 668 Z" fill="${tailFin}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
  // écailles
  for (const [x, y] of [[290, 470], [300, 506], [288, 544], [264, 586], [242, 628]]) {
    s += `<path d="M${x - 8} ${y} Q${x} ${y + 10} ${x + 8} ${y}" fill="none" stroke="${CREAM}" stroke-width="3" stroke-linecap="round" opacity=".7"/>`;
  }
  if (variant === 2) {
    // couronne de coquillages + voile
    s += `<path d="M258 312 L270 286 L282 304 L294 280 L306 304 L318 288 L326 316 Z" fill="${pal.bright}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`;
    s += `<path d="M270 372 C250 398 250 430 268 452 M240 420 C222 448 228 486 248 508" fill="none" stroke="${pal.wash}" stroke-width="6" stroke-linecap="round" opacity=".8"/>`;
  }
  return wrap(s);
}

function renderMermaidCard(card, pal, rng) {
  const variant = card.id.endsWith('_2') ? 2 : 1;
  const deep = '#0b2f3a';
  let svg = cardFrame(pal, rng, { dark: true, panel: '#0f3a46', border: pal.bright, band: pal.bright });
  // lune / astre peint
  svg += `<circle cx="404" cy="244" r="58" fill="${pal.bright}" stroke="${INK}" stroke-width="6"/>`;
  svg += `<path d="M404 186 A58 58 0 0 1 404 302 A42 58 0 0 0 404 186 Z" fill="${pal.bright}" opacity=".9"/>`;
  // porthole
  svg += `<path d="${roughCircle(280, 438, 204, 3, rng, 28)}" fill="${pal.dark}" stroke="${INK}" stroke-width="10"/>`;
  svg += `<path d="${roughCircle(280, 438, 190, 2.5, rng, 26)}" fill="${pal.wash}" stroke="${pal.bright}" stroke-width="9"/>`;
  svg += `<clipPath id="porthole"><path d="${roughCircle(280, 438, 178, 1.5, rng, 26)}"/></clipPath>`;
  svg += `<g clip-path="url(#porthole)">`;
  svg += `<rect x="100" y="256" width="360" height="368" fill="${pal.wash}"/>`;
  svg += `<circle cx="280" cy="438" r="170" fill="#c2e2ea" opacity=".55"/>`;
  svg += `<path d="M100 620 C160 586 210 632 280 606 C350 580 400 626 460 596 L460 640 L100 640 Z" fill="${deep}" opacity=".75"/>`;
  svg += mermaidSilhouette(variant, pal);
  svg += `<path d="M108 612 C166 590 216 628 280 606 C344 584 394 624 452 602" fill="none" stroke="${pal.bright}" stroke-width="7" opacity=".8"/>`;
  // bulles
  for (const [x, y, r] of [[170, 340, 10], [196, 304, 6], [392, 380, 12], [366, 330, 5], [158, 520, 7], [406, 536, 8]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${CREAM}" stroke-width="3" opacity=".6"/>`;
  }
  svg += `</g>`;
  svg += `<path d="${roughCircle(280, 438, 190, 2.5, rng, 26)}" fill="none" stroke="${pal.bright}" stroke-width="9"/>`;
  // rivets du hublot
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI * 2 * i) / 12;
    svg += `<circle cx="${n1(280 + Math.cos(a) * 204)}" cy="${n1(438 + Math.sin(a) * 204)}" r="6" fill="${pal.bright}" stroke="${INK}" stroke-width="3"/>`;
  }
  svg += emblemBadge('wave', 80, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('wave', 480, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('wave', 80, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  svg += emblemBadge('wave', 480, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  // rang de la sirène : un ou deux coquillages
  for (let i = 0; i < variant; i++) {
    const x = 280 + (variant === 1 ? 0 : (i - 0.5) * 44);
    svg += `<path d="M${x - 18} 720 C${x - 22} 692 ${x + 22} 692 ${x + 18} 720 C${x + 10} 734 ${x - 10} 734 ${x - 18} 720 Z" fill="${pal.bright}" stroke="${INK}" stroke-width="4"/>`;
    svg += `<path d="M${x - 8} 710 L${x} 730 M${x + 8} 710 L${x} 730" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
  }
  svg += `<path d="M90 754 C160 730 220 770 280 748 C340 726 400 766 470 742" fill="none" stroke="${pal.bright}" stroke-width="4" stroke-linecap="round" opacity=".6"/>`;
  return svg;
}

function renderEscapeCard(card, pal, rng, assets) {
  const idx = card.variantIndex || 1;
  const deep = MAP.palettes.abysses;
  let svg = cardFrame(pal, rng, { band: pal.accent, border: deep.bright });
  // vagues peintes plein cadre, motif propre à chaque repli
  svg += `<path d="M-10 160 C90 100 170 190 270 140 C370 90 460 170 570 120 L570 250 C470 300 380 220 280 270 C180 320 80 240 -10 290 Z" fill="${pal.wash}" opacity=".85"/>`;
  svg += `<path d="M-10 300 C100 244 190 326 290 282 C390 238 470 316 570 274 L570 380 C470 420 380 350 286 392 C190 436 100 364 -10 408 Z" fill="${pal.dark}" opacity=".16"/>`;
  svg += `<path d="M-10 160 C90 100 170 190 270 140 C370 90 460 170 570 120" fill="none" stroke="${deep.accent}" stroke-width="5" opacity=".45"/>`;
  svg += `<path d="M-10 300 C100 244 190 326 290 282 C390 238 470 316 570 274" fill="none" stroke="${deep.accent}" stroke-width="4" stroke-dasharray="18 14" opacity=".38"/>`;
  const waves = [
    `M-10 620 C80 520 180 560 240 640 C300 720 400 740 570 620 L570 870 L-10 870 Z`,
    `M-10 660 C100 600 150 500 250 520 C350 540 360 660 470 640 C520 630 550 600 570 580 L570 870 L-10 870 Z`,
    `M-10 590 C90 660 170 540 280 590 C390 640 460 520 570 580 L570 870 L-10 870 Z`,
    `M-10 640 C120 580 230 680 350 620 C430 580 510 620 570 600 L570 870 L-10 870 Z`,
    `M-10 600 C90 540 180 650 290 600 C400 550 480 660 570 600 L570 870 L-10 870 Z`,
  ];
  svg += `<path d="${waves[idx - 1]}" fill="${deep.accent}" opacity=".8"/>`;
  svg += `<path d="${waves[idx - 1]}" fill="none" stroke="${deep.dark}" stroke-width="8" opacity=".6"/>`;
  // crêtes / envol
  svg += `<path d="M40 560 C120 480 200 500 260 560 C190 540 130 560 74 612 Z" fill="${pal.bright}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
  svg += `<path d="M300 540 C370 470 460 460 530 510 C450 500 390 526 340 580 Z" fill="${CREAM}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
  // motif distinct par repli
  if (idx === 2) {
    for (let i = 0; i < 4; i++) svg += `<path d="M${90 + i * 30} ${420 + i * 14} L${160 + i * 30} ${384 + i * 14}" stroke="${deep.accent}" stroke-width="7" stroke-linecap="round" stroke-dasharray="14 12"/>`;
  } else if (idx === 3) {
    svg += `<path d="M120 420 C160 370 230 380 236 432 C240 470 200 484 188 458 C178 436 204 424 216 440" fill="none" stroke="${deep.accent}" stroke-width="8" stroke-linecap="round"/>`;
    svg += `<path d="M360 372 C410 342 460 366 462 412" fill="none" stroke="${deep.accent}" stroke-width="7" stroke-linecap="round" stroke-dasharray="12 10"/>`;
  } else if (idx === 4) {
    for (let i = 0; i < 4; i++) svg += `<path d="M${60} ${330 + i * 48} C${180} ${310 + i * 48} ${360} ${350 + i * 48} ${510} ${326 + i * 48}" fill="none" stroke="${CREAM}" stroke-width="12" stroke-linecap="round" opacity="${0.5 - i * 0.07}"/>`;
  } else if (idx === 5) {
    for (let i = 0; i < 4; i++) svg += `<path d="M${420 + i * 22} ${380 + i * 42} L${370 + i * 22} ${420 + i * 42} L${420 + i * 22} ${460 + i * 42}" fill="none" stroke="${deep.accent}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity="${0.9 - i * 0.16}"/>`;
  } else {
    svg += `<circle cx="150" cy="352" r="18" fill="${pal.bright}" stroke="${INK}" stroke-width="4"/><circle cx="190" cy="384" r="9" fill="${pal.bright}" stroke="${INK}" stroke-width="3"/><circle cx="122" cy="400" r="7" fill="${pal.bright}" stroke="${INK}" stroke-width="3"/>`;
  }
  // écume et lignes de vent (motif peint)
  for (let i = 0; i < 5; i++) {
    const fx = 84 + i * 76 + (idx % 3) * 14;
    const fy = 374 + ((i * 37 + idx * 29) % 120);
    svg += `<path d="M${fx} ${fy} q14 -12 28 0 q12 10 24 -2" fill="none" stroke="${CREAM}" stroke-width="4" stroke-linecap="round" opacity=".65"/>`;
  }
  svg += `<path d="M70 214 C126 184 168 226 220 202 C258 186 286 202 306 216" fill="none" stroke="${pal.dark}" stroke-width="5" stroke-linecap="round" opacity=".4"/>`;
  svg += `<path d="M330 178 C380 154 430 190 492 164" fill="none" stroke="${pal.dark}" stroke-width="4" stroke-linecap="round" opacity=".35"/>`;
  // sceau central : asset local dans médaillon
  svg += smallAssetBadge(assets[0], 280, 512, 98, pal, rng, { ring: deep.bright, rim: pal.dark });
  // coins
  svg += emblemBadge('wave', 80, 82, 38, pal, { rng, fg: deep.bright, rim: deep.bright, bg: pal.dark });
  svg += emblemBadge('wave', 480, 82, 38, pal, { rng, fg: deep.bright, rim: deep.bright, bg: pal.dark });
  svg += emblemBadge('wave', 80, 788, 34, pal, { rng, fg: deep.bright, rim: deep.bright, bg: pal.dark, rotate: true });
  svg += emblemBadge('wave', 480, 788, 34, pal, { rng, fg: deep.bright, rim: deep.bright, bg: pal.dark, rotate: true });
  // pips de repli (1 à 5)
  for (let i = 0; i < idx; i++) {
    svg += `<circle cx="${280 + (i - (idx - 1) / 2) * 26}" cy="660" r="7" fill="${pal.dark}" stroke="${CREAM}" stroke-width="2.5"/>`;
  }
  return svg;
}

function renderKrakenCard(card, pal, rng) {
  const deep = '#06212a';
  let svg = cardFrame(pal, rng, { dark: true, panel: deep, border: pal.bright, band: pal.bright });
  // vagues de fond
  svg += `<path d="M24 132 C120 84 220 150 300 110 C390 66 470 130 536 96 L536 170 C440 208 360 156 280 190 C190 228 110 176 24 210 Z" fill="${pal.accent}" opacity=".65"/>`;
  svg += `<path d="M24 680 C120 640 200 700 290 666 C390 630 460 692 536 660 L536 838 L24 838 Z" fill="${pal.dark}" opacity=".9"/>`;
  // tentacules (8)
  const tentacles = [
    [280, 420, -2.5, 250], [280, 420, -1.9, 235], [280, 420, -1.25, 245], [280, 420, -0.62, 250],
    [280, 420, 0.05, 240], [280, 420, 0.66, 252], [280, 420, 1.3, 242], [280, 420, 1.95, 248],
  ];
  for (let i = 0; i < tentacles.length; i++) {
    const [x, y, a, len] = tentacles[i];
    const ex = x + Math.cos(a) * len;
    const ey = y + Math.sin(a) * len;
    const cx1 = x + Math.cos(a + 0.55) * len * 0.55;
    const cy1 = y + Math.sin(a + 0.55) * len * 0.55;
    const cx2 = x + Math.cos(a - 0.35) * len * 0.85;
    const cy2 = y + Math.sin(a - 0.35) * len * 0.85;
    const col = i % 2 ? pal.rim : pal.accent;
    svg += `<path d="M${x} ${y} C${n1(cx1)} ${n1(cy1)} ${n1(cx2)} ${n1(cy2)} ${n1(ex)} ${n1(ey)}" fill="none" stroke="${INK}" stroke-width="34" stroke-linecap="round"/>`;
    svg += `<path d="M${x} ${y} C${n1(cx1)} ${n1(cy1)} ${n1(cx2)} ${n1(cy2)} ${n1(ex)} ${n1(ey)}" fill="none" stroke="${col}" stroke-width="24" stroke-linecap="round"/>`;
    // ventouses
    for (const t of [0.45, 0.7, 0.9]) {
      const u = 1 - t;
      const px = u * u * u * x + 3 * u * u * t * cx1 + 3 * u * t * t * cx2 + t * t * t * ex;
      const py = u * u * u * y + 3 * u * u * t * cy1 + 3 * u * t * t * cy2 + t * t * t * ey;
      svg += `<circle cx="${n1(px)}" cy="${n1(py)}" r="5.5" fill="${pal.wash}" stroke="${INK}" stroke-width="2.5"/>`;
    }
  }
  // manteau / tête
  svg += `<path d="M280 246 C342 246 386 300 386 374 C386 430 350 476 280 486 C210 476 174 430 174 374 C174 300 218 246 280 246 Z" fill="${pal.rim}" stroke="${INK}" stroke-width="10"/>`;
  svg += `<path d="M204 300 C236 268 324 268 356 300 C332 286 228 286 204 300 Z" fill="${pal.bright}" stroke="${INK}" stroke-width="5"/>`;
  // yeux
  svg += `<path d="M212 388 C226 356 262 356 272 388 C258 410 226 410 212 388 Z" fill="${CREAM}" stroke="${INK}" stroke-width="7"/>`;
  svg += `<path d="M348 388 C334 356 298 356 288 388 C302 410 334 410 348 388 Z" fill="${CREAM}" stroke="${INK}" stroke-width="7"/>`;
  svg += `<ellipse cx="244" cy="386" rx="9" ry="15" fill="${INK}"/><ellipse cx="316" cy="386" rx="9" ry="15" fill="${INK}"/>`;
  svg += `<path d="M250 430 C266 442 294 442 310 430" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
  // bulles
  for (const [x, y, r] of [[130, 260, 10], [160, 214, 6], [420, 246, 12], [446, 300, 7], [110, 340, 8], [462, 390, 6]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${pal.bright}" stroke-width="3.5" opacity=".7"/>`;
  }
  svg += emblemBadge('tentacle', 80, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('tentacle', 480, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('tentacle', 80, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  svg += emblemBadge('tentacle', 480, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  return svg;
}

function renderWhaleCard(card, pal, rng) {
  const deep = '#0b2f3a';
  let svg = cardFrame(pal, rng, { dark: true, panel: '#0d3b4c', border: pal.bright, band: BONE });
  // mer et écume
  svg += `<path d="M24 190 C120 152 200 204 290 172 C390 136 460 190 536 160 L536 238 C450 268 370 222 280 252 C190 282 110 236 24 266 Z" fill="${pal.accent}" opacity=".7"/>`;
  svg += `<path d="M24 640 C130 592 220 656 320 620 C420 584 480 648 536 620 L536 838 L24 838 Z" fill="${deep}" opacity=".85"/>`;
  // baleine blanche originale
  svg += `<path d="M92 452 C116 366 190 318 292 324 C376 328 432 370 452 420 C470 394 502 386 524 402 C520 430 502 448 474 454 C490 480 470 512 438 520 C400 548 322 548 252 528 C196 512 146 500 112 476 C104 468 94 462 92 452 Z" fill="${BONE}" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>`;
  svg += `<path d="M92 452 C96 468 112 486 136 498 C124 468 120 438 128 408 C110 424 96 438 92 452 Z" fill="${pal.bright}" stroke="${INK}" stroke-width="6"/>`;
  // queue
  svg += `<path d="M452 420 C490 380 520 360 540 320 C512 326 492 344 474 366 C468 330 450 300 424 284 C430 322 436 356 452 420 Z" fill="${BONE}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
  // œil + bouche + rainures
  svg += `<circle cx="184" cy="430" r="10" fill="${INK}"/><circle cx="181" cy="427" r="3" fill="${CREAM}"/>`;
  svg += `<path d="M104 466 C150 486 210 494 280 490" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`;
  for (let i = 0; i < 4; i++) {
    svg += `<path d="M${152 + i * 24} ${500 + i * 4} C${210 + i * 24} ${526 + i * 4} ${290 + i * 20} ${530 + i * 2} ${352 + i * 10} ${512}" fill="none" stroke="${pal.dark}" stroke-width="4" stroke-linecap="round" opacity=".55"/>`;
  }
  // jet d'eau
  svg += `<path d="M248 326 C240 282 214 256 190 244 M248 326 C254 280 280 250 308 236 M248 326 C244 276 244 240 244 214" fill="none" stroke="${pal.bright}" stroke-width="9" stroke-linecap="round"/>`;
  for (const [x, y, r] of [[182, 232, 9], [310, 226, 8], [244, 200, 10], [150, 272, 6], [340, 264, 6]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${pal.bright}" stroke="${INK}" stroke-width="3"/>`;
  }
  // vagues bas
  svg += `<path d="M60 640 C130 612 190 656 260 632 C330 608 390 652 500 620" fill="none" stroke="${pal.bright}" stroke-width="8" stroke-linecap="round" opacity=".85"/>`;
  svg += `<path d="M90 676 C160 650 220 690 290 668 C360 646 420 686 470 662" fill="none" stroke="${CREAM}" stroke-width="4" stroke-linecap="round" opacity=".8"/>`;
  svg += emblemBadge('wave', 80, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('wave', 480, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('wave', 80, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  svg += emblemBadge('wave', 480, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  return svg;
}

function renderLootCard(card, pal, rng, assets) {
  const amber = MAP.palettes.ocre;
  const idx = card.variantIndex || 1;
  let svg = cardFrame(pal, rng, { band: amber.bright, border: pal.dark });
  svg += `<path d="${roughEllipse(280, 190, 240, 80, 14, rng, 16)}" fill="${pal.wash}" opacity=".6"/>`;
  svg += `<path d="${roughEllipse(280, 700, 220, 76, 12, rng, 14)}" fill="${pal.wash}" opacity=".5"/>`;
  if (idx === 1) {
    // coffre ouvert original
    svg += `<path d="M138 470 C138 380 200 330 280 330 C360 330 422 380 422 470 L422 500 L138 500 Z" fill="${amber.accent}" stroke="${INK}" stroke-width="9"/>`;
    svg += `<path d="M160 470 C160 402 212 362 280 362 C348 362 400 402 400 470 Z" fill="${pal.dark}" stroke="${INK}" stroke-width="6"/>`;
    // pièces
    for (const [x, y, r] of [[210, 470, 24], [258, 458, 26], [312, 464, 24], [362, 478, 22], [286, 492, 20]]) {
      svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${amber.bright}" stroke="${INK}" stroke-width="5"/>`;
      svg += `<circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="none" stroke="${amber.dark}" stroke-width="3" opacity=".6"/>`;
    }
    svg += `<rect x="126" y="486" width="308" height="150" rx="14" fill="${pal.accent}" stroke="${INK}" stroke-width="9"/>`;
    svg += `<path d="M126 530 L434 530" stroke="${INK}" stroke-width="5" opacity=".6"/>`;
    svg += `<rect x="210" y="500" width="140" height="70" rx="8" fill="${amber.bright}" stroke="${INK}" stroke-width="6"/>`;
    svg += `<circle cx="280" cy="536" r="14" fill="${INK}"/>`;
    svg += `<path d="M180 490 L180 630 M380 490 L380 630" stroke="${INK}" stroke-width="6" opacity=".5"/>`;
  } else {
    // bourse / butin original
    svg += `<path d="M196 540 C160 470 190 404 280 392 C370 404 400 470 364 540 C354 562 338 574 336 604 L336 628 C310 648 250 648 224 628 L224 604 C222 574 206 562 196 540 Z" fill="${pal.accent}" stroke="${INK}" stroke-width="9" stroke-linejoin="round"/>`;
    svg += `<path d="M226 404 C244 372 260 350 280 338 C300 350 316 372 334 404 C306 422 254 422 226 404 Z" fill="${amber.bright}" stroke="${INK}" stroke-width="8"/>`;
    svg += `<path d="M232 406 C254 426 306 426 328 406" fill="none" stroke="${amber.dark}" stroke-width="10" stroke-linecap="round"/>`;
    svg += `<path d="M250 436 C242 486 246 540 258 616" fill="none" stroke="${amber.dark}" stroke-width="5" opacity=".55"/>`;
    for (const [x, y, r] of [[150, 620, 28], [410, 606, 30], [180, 546, 20], [392, 536, 22], [286, 660, 24]]) {
      svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${amber.bright}" stroke="${INK}" stroke-width="6"/>`;
      svg += `<path d="M${x} ${y - r * 0.55} L${x} ${y + r * 0.55} M${x - r * 0.5} ${y} L${x + r * 0.5} ${y}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`;
    }
  }
  svg += smallAssetBadge(assets[0], 280, 736, 54, pal, rng, { ring: pal.bright, rim: pal.dark });
  svg += emblemBadge('coffre', 80, 82, 38, pal, { rng, fg: amber.bright, rim: amber.bright, bg: pal.dark });
  svg += emblemBadge('coffre', 480, 82, 38, pal, { rng, fg: amber.bright, rim: amber.bright, bg: pal.dark });
  svg += emblemBadge('coffre', 80, 788, 34, pal, { rng, fg: amber.bright, rim: amber.bright, bg: pal.dark, rotate: true });
  svg += emblemBadge('coffre', 480, 788, 34, pal, { rng, fg: amber.bright, rim: amber.bright, bg: pal.dark, rotate: true });
  return svg;
}

function renderWild15Card(card, pal, rng) {
  const g = MAP.palettes.emeraude, y = MAP.palettes.ocre, b = MAP.palettes.cauchemar;
  let svg = cardFrame(pal, rng, { band: GOLD, border: pal.dark });
  // trois bandes peintes (les 3 couleurs autorisées du joker)
  svg += `<path d="M24 24 L230 24 L150 846 L24 846 Z" fill="${g.wash}" opacity=".9"/>`;
  svg += `<path d="M230 24 L350 24 L300 846 L150 846 Z" fill="${y.wash}" opacity=".9"/>`;
  svg += `<path d="M350 24 L536 24 L536 846 L300 846 Z" fill="${b.wash}" opacity=".9"/>`;
  svg += specks(rng, pal, 26);
  // lune et étoiles (marqueur du 15 joker des Songes)
  svg += `<g data-wild-moon="true">`;
  svg += `<path d="${roughCircle(280, 164, 50, 2.2, rng, 20)}" fill="${pal.dark}" stroke="${INK}" stroke-width="6"/>`;
  svg += `<path d="${roughCircle(280, 164, 42, 1.6, rng, 18)}" fill="none" stroke="${GOLD}" stroke-width="4"/>`;
  svg += `<circle cx="272" cy="164" r="25" fill="${GOLD}" stroke="${INK}" stroke-width="4"/>`;
  svg += `<circle cx="284" cy="158" r="21" fill="${pal.dark}"/>`;
  svg += starShape(304, 176, 11, CREAM, { stroke: INK, strokeWidth: 3 });
  svg += starShape(186, 158, 18, CREAM, { stroke: INK, strokeWidth: 4 });
  svg += starShape(386, 148, 22, CREAM, { stroke: INK, strokeWidth: 4 });
  svg += starShape(412, 208, 12, GOLD, { stroke: INK, strokeWidth: 3 });
  svg += `<circle cx="152" cy="214" r="6" fill="${CREAM}" stroke="${INK}" stroke-width="3"/>`;
  svg += `</g>`;
  // disque central
  svg += `<path d="${roughCircle(280, 436, 196, 3, rng, 28)}" fill="${CREAM}" stroke="${INK}" stroke-width="9"/>`;
  svg += `<path d="${roughCircle(280, 436, 180, 2.5, rng, 26)}" fill="none" stroke="${pal.bright}" stroke-width="8"/>`;
  // grand 15 central
  svg += numberAt('15', 196, 334, 146, pal.ink, { halo: CREAM, strokeWidth: 13, haloWidth: 20 });
  // éventail de 3 plumes colorées
  const feathers = [
    [g, 'M280 646 C214 620 176 562 170 494 C206 516 242 568 280 630 Z'],
    [y, 'M280 640 C258 582 250 512 280 438 C310 512 302 582 280 640 Z'],
    [b, 'M280 646 C346 620 384 562 390 494 C354 516 318 568 280 630 Z'],
  ];
  for (const [p, d] of feathers) {
    svg += `<path d="${d}" fill="${p.bright}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
    svg += `<path d="M280 632 L280 498" stroke="${INK}" stroke-width="3.5" opacity=".5"/>`;
  }
  // pavillon noir barré (jamais noir)
  svg += emblemBadge('pavillon', 470, 756, 36, pal, { rng, fg: pal.dark, bg: pal.wash, rim: pal.rim });
  svg += `<path d="M448 734 L492 778" stroke="${y.accent}" stroke-width="7" stroke-linecap="round"/>`;
  svg += cornerNumbers('15', y, { height: 108, pad: 32, topY: 32, bottomY: 870 - 32 - 108, color: y.ink, halo: CREAM, strokeWidth: 14, haloWidth: 20 });
  // accents colorés dans les coins
  svg += emblemBadge('plume', 470, 88, 40, pal, { rng, fg: g.accent, bg: g.paper, rim: g.rim });
  svg += emblemBadge('carte', 90, 782, 40, pal, { rng, fg: b.accent, bg: b.paper, rim: b.rim, rotate: true });
  // badge 15 central bas
  svg += `<path d="${roughRect(196, 684, 168, 48, 12, 1.8, rng, 40)}" fill="${pal.dark}" stroke="${INK}" stroke-width="5"/>`;
  svg += `<circle cx="228" cy="708" r="10" fill="${g.bright}"/><circle cx="280" cy="708" r="10" fill="${y.bright}"/><circle cx="332" cy="708" r="10" fill="${b.bright}"/>`;
  return svg;
}

function renderStingrayCard(card, pal, rng) {
  const deep = '#06212a';
  let svg = cardFrame(pal, rng, { dark: true, panel: deep, border: pal.bright, band: pal.bright });
  svg += `<path d="M24 660 C120 610 210 674 310 636 C400 602 470 662 536 632 L536 838 L24 838 Z" fill="${pal.dark}" opacity=".9"/>`;
  // raie tachetée originale
  svg += `<g>
    <path d="M280 220 C340 282 430 350 486 430 C424 452 360 478 300 520 C286 528 274 528 260 520 C200 478 136 452 74 430 C130 350 220 282 280 220 Z" fill="${pal.rim}" stroke="${INK}" stroke-width="10" stroke-linejoin="round"/>
    <path d="M280 252 C330 308 398 364 440 420 C390 438 338 458 288 490 C276 496 268 492 260 484 C218 456 174 440 120 420 C162 364 230 308 280 252 Z" fill="${pal.bright}" opacity=".55"/>
    <path d="M292 504 C318 548 326 608 300 676 C330 652 350 616 350 576 C350 542 336 516 318 496 Z" fill="${pal.rim}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
  </g>`;
  // taches
  for (const [x, y, r] of [[210, 342, 11], [254, 300, 8], [310, 320, 12], [356, 366, 9], [182, 398, 9], [262, 376, 13], [324, 406, 10], [392, 414, 8], [222, 444, 10], [290, 440, 7], [344, 456, 9], [150, 438, 7]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${CREAM}" stroke="${INK}" stroke-width="3" opacity=".92"/>`;
  }
  svg += `<circle cx="248" cy="284" r="7" fill="${INK}"/><circle cx="312" cy="284" r="7" fill="${INK}"/>`;
  svg += `<path d="M262 296 C274 304 286 304 298 296" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
  // vagues / bulles
  svg += `<path d="M70 624 C140 596 200 640 270 616 C340 592 400 636 490 606" fill="none" stroke="${pal.bright}" stroke-width="8" stroke-linecap="round" opacity=".8"/>`;
  for (const [x, y, r] of [[130, 260, 10], [160, 214, 6], [430, 270, 9], [454, 320, 6], [120, 566, 8], [448, 566, 9]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${pal.bright}" stroke-width="3.5" opacity=".7"/>`;
  }
  svg += emblemBadge('wave', 80, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('wave', 480, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('wave', 80, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  svg += emblemBadge('wave', 480, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  return svg;
}

function renderWalkPlankCard(card, pal, rng, assets) {
  const amber = MAP.palettes.ocre;
  let svg = cardFrame(pal, rng, { band: pal.accent, border: pal.dark });
  svg += `<path d="M24 170 C120 124 210 184 300 148 C390 112 470 170 536 134 L536 216 C450 250 370 196 280 232 C190 268 110 214 24 250 Z" fill="${pal.wash}" opacity=".9"/>`;
  // planche originale inclinée au-dessus des flots
  svg += `<g transform="rotate(-13 280 470)">
    <rect x="70" y="404" width="420" height="118" rx="12" fill="${amber.accent}" stroke="${INK}" stroke-width="9"/>
    <path d="M92 436 L468 436 M80 464 L480 464 M96 492 L464 492" stroke="${amber.dark}" stroke-width="4" opacity=".5"/>
    <path d="M120 404 L120 522 M220 404 L220 522 M340 404 L340 522 M440 404 L440 522" stroke="${INK}" stroke-width="4" opacity=".35"/>
    <circle cx="96" cy="430" r="6" fill="${CREAM}" stroke="${INK}" stroke-width="3"/>
    <circle cx="464" cy="494" r="6" fill="${CREAM}" stroke="${INK}" stroke-width="3"/>
  </g>`;
  // image locale de planche dans un sceau central
  svg += smallAssetBadge(assets[0], 280, 466, 74, pal, rng, { ring: pal.bright, rim: pal.dark, darkField: assets[0]?.light });
  // vagues et remous
  svg += `<path d="M24 640 C112 594 186 660 274 626 C362 592 438 652 536 614 L536 838 L24 838 Z" fill="${pal.dark}" opacity=".92"/>`;
  svg += `<path d="M54 660 C130 626 190 672 268 642 C346 612 404 668 500 630" fill="none" stroke="${pal.bright}" stroke-width="8" stroke-linecap="round" stroke-dasharray="26 16"/>`;
  svg += `<path d="M92 706 C160 676 222 720 290 690 C358 660 418 706 470 678" fill="none" stroke="${CREAM}" stroke-width="4" stroke-linecap="round" opacity=".7"/>`;
  // éclaboussures
  for (const [x, y, r] of [[150, 596, 9], [192, 574, 5], [398, 588, 8], [430, 566, 5]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${pal.bright}" stroke="${INK}" stroke-width="3"/>`;
  }
  svg += emblemBadge('wave', 80, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: pal.dark });
  svg += emblemBadge('wave', 480, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: pal.dark });
  svg += emblemBadge('wave', 80, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: pal.dark, rotate: true });
  svg += emblemBadge('wave', 480, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: pal.dark, rotate: true });
  return svg;
}

function renderDavyJonesCard(card, pal, rng, assets) {
  const deep = '#06212a';
  const amber = MAP.palettes.ocre;
  let svg = cardFrame(pal, rng, { dark: true, panel: deep, border: pal.bright, band: pal.bright });
  svg += `<path d="M24 640 C120 594 210 660 310 626 C400 594 470 650 536 622 L536 838 L24 838 Z" fill="#0b2f3a" opacity=".95"/>`;
  // algues et bulles
  for (const x of [90, 140, 430, 476]) {
    svg += `<path d="M${x} 720 C${x - 22} 670 ${x + 26} 630 ${x - 6} 566" fill="none" stroke="${pal.accent}" stroke-width="11" stroke-linecap="round" opacity=".75"/>`;
  }
  for (const [x, y, r] of [[130, 260, 12], [166, 214, 7], [430, 248, 10], [460, 300, 6], [112, 360, 8], [452, 400, 7]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${pal.bright}" stroke-width="3.5" opacity=".7"/>`;
  }
  // coffre à fer verrouillé (casier)
  svg += `<rect x="128" y="424" width="304" height="224" rx="18" fill="${amber.dark}" stroke="${INK}" stroke-width="10"/>`;
  svg += `<path d="M128 462 C128 356 206 306 280 306 C354 306 432 356 432 462 Z" fill="${pal.dark}" stroke="${INK}" stroke-width="10"/>`;
  svg += `<path d="M162 458 C166 388 220 348 280 348 C340 348 394 388 398 458" fill="none" stroke="${pal.rim}" stroke-width="7" opacity=".6"/>`;
  svg += `<path d="M164 424 L164 648 M396 424 L396 648 M128 540 L432 540" stroke="${INK}" stroke-width="12" opacity=".75"/>`;
  for (const [x, y] of [[164, 452], [396, 452], [164, 620], [396, 620], [220, 540], [340, 540]]) {
    svg += `<circle cx="${x}" cy="${y}" r="7" fill="${pal.bright}" stroke="${INK}" stroke-width="3"/>`;
  }
  // cadenas local (icône blanche) dans un sceau
  svg += smallAssetBadge(assets[0], 280, 540, 72, pal, rng, { ring: amber.bright, rim: pal.dark, darkField: true, darkFill: '#0b2f3a' });
  // chaînes
  for (let i = 0; i < 5; i++) {
    svg += `<ellipse cx="${150 + i * 26}" cy="${680 + (i % 2) * 8}" rx="12" ry="7" fill="none" stroke="${pal.rim}" stroke-width="5"/>`;
    svg += `<ellipse cx="${410 - i * 26}" cy="${696 - (i % 2) * 6}" rx="12" ry="7" fill="none" stroke="${pal.rim}" stroke-width="5"/>`;
  }
  svg += emblemBadge('tentacle', 80, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('tentacle', 480, 82, 38, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep });
  svg += emblemBadge('tentacle', 80, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  svg += emblemBadge('tentacle', 480, 788, 34, pal, { rng, fg: pal.bright, rim: pal.bright, bg: deep, rotate: true });
  return svg;
}

function renderLastVolleyCard(card, pal, rng, assets) {
  const amber = MAP.palettes.ocre;
  const warn = '#ec9a85';
  let svg = cardFrame(pal, rng, { dark: true, panel: '#1a201b', border: amber.bright, band: amber.bright });
  // fumée peinte (aplats)
  for (const [x, y, r] of [[420, 300, 54], [356, 252, 42], [476, 366, 36], [310, 220, 30]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${pal.bright}" opacity=".18"/>`;
  }
  // canon original
  svg += `<g transform="rotate(-16 280 500)">
    <rect x="120" y="450" width="280" height="86" rx="18" fill="${pal.rim}" stroke="${INK}" stroke-width="10"/>
    <rect x="372" y="430" width="58" height="126" rx="12" fill="${pal.bright}" stroke="${INK}" stroke-width="10"/>
    <circle cx="176" cy="536" r="56" fill="${amber.dark}" stroke="${INK}" stroke-width="11"/>
    <circle cx="176" cy="536" r="22" fill="${pal.bright}" stroke="${INK}" stroke-width="7"/>
    <path d="M148 500 L182 500 M162 470 L162 574" stroke="${INK}" stroke-width="6" opacity=".6"/>
  </g>`;
  // éclat de bouche (forme peinte plate)
  svg += `<path d="M414 456 L510 392 L488 454 L536 480 L484 512 L500 566 L424 500 Z" fill="${amber.bright}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
  svg += `<path d="M438 468 L486 432 L470 472 L502 486 L470 502 L478 534 L438 496 Z" fill="${CREAM}"/>`;
  // boulets
  for (const [x, y, r] of [[436, 258, 22], [486, 190, 18], [390, 176, 16], [512, 294, 14]]) {
    svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${pal.dark}" stroke="${INK}" stroke-width="6"/>`;
    svg += `<circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${r * 0.22}" fill="${pal.bright}" opacity=".6"/>`;
  }
  // traînées de boulets
  svg += `<path d="M360 660 C410 620 452 590 486 552 M330 700 C380 668 420 646 452 614" fill="none" stroke="${warn}" stroke-width="6" stroke-linecap="round" stroke-dasharray="16 12" opacity=".8"/>`;
  svg += `<path d="M100 660 C170 632 230 672 310 648 C380 628 430 664 480 644" fill="none" stroke="${amber.bright}" stroke-width="6" stroke-linecap="round" opacity=".6"/>`;
  svg += smallAssetBadge(assets[0], 280, 728, 54, pal, rng, { ring: amber.bright, rim: pal.dark, darkField: true, darkFill: '#1a201b' });
  svg += emblemBadge('pavillon', 80, 82, 38, pal, { rng, fg: amber.bright, rim: amber.bright, bg: '#131815' });
  svg += emblemBadge('pavillon', 480, 82, 38, pal, { rng, fg: amber.bright, rim: amber.bright, bg: '#131815' });
  svg += emblemBadge('pavillon', 80, 788, 34, pal, { rng, fg: amber.bright, rim: amber.bright, bg: '#131815', rotate: true });
  svg += emblemBadge('pavillon', 480, 788, 34, pal, { rng, fg: amber.bright, rim: amber.bright, bg: '#131815', rotate: true });
  return svg;
}

// ---------------------------------------------------------------------------
// Dispatch carte → SVG 560×870
// ---------------------------------------------------------------------------
async function buildCardSvg(card) {
  const pal = MAP.palettes[card.palette];
  const rng = rngFor(`skull-king:${card.id}`);
  const assets = await Promise.all(card.sources.map((s) => loadAsset(s)));
  let body = '';
  switch (card.variant) {
    case 'standard':
    case 'season7':
    case 'season8':
    case 'almanax':
      body = renderColorCard(card, pal, rng, assets);
      break;
    case 'pirate':
    case 'mary':
    case 'first-mate':
      body = renderPirateCard(card, pal, rng, assets);
      break;
    case 'tiger':
      body = renderTigerCard(card, pal, rng, assets);
      break;
    case 'skull-king':
      body = renderSkullKingCard(card, pal, rng, assets);
      break;
    case 'mermaid':
      body = renderMermaidCard(card, pal, rng, assets);
      break;
    case 'escape':
      body = renderEscapeCard(card, pal, rng, assets);
      break;
    case 'kraken':
      body = renderKrakenCard(card, pal, rng, assets);
      break;
    case 'whale':
      body = renderWhaleCard(card, pal, rng, assets);
      break;
    case 'loot':
      body = renderLootCard(card, pal, rng, assets);
      break;
    case 'wild15':
      body = renderWild15Card(card, pal, rng, assets);
      break;
    case 'stingray':
      body = renderStingrayCard(card, pal, rng, assets);
      break;
    case 'walk-plank':
      body = renderWalkPlankCard(card, pal, rng, assets);
      break;
    case 'davy-jones':
      body = renderDavyJonesCard(card, pal, rng, assets);
      break;
    case 'last-volley':
      body = renderLastVolleyCard(card, pal, rng, assets);
      break;
    default:
      throw new Error(`Variante inconnue: ${card.variant} (${card.id})`);
  }
  if (card.isExtension && !['standard', 'season7', 'season8', 'almanax'].includes(card.variant)) {
    body += renderLegendaryOverlay(card, pal, rngFor(`legendary:${card.id}`));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="870" viewBox="0 0 560 870">${body}</svg>`;
}

// ---------------------------------------------------------------------------
// Dos de carte (motif Gouache original : planches, boussole, vague, crâne couronné)
// ---------------------------------------------------------------------------
function buildBackSvg() {
  const pal = MAP.palettes.cauchemar;
  const amber = MAP.palettes.ocre;
  const emer = MAP.palettes.emeraude;
  const rng = rngFor('skull-king:card-back');
  let svg = `<rect width="560" height="870" fill="${INK}"/>`;
  svg += `<path d="${roughRect(10, 10, 540, 850, 28, 3.2, rng, 54)}" fill="#123e4b" stroke="${INK}" stroke-width="8"/>`;
  // planches verticales peintes
  const plankCols = ['#17505d', '#134450', '#1b5a66', '#144a56', '#1a5562'];
  for (let i = 0; i < 5; i++) {
    const x = 26 + i * 102;
    svg += `<rect x="${x}" y="28" width="100" height="812" fill="${plankCols[i]}" opacity=".85"/>`;
    svg += `<path d="M${x} 34 L${x} 840" stroke="${INK}" stroke-width="4" opacity=".5"/>`;
    for (let k = 0; k < 4; k++) {
      svg += `<path d="M${x + 12 + k * 22} 60 L${x + 14 + k * 22} 820" stroke="${pal.dark}" stroke-width="2" opacity=".35"/>`;
    }
  }
  // cordages / bordure en corde
  svg += `<path d="${roughRect(30, 30, 500, 810, 16, 2, rng, 70)}" fill="none" stroke="${amber.bright}" stroke-width="6" stroke-dasharray="16 10" opacity=".85"/>`;
  svg += `<path d="${roughRect(44, 44, 472, 782, 12, 1.6, rng, 80)}" fill="none" stroke="${pal.bright}" stroke-width="2.5" opacity=".6"/>`;
  // vagues en fond
  for (let i = 0; i < 5; i++) {
    const y = 160 + i * 130;
    svg += `<path d="M44 ${y} C120 ${y - 42} 180 ${y + 34} 270 ${y - 6} C350 ${y - 42} 420 ${y + 24} 516 ${y - 12}" fill="none" stroke="${pal.bright}" stroke-width="5" stroke-linecap="round" opacity=".22"/>`;
  }
  // boussole centrale
  svg += `<circle cx="280" cy="432" r="190" fill="#0e3440" stroke="${INK}" stroke-width="10"/>`;
  svg += `<circle cx="280" cy="432" r="174" fill="none" stroke="${amber.bright}" stroke-width="5" opacity=".9"/>`;
  svg += `<circle cx="280" cy="432" r="154" fill="none" stroke="${pal.bright}" stroke-width="3" opacity=".7"/>`;
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16;
    const long = i % 2 === 0;
    const r1 = long ? 84 : 112;
    const r2 = 168;
    const w = long ? 0.09 : 0.055;
    const pts = [
      [280 + Math.cos(a) * r1, 432 + Math.sin(a) * r1],
      [280 + Math.cos(a + w) * (r1 + 28), 432 + Math.sin(a + w) * (r1 + 28)],
      [280 + Math.cos(a) * r2, 432 + Math.sin(a) * r2],
      [280 + Math.cos(a - w) * (r1 + 28), 432 + Math.sin(a - w) * (r1 + 28)],
    ];
    svg += `<polygon points="${pts.map((p) => `${n1(p[0])},${n1(p[1])}`).join(' ')}" fill="${long ? amber.bright : pal.bright}" stroke="${INK}" stroke-width="3"/>`;
  }
  // crâne couronné central (original)
  svg += `<path d="M220 470 C220 414 246 388 280 388 C314 388 340 414 340 470 C340 500 326 516 310 526 L310 552 C310 566 296 574 280 574 C264 574 250 566 250 552 L250 526 C234 516 220 500 220 470 Z" fill="${BONE}" stroke="${INK}" stroke-width="8"/>`;
  svg += `<path d="M244 468 C252 448 270 450 274 468 C278 484 262 498 250 490 C242 484 240 476 244 468 Z" fill="${INK}"/>`;
  svg += `<path d="M316 468 C308 448 290 450 286 468 C282 484 298 498 310 490 C318 484 320 476 316 468 Z" fill="${INK}"/>`;
  svg += `<path d="M280 488 L270 508 L280 504 L290 508 Z" fill="${INK}"/>`;
  svg += `<path d="M262 536 L262 566 M280 536 L280 570 M298 536 L298 566" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
  // couronne
  svg += `<path d="M220 396 L206 328 L242 360 L280 310 L318 360 L354 328 L340 396 Z" fill="${amber.bright}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`;
  svg += `<rect x="220" y="390" width="120" height="26" rx="6" fill="${amber.accent}" stroke="${INK}" stroke-width="7"/>`;
  svg += `<circle cx="280" cy="314" r="9" fill="${pal.bright}" stroke="${INK}" stroke-width="4"/>`;
  svg += `<circle cx="236" cy="366" r="7" fill="${emer.bright}" stroke="${INK}" stroke-width="3"/>`;
  svg += `<circle cx="324" cy="366" r="7" fill="${pal.bright}" stroke="${INK}" stroke-width="3"/>`;
  // étoiles de boussole en coins
  for (const [x, y, s] of [[84, 84, 1], [476, 84, -1], [84, 786, -1], [476, 786, 1]]) {
    svg += `<g transform="translate(${x} ${y}) scale(${s} 1)"><path d="M0 -36 L10 -10 L36 0 L10 10 L0 36 L-10 10 L-36 0 L-10 -10 Z" fill="${amber.bright}" stroke="${INK}" stroke-width="4"/><circle cx="0" cy="0" r="7" fill="${pal.bright}" stroke="${INK}" stroke-width="3"/></g>`;
  }
  svg += specks(rng, pal, 26, { dark: true });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="870" viewBox="0 0 560 870">${svg}</svg>`;
}

// ---------------------------------------------------------------------------
// Plateau de jeu (pont de navire pirate / taverne Gouache) — original SVG
// ---------------------------------------------------------------------------
function boardSvg(width, height, mobile) {
  const rng = rngFor(`skull-king:board:${width}x${height}`);
  const pal = MAP.palettes.cauchemar;
  const amber = MAP.palettes.ocre;
  const W = width, H = height;
  let svg = `<rect width="${W}" height="${H}" fill="#123e4b"/>`;
  const horizon = mobile ? 190 : 230;

  // Mer / ciel en arrière-plan
  svg += `<rect x="0" y="0" width="${W}" height="${horizon + 60}" fill="#0e2a33"/>`;
  for (let i = 0; i < 4; i++) {
    const y = 20 + i * (horizon / 5);
    svg += `<path d="${roughEllipse(W * (0.2 + i * 0.22), y + 20, W * 0.36, 16, 6, rng, 12)}" fill="#17505d" opacity="${0.35 + i * 0.05}"/>`;
  }
  // étoiles / lune peinte discrètes
  for (let i = 0; i < 18; i++) {
    const x = rr(rng, 30, W - 30);
    const y = rr(rng, 16, horizon - 50);
    svg += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(rr(rng, 1.5, 3.2))}" fill="${BONE}" opacity="${n1(rr(rng, 0.25, 0.55))}"/>`;
  }
  svg += `<circle cx="${mobile ? 700 : 1280}" cy="${mobile ? 96 : 104}" r="${mobile ? 62 : 74}" fill="${BONE}" opacity=".22"/>`;
  // vagues lointaines
  for (let i = 0; i < 4; i++) {
    const y = 110 + i * 34;
    svg += `<path d="M0 ${y} C${W * 0.16} ${y - 26} ${W * 0.3} ${y + 24} ${W * 0.48} ${y - 4} C${W * 0.66} ${y - 30} ${W * 0.82} ${y + 20} ${W} ${y - 8} L${W} ${y + 46} L0 ${y + 46} Z" fill="#123e4b" opacity="${0.45 + i * 0.08}"/>`;
  }
  // voile et mât (coin droit)
  const mastX = mobile ? W - 90 : W - 120;
  svg += `<rect x="${mastX}" y="0" width="18" height="${horizon + 30}" fill="#3d3528" stroke="${INK}" stroke-width="5"/>`;
  svg += `<path d="M${mastX + 10} 14 C${mastX - 110} 40 ${mastX - 180} 96 ${mastX - 150} ${horizon - 30} L${mastX + 6} ${horizon - 44} Z" fill="#cdcbbd" stroke="${INK}" stroke-width="6" opacity=".9"/>`;
  svg += `<path d="M${mastX - 96} 52 C${mastX - 70} 110 ${mastX - 70} 164 ${mastX - 64} ${horizon - 46}" fill="none" stroke="#8a7456" stroke-width="3" opacity=".7"/>`;
  svg += `<path d="M${mastX - 40} 36 C${mastX - 24} 100 ${mastX - 24} 162 ${mastX - 20} ${horizon - 44}" fill="none" stroke="#8a7456" stroke-width="3" opacity=".7"/>`;
  // cordages
  svg += `<path d="M${mastX + 12} 10 L${mastX - 340} 0 M${mastX + 12} 18 L0 ${mobile ? 40 : 56}" stroke="#8a7456" stroke-width="3" opacity=".45"/>`;
  if (!mobile) {
    svg += `<path d="M${mastX + 12} 44 L${mastX - 250} 0" stroke="#8a7456" stroke-width="2.5" opacity=".35"/>`;
  }

  // Pont / table de cartes : planches usées, zone centrale calme
  const deckTop = horizon - 16;
  svg += `<rect x="0" y="${deckTop}" width="${W}" height="${H - deckTop}" fill="#3b3225"/>`;
  const planks = mobile ? 8 : 6;
  const plankH = (H - deckTop) / planks;
  const woods = ['#4a3e2c', '#544733', '#463b2a', '#504331', '#4d402e'];
  for (let i = 0; i < planks; i++) {
    const y = deckTop + i * plankH;
    svg += `<rect x="0" y="${n1(y)}" width="${W}" height="${n1(plankH + 1)}" fill="${woods[i % woods.length]}"/>`;
    svg += `<path d="M0 ${n1(y)} L${W} ${n1(y + rr(rng, -4, 4))}" stroke="${INK}" stroke-width="5" opacity=".65"/>`;
    // veines discrètes
    for (let k = 0; k < 5; k++) {
      const gy = y + rr(rng, 16, Math.max(20, plankH - 14));
      const gx1 = rr(rng, 0, W * 0.35);
      const gx2 = rr(rng, W * 0.6, W);
      svg += `<path d="M${n1(gx1)} ${n1(gy)} C${n1(gx1 + W * 0.2)} ${n1(gy + rr(rng, -8, 8))} ${n1(gx2 - W * 0.2)} ${n1(gy + rr(rng, -8, 8))} ${n1(gx2)} ${n1(gy)}" fill="none" stroke="#2a2117" stroke-width="2.5" opacity=".22"/>`;
    }
    // clous
    for (const x of [28, mobile ? 450 : 820, W - 32]) {
      svg += `<circle cx="${x}" cy="${n1(y + plankH / 2)}" r="6" fill="#8a7456" stroke="${INK}" stroke-width="3" opacity=".75"/>`;
    }
  }
  // bastingage du navire (virure + poteaux + cordage)
  const railY = deckTop - 34;
  svg += `<rect x="0" y="${railY}" width="${W}" height="24" fill="#5c4d37" stroke="${INK}" stroke-width="6"/>`;
  for (let x = 40; x < W; x += mobile ? 150 : 190) {
    svg += `<rect x="${x}" y="${railY - 34}" width="22" height="${60}" fill="#4a3e2c" stroke="${INK}" stroke-width="5"/>`;
    svg += `<circle cx="${x + 11}" cy="${railY - 24}" r="4" fill="#cdcbbd" opacity=".6"/>`;
  }
  svg += `<path d="M0 ${railY - 16} C${W * 0.25} ${railY - 2} ${W * 0.5} ${railY - 26} ${W * 0.75} ${railY - 10} C${W * 0.88} ${railY - 2} ${W * 0.95} ${railY - 14} ${W} ${railY - 8}" fill="none" stroke="#8a7456" stroke-width="5" stroke-linecap="round" opacity=".85"/>`;

  // table centrale (zone calme, bord peint)
  const tx = mobile ? 46 : 190;
  const ty = mobile ? 250 : 270;
  const tw = mobile ? W - 92 : W - 380;
  const th = mobile ? H - 320 : H - 330;
  svg += `<path d="${roughRect(tx, ty, tw, th, 26, 4, rng, 90)}" fill="#5c4d37" stroke="#221b12" stroke-width="10"/>`;
  svg += `<path d="${roughRect(tx + 18, ty + 18, tw - 36, th - 36, 18, 3, rng, 110)}" fill="#63533c" stroke="#8a7456" stroke-width="4" opacity=".8"/>`;
  // zone centrale plus calme (aplat discret)
  svg += `<path d="${roughRect(tx + 44, ty + 44, tw - 88, th - 88, 14, 3, rng, 130)}" fill="#5f5039" opacity=".72"/>`;
  // larges touches de peinture très discrètes (gouache mate)
  for (let i = 0; i < 6; i++) {
    const px = rr(rng, tx + 90, tx + tw - 200);
    const py = rr(rng, ty + 80, ty + th - 120);
    svg += `<path d="M${n1(px)} ${n1(py)} C${n1(px + 70)} ${n1(py - 14)} ${n1(px + 130)} ${n1(py + 16)} ${n1(px + 190)} ${n1(py)}" fill="none" stroke="${i % 2 ? '#6b5a41' : '#544630'}" stroke-width="${n1(rr(rng, 24, 46))}" stroke-linecap="round" opacity=".14"/>`;
  }
  // nœuds de bois et marques d'usure sur les bords
  for (const [kx, ky] of [[tx + 96, ty + 120], [tx + tw - 132, ty + 210], [tx + 170, ty + th - 130], [tx + tw - 190, ty + th - 180]]) {
    svg += `<ellipse cx="${kx}" cy="${ky}" rx="26" ry="11" fill="none" stroke="#3d3222" stroke-width="3" opacity=".4"/>`;
    svg += `<ellipse cx="${kx}" cy="${ky}" rx="12" ry="5" fill="none" stroke="#3d3222" stroke-width="2.5" opacity=".4"/>`;
  }
  // quelques veines très discrètes sur la table
  for (let i = 0; i < 4; i++) {
    const y = ty + 70 + i * ((th - 140) / 4);
    svg += `<path d="M${tx + 70} ${n1(y)} C${tx + tw * 0.35} ${n1(y + rr(rng, -10, 10))} ${tx + tw * 0.65} ${n1(y + rr(rng, -10, 10))} ${tx + tw - 70} ${n1(y)}" fill="none" stroke="#4a3d2b" stroke-width="3" opacity=".35"/>`;
  }
  // clous du cadre de table
  for (const [x, y] of [[tx + 34, ty + 34], [tx + tw - 34, ty + 34], [tx + 34, ty + th - 34], [tx + tw - 34, ty + th - 34]]) {
    svg += `<circle cx="${x}" cy="${y}" r="8" fill="#8a7456" stroke="${INK}" stroke-width="3"/>`;
  }

  // Tonnelet et chope de taverne (marge gauche, desktop uniquement)
  if (!mobile) {
    svg += `<g>
      <path d="M54 610 C46 582 62 576 94 576 C126 576 142 582 134 610 L134 700 C142 720 126 728 94 728 C62 728 46 720 54 700 Z" fill="#6b573a" stroke="${INK}" stroke-width="7"/>
      <path d="M54 630 L134 630 M54 690 L134 690" stroke="${INK}" stroke-width="5" opacity=".6"/>
      <path d="M50 646 C60 638 72 638 82 646 L82 674 C72 682 60 682 50 674 Z" fill="#8a7456" stroke="${INK}" stroke-width="4" opacity=".8"/>
      <ellipse cx="94" cy="576" rx="34" ry="12" fill="#7a6546" stroke="${INK}" stroke-width="6"/>
      <circle cx="94" cy="576" r="6" fill="#3d3222" opacity=".6"/>
    </g>`;
    // chope posée près de la boussole
    svg += `<g transform="translate(142 658)">
      <rect x="0" y="0" width="52" height="64" rx="7" fill="#8a7456" stroke="${INK}" stroke-width="6"/>
      <path d="M52 14 C78 12 78 48 52 50" fill="none" stroke="${INK}" stroke-width="8"/>
      <path d="M8 10 C12 2 40 2 44 10 L40 16 L12 16 Z" fill="${CREAM}" stroke="${INK}" stroke-width="4"/>
      <path d="M6 26 L46 26 M6 42 L46 42" stroke="${INK}" stroke-width="4" opacity=".45"/>
    </g>`;
  }

  // Boussole peinte (coin bas gauche)
  const compass = { x: mobile ? 138 : 126, y: mobile ? H - 150 : H - 138, r: mobile ? 82 : 96 };
  svg += `<circle cx="${compass.x}" cy="${compass.y}" r="${compass.r}" fill="#1f2822" stroke="${INK}" stroke-width="8"/>`;
  svg += `<circle cx="${compass.x}" cy="${compass.y}" r="${compass.r - 12}" fill="none" stroke="${amber.bright}" stroke-width="4" opacity=".8"/>`;
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    const long = i % 2 === 0;
    const r1 = long ? 20 : 36;
    const r2 = compass.r - 20;
    const w = 0.12;
    const pts = [
      [compass.x + Math.cos(a) * r1, compass.y + Math.sin(a) * r1],
      [compass.x + Math.cos(a + w) * (r1 + 16), compass.y + Math.sin(a + w) * (r1 + 16)],
      [compass.x + Math.cos(a) * r2, compass.y + Math.sin(a) * r2],
      [compass.x + Math.cos(a - w) * (r1 + 16), compass.y + Math.sin(a - w) * (r1 + 16)],
    ];
    svg += `<polygon points="${pts.map((p) => `${n1(p[0])},${n1(p[1])}`).join(' ')}" fill="${long ? amber.bright : BONE}" stroke="${INK}" stroke-width="3" opacity=".9"/>`;
  }
  svg += `<circle cx="${compass.x}" cy="${compass.y}" r="10" fill="${amber.bright}" stroke="${INK}" stroke-width="4"/>`;

  // Lanterne suspendue (coin haut droit)
  const lx = mobile ? W - 96 : W - 120;
  const ly = mobile ? 44 : 52;
  svg += `<path d="M${lx} 0 L${lx} ${ly}" stroke="${INK}" stroke-width="6"/>`;
  svg += `<path d="M${lx - 34} ${ly + 18} L${lx} ${ly} L${lx + 34} ${ly + 18} Z" fill="#2a3123" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
  svg += `<rect x="${lx - 26}" y="${ly + 18}" width="52" height="66" rx="8" fill="${amber.bright}" stroke="${INK}" stroke-width="7"/>`;
  svg += `<path d="M${lx - 14} ${ly + 30} L${lx + 14} ${ly + 30} L${lx + 10} ${ly + 72} L${lx - 10} ${ly + 72} Z" fill="${CREAM}" opacity=".55"/>`;
  svg += `<path d="M${lx - 30} ${ly + 84} L${lx + 30} ${ly + 84} L${lx + 18} ${ly + 102} L${lx - 18} ${ly + 102} Z" fill="#2a3123" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
  // aplat de lumière chaude très discret (pas de halo)
  svg += `<path d="M${lx - 150} ${ly + 80} L${lx + 110} ${ly + 80} L${lx + 190} ${ly + 300} L${lx - 230} ${ly + 300} Z" fill="${amber.bright}" opacity=".07"/>`;

  // Cordages enroulés (coin bas droit)
  const rx = mobile ? W - 128 : W - 130;
  const ry = mobile ? H - 128 : H - 122;
  for (let i = 0; i < 4; i++) {
    svg += `<ellipse cx="${rx}" cy="${ry}" rx="${78 - i * 12}" ry="${26 - i * 4}" fill="none" stroke="#8a7456" stroke-width="9" opacity=".85"/>`;
    svg += `<ellipse cx="${rx}" cy="${ry}" rx="${78 - i * 12}" ry="${26 - i * 4}" fill="none" stroke="${INK}" stroke-width="2.5" opacity=".5" stroke-dasharray="8 8"/>`;
  }
  svg += `<path d="M${rx + 60} ${ry - 8} C${rx + 110} ${ry - 30} ${rx + 90} ${ry - 76} ${W - 24} ${ry - 84}" fill="none" stroke="#8a7456" stroke-width="8" stroke-linecap="round" opacity=".8"/>`;

  // Grain et usure légers
  const flecks = mobile ? 70 : 110;
  for (let i = 0; i < flecks; i++) {
    const x = rr(rng, 10, W - 10);
    const y = rr(rng, deckTop + 12, H - 10);
    svg += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(rr(rng, 1.2, 3))}" fill="${i % 3 ? '#2a2117' : '#cdcbbd'}" opacity="${n1(rr(rng, 0.08, 0.22))}"/>`;
  }
  // Voile de lisibilité très léger (aplat, pas de dégradé)
  svg += `<rect x="0" y="0" width="${W}" height="${H}" fill="#10130f" opacity=".06"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>`;
}

// ---------------------------------------------------------------------------
// Encodage WebP (sans aucune option de métadonnées)
// ---------------------------------------------------------------------------
async function encodeSizes(svgString, sizes, baseName, outDir, sizeList) {
  const master = await sharp(Buffer.from(svgString)).png().toBuffer();
  const results = {};
  for (const s of sizeList) {
    let pipeline = sharp(master);
    if (s.width !== 560 || s.height !== 870) {
      pipeline = pipeline.resize(s.width, s.height, { fit: 'fill' });
    }
    const buf = await pipeline.webp({ quality: s.quality, effort: s.effort }).toBuffer();
    const file = `${baseName}-${s.key}.webp`;
    fs.writeFileSync(path.join(outDir, file), buf);
    results[s.key] = { file, bytes: buf.length, width: s.width, height: s.height };
  }
  return results;
}

async function pool(items, concurrency, worker) {
  let idx = 0;
  const runners = Array.from({ length: concurrency }, async () => {
    while (idx < items.length) {
      const my = idx++;
      await worker(items[my], my);
    }
  });
  await Promise.all(runners);
}

// ---------------------------------------------------------------------------
// Manifest, build complet / ciblé, CLI
// ---------------------------------------------------------------------------
function manifestCardEntry(card, files) {
  return {
    family: card.family,
    variant: card.variant,
    palette: card.palette,
    sources: card.sources,
    files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.file])),
    dimensions: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { width: v.width, height: v.height }])),
    bytes: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.bytes])),
  };
}
function manifestFileLocations(map, manifest, outCards, outBoard) {
  const locations = new Map();
  for (const card of map.cards) {
    const entry = manifest.cards?.[card.id];
    if (!entry) throw new Error(`Manifest incomplet : entrée absente pour ${card.id} — relancer un build complet`);
    for (const size of CARD_SIZES) {
      const file = entry.files?.[size.key] || `${card.id}-${size.key}.webp`;
      locations.set(file, path.join(outCards, file));
    }
  }
  for (const size of CARD_SIZES) {
    const file = manifest.cardBack?.files?.[size.key] || `card-back-${size.key}.webp`;
    locations.set(file, path.join(outCards, file));
  }
  for (const [key, cfg] of Object.entries(map.board)) {
    const file = manifest.board?.[key]?.file || cfg.file;
    locations.set(file, path.join(outBoard, file));
  }
  return locations;
}
function hashManifestFiles(map, manifest, outCards, outBoard) {
  const locations = manifestFileLocations(map, manifest, outCards, outBoard);
  const missing = [];
  for (const [file, abs] of locations) if (!fs.existsSync(abs)) missing.push(file);
  if (missing.length) {
    throw new Error(
      `Fichiers manquants pour un manifest cohérent : ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`,
    );
  }
  const hash = crypto.createHash('sha256');
  const ordered = [...locations.keys()].sort();
  let totalBytes = 0;
  for (const file of ordered) {
    const buf = fs.readFileSync(locations.get(file));
    totalBytes += buf.length;
    hash.update(file);
    hash.update('\0');
    hash.update(crypto.createHash('sha256').update(buf).digest('hex'));
    hash.update('\n');
  }
  return { shortHash: hash.digest('hex').slice(0, 12), ordered, totalBytes };
}

async function buildFull({ map, outCards = OUT_CARDS, outBoard = OUT_BOARD, log = console.log }) {
  fs.mkdirSync(outCards, { recursive: true });
  fs.mkdirSync(outBoard, { recursive: true });
  // nettoyage des sorties générées pour éviter tout fichier orphelin
  for (const f of fs.readdirSync(outCards)) fs.rmSync(path.join(outCards, f), { force: true });
  for (const f of fs.readdirSync(outBoard)) fs.rmSync(path.join(outBoard, f), { force: true });

  const manifestCards = {};
  let done = 0;
  await pool(map.cards, 6, async (card) => {
    const svg = await buildCardSvg(card);
    const files = await encodeSizes(svg, CARD_SIZES, card.id, outCards, CARD_SIZES);
    manifestCards[card.id] = manifestCardEntry(card, files);
    done++;
    if (done % 15 === 0) log(`  cartes ${done}/${map.cards.length}`);
  });

  // dos de carte
  const backSvg = buildBackSvg();
  const backFiles = await encodeSizes(backSvg, BACK_SIZES, 'card-back', outCards, BACK_SIZES);

  // plateau
  const boardFiles = {};
  for (const [key, cfg] of Object.entries(map.board)) {
    const svg = boardSvg(cfg.width, cfg.height, key === 'mobile');
    const buf = await sharp(Buffer.from(svg)).webp({ quality: 80, effort: 5 }).toBuffer();
    fs.writeFileSync(path.join(outBoard, cfg.file), buf);
    boardFiles[key] = { file: cfg.file, width: cfg.width, height: cfg.height, bytes: buf.length };
  }

  const manifest = {
    version: map.version,
    title: map.title,
    generator: map.generator,
    shortHash: '',
    dimensions: Object.fromEntries(CARD_SIZES.map((s) => [s.key, { width: s.width, height: s.height }])),
    cardBack: {
      files: Object.fromEntries(Object.entries(backFiles).map(([k, v]) => [k, v.file])),
      bytes: Object.fromEntries(Object.entries(backFiles).map(([k, v]) => [k, v.bytes])),
    },
    board: boardFiles,
    cards: manifestCards,
    totals: {},
  };
  const { shortHash, ordered, totalBytes } = hashManifestFiles(map, manifest, outCards, outBoard);
  manifest.shortHash = shortHash;
  manifest.totals = {
    cards: map.cards.length,
    cardFiles: map.cards.length * CARD_SIZES.length,
    backFiles: Object.keys(backFiles).length,
    boardFiles: Object.keys(boardFiles).length,
    webpFiles: ordered.length,
    totalBytes,
  };
  fs.writeFileSync(path.join(outCards, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const totalMb = (totalBytes / 1024 / 1024).toFixed(2);
  log(`✅ ${map.cards.length} cartes + dos + plateau générés — ${ordered.length} WebP, ${totalMb} Mo, hash ${shortHash}`);
  return manifest;
}

async function buildPartial({ map, selected, outCards = OUT_CARDS, outBoard = OUT_BOARD, log = console.log }) {
  const manifestPath = path.join(outCards, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest introuvable dans ${outCards} : lancer un build complet avant --only`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest.cards || typeof manifest.cards !== 'object') {
    throw new Error('Manifest invalide (cartes absentes) : relancer un build complet');
  }
  const selectedIds = new Set(selected.map((c) => c.id));
  for (const card of map.cards) {
    const entry = manifest.cards[card.id];
    if (!entry) throw new Error(`Manifest incomplet : entrée absente pour ${card.id} — relancer un build complet`);
    if (!selectedIds.has(card.id)) {
      const same =
        entry.family === card.family &&
        entry.variant === card.variant &&
        entry.palette === card.palette &&
        JSON.stringify(entry.sources) === JSON.stringify(card.sources);
      if (!same) {
        throw new Error(
          `Carte ${card.id} modifiée dans le mapping mais absente de --only : l'inclure dans --only ou lancer un build complet`,
        );
      }
      for (const size of CARD_SIZES) {
        const file = entry.files?.[size.key] || `${card.id}-${size.key}.webp`;
        if (!fs.existsSync(path.join(outCards, file))) {
          throw new Error(`Fichier absent pour ${card.id} : ${file} — lancer un build complet`);
        }
      }
    }
  }
  for (const size of CARD_SIZES) {
    const file = manifest.cardBack?.files?.[size.key] || `card-back-${size.key}.webp`;
    if (!fs.existsSync(path.join(outCards, file))) throw new Error(`Dos manquant : ${file} — lancer un build complet`);
  }
  for (const cfg of Object.values(map.board)) {
    if (!fs.existsSync(path.join(outBoard, cfg.file))) throw new Error(`Plateau manquant : ${cfg.file} — lancer un build complet`);
  }

  let done = 0;
  await pool(selected, Math.min(4, Math.max(1, selected.length)), async (card) => {
    const svg = await buildCardSvg(card);
    const files = await encodeSizes(svg, CARD_SIZES, card.id, outCards, CARD_SIZES);
    manifest.cards[card.id] = manifestCardEntry(card, files);
    done++;
    log(`  ↳ ${card.id} (${done}/${selected.length})`);
  });

  // Rafraîchit les octets/dimensions de toutes les entrées sur les fichiers réellement présents.
  for (const card of map.cards) {
    const entry = manifest.cards[card.id];
    entry.files = entry.files || {};
    entry.dimensions = entry.dimensions || {};
    entry.bytes = entry.bytes || {};
    for (const size of CARD_SIZES) {
      const file = entry.files[size.key] || `${card.id}-${size.key}.webp`;
      entry.files[size.key] = file;
      entry.dimensions[size.key] = { width: size.width, height: size.height };
      const abs = path.join(outCards, file);
      if (!fs.existsSync(abs)) throw new Error(`Fichier absent : ${file} (${card.id})`);
      entry.bytes[size.key] = fs.statSync(abs).size;
    }
  }
  manifest.cardBack = manifest.cardBack || { files: {}, bytes: {} };
  manifest.cardBack.files = manifest.cardBack.files || {};
  manifest.cardBack.bytes = manifest.cardBack.bytes || {};
  for (const size of CARD_SIZES) {
    const file = manifest.cardBack.files[size.key] || `card-back-${size.key}.webp`;
    manifest.cardBack.files[size.key] = file;
    const abs = path.join(outCards, file);
    if (!fs.existsSync(abs)) throw new Error(`Dos manquant : ${file}`);
    manifest.cardBack.bytes[size.key] = fs.statSync(abs).size;
  }
  manifest.board = manifest.board || {};
  for (const [key, cfg] of Object.entries(map.board)) {
    const abs = path.join(outBoard, cfg.file);
    if (!fs.existsSync(abs)) throw new Error(`Plateau manquant : ${cfg.file}`);
    manifest.board[key] = {
      ...manifest.board[key],
      file: cfg.file,
      width: cfg.width,
      height: cfg.height,
      bytes: fs.statSync(abs).size,
    };
  }
  const { shortHash, ordered, totalBytes } = hashManifestFiles(map, manifest, outCards, outBoard);
  manifest.version = map.version;
  manifest.title = map.title;
  manifest.generator = map.generator;
  manifest.shortHash = shortHash;
  manifest.totals = {
    cards: map.cards.length,
    cardFiles: map.cards.length * CARD_SIZES.length,
    backFiles: Object.keys(manifest.cardBack.files).length,
    boardFiles: Object.keys(manifest.board).length,
    webpFiles: ordered.length,
    totalBytes,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  const totalMb = (totalBytes / 1024 / 1024).toFixed(2);
  log(
    `✅ ${selected.length} carte(s) régénérée(s) [${selected.map((c) => c.id).join(', ')}] — ${ordered.length} WebP, ${totalMb} Mo, hash ${shortHash}`,
  );
  return manifest;
}

function printHelp() {
  console.log(`Générateur des cartes Skull King × SigilOS (local, déterministe, sans IA).

Usage :
  node scripts/build-skull-king-cards.mjs [options]

Options :
  --only <sélecteurs>     Régénère uniquement les cartes ciblées (×3 tailles) et met à jour
                          le manifest sans toucher aux autres fichiers. Sélecteurs séparés
                          par des virgules : id (B07), family:Y, variant:season7, palette:emeraude.
  --preview <chemin>      Écrit une planche HTML de contrôle groupée par famille (alias --sheet).
  --preview-size <280|560> Taille des images de la planche (défaut 280, miniature 64 px incluse).
  --validate              Valide le mapping (93 cartes, ids, palettes, variantes, emblèmes, sources)
                          et sort sans générer.
  --dry-run               Affiche la sélection et les fichiers cibles sans rien écrire.
  --out <dossier>         Dossier de sortie des cartes (défaut public/assets/games/skull-king/cards/v1).
  --help                  Affiche cette aide.

Exemples :
  node scripts/build-skull-king-cards.mjs
  node scripts/build-skull-king-cards.mjs --validate
  node scripts/build-skull-king-cards.mjs --only B07,P_ROSIE --preview src/temp/planche.html
  node scripts/build-skull-king-cards.mjs --only family:Y --dry-run`);
}

async function main(argv = process.argv.slice(2)) {
  const cli = parseCliArgs(argv);
  if (cli.help) {
    printHelp();
    return;
  }
  const map = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
  MAP = map;
  const validation = validateArtMap(map);
  const selected = selectCards(map, cli.only);
  if (cli.validate) {
    const families = Object.entries(validation.families)
      .map(([f, n]) => `${f}:${n}`)
      .join(' ');
    console.log(
      `✅ Mapping valide : ${validation.cards} cartes, ${validation.palettes} palettes (${families})${cli.only.length ? ` — sélection ${selected.length} carte(s)` : ''}`,
    );
    return;
  }
  if (cli.outCards) OUT_CARDS = path.resolve(cli.outCards);
  const partial = cli.only.length > 0;
  if (cli.dryRun) {
    console.log(
      `[dry-run] ${partial ? 'sélection' : 'build complet'} : ${selected.length} carte(s)${partial ? ` (${selected.map((c) => c.id).join(', ')})` : ''} → ${OUT_CARDS}`,
    );
    for (const card of selected) {
      console.log(`  ${card.id} → ${card.id}-{${CARD_SIZES.map((s) => s.key).join(',')}}.webp (${card.family}/${card.variant}/${card.palette})`);
    }
    if (cli.preview) console.log(`  planche non écrite (--dry-run) : ${cli.preview}`);
    return;
  }
  if (partial) await buildPartial({ map, selected, outCards: OUT_CARDS, outBoard: OUT_BOARD });
  else await buildFull({ map, outCards: OUT_CARDS, outBoard: OUT_BOARD });
  if (cli.preview) {
    const previewAbs = path.resolve(cli.preview);
    const html = buildPreviewHtml({
      cards: selected,
      map,
      outCardsDir: OUT_CARDS,
      previewPath: previewAbs,
      previewSize: cli.previewSize,
    });
    fs.mkdirSync(path.dirname(previewAbs), { recursive: true });
    fs.writeFileSync(previewAbs, html);
    console.log(`🖼️  Planche HTML : ${cli.preview} (${selected.length} carte(s), ${cli.previewSize} px + mini 64 px)`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
