/**
 * Assets **monstres** — règles pures du siphon hors ligne (souveraineté des visuels).
 *
 * Mesure du 09/11/2026 : le proxy `/api/assets-dofus` télécharge encore chez l'amont **à la
 * demande**. Tant que ce cache n'est pas rempli, une image dépend d'un service qu'on ne
 * maîtrise pas (et une panne de téléchargement = picto générique).
 *
 * ⚠️ Deux espaces d'identifiants, jamais interchangeables (mesure du 12/10/2026) :
 *   • `img/monsters/<n>.png` porte un **gfxId** (apparence) → fichier `<gfx>.sprite.webp` ;
 *   • l'id d'**entité** (colonne `dofusdbId`) → fichier `<id>.webp`.
 * Ce module ne traite que l'**espace apparence**, celui que le proxy sert pour `?sprite=1`.
 */

/** `https://api.dofusdb.fr/img/monsters/646.png` → `"646"` ; `null` si l'URL n'est pas un sprite. */
export function gfxIdFromDofusDbImageUrl(raw: string | null | undefined): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  // Uniquement le dossier des monstres : une icône d'objet ou de sort n'a rien à faire ici.
  const match = value.match(/\/img\/monsters\/(\d{1,12})\.(?:png|webp|jpg|jpeg)(?:\?.*)?$/i);
  return match ? match[1] : null;
}

/**
 * Id d'**entité** d'une URL proxy interne (`/api/assets-dofus/monsters/{id}`) — utilisé par le
 * siphon hors ligne pour retrouver le `gfxId` d'une ligne `Monster` issue de la Passe E
 * (son `imageUrl` est désormais interne, pas une URL DofusDB `img/monsters/<gfx>.png`).
 */
export function monsterEntityIdFromProxyImageUrl(raw: string | null | undefined): string | null {
  const value = String(raw ?? "").trim();
  const match = value.match(/\/api\/assets-dofus\/monsters\/(\d{1,12})(?:\?.*)?$/i);
  return match ? match[1] : null;
}

/**
 * Référence d'icône de succès/challenge servie par le proxy interne
 * (`/api/assets-dofus/achievements/<iconId>` ou `/challenges/<iconId>`) — utilisée par le
 * siphon nocturne pour remplir le cache `<iconId>.webp` (sinon placeholders en mode strict).
 */
export function assetIconRefFromInternalUrl(
  raw: string | null | undefined
): { type: "achievements" | "challenges"; id: string } | null {
  const value = String(raw ?? "").trim();
  const match = value.match(/\/api\/assets-dofus\/(achievements|challenges)\/(\d{1,12})(?:\?.*)?$/i);
  if (!match) return null;
  return { type: match[1].toLowerCase() as "achievements" | "challenges", id: match[2] };
}

/** Nom de fichier **de l'espace apparence** — celui que lit le proxy pour `?sprite=1`. */
export function spriteAssetFileName(gfxId: string | number): string {
  return `${String(gfxId).trim()}.sprite.webp`;
}

/** URL interne qui **sert** ce sprite (chemin déjà en cache, ou téléchargement proxy). */
export function spriteAssetUrl(gfxId: string | number): string {
  const id = String(gfxId).trim();
  return `/api/assets-dofus/monsters/${id}?url=${encodeURIComponent(
    `https://api.dofusdb.fr/img/monsters/${id}.png`
  )}&sprite=1`;
}

/**
 * Taille minimale d'un WebP **valide**.
 *
 * ⚠️ Mesure du 09/11/2026 : le placeholder du proxy (PNG 1×1 transparent) pèse **118 octets**.
 * Un seuil à 100 le prendrait pour une vignette déjà siphonnée et le siphon ne remplirait
 * jamais le cache. 500 laisse passer toute vraie image (4–20 Ko) et rejette le placeholder.
 */
export const MIN_SPRITE_BYTES = 500;

export interface SpriteWorkPlan<T> {
  /** Entrées sans fichier valide, dans l'ordre d'origine (les nouveautés ne sont jamais noyées). */
  pending: T[];
  /** Tranche à traiter pour ce passage (`offset`/`limit` appliqués aux seuls manquants). */
  slice: T[];
  /** Entrées déjà en cache. */
  alreadyThere: number;
  /** Manquants restants après cette tranche. */
  remaining: number;
}

/**
 * Planifie le siphon des sprites **sur les seuls manquants**.
 *
 * 🐛 Mesure du 27/12/2026 : le `slice` était appliqué à la liste complète (~4 900 archis
 * puis les nouveaux donjons/Titans) ; avec `offset=0` et `limit=100`, les 100 premières
 * entrées déjà en cache étaient rejouées chaque nuit et les nouveaux contenus
 * (Gargandyas, Déni de la Juge…) n'étaient **jamais** atteints. Filtrer les manquants
 * avant de découper garantit qu'une passe les traite en priorité, même sans boucle.
 */
export function planMissingSpriteWork<T>(
  entries: readonly T[],
  isCached: (entry: T) => boolean,
  offset = 0,
  limit = 100,
): SpriteWorkPlan<T> {
  const pending = entries.filter((entry) => !isCached(entry));
  const safeLimit = Math.min(200, Math.max(1, Number.isFinite(limit) ? Math.trunc(limit) : 100));
  const safeOffset = Math.max(0, Number.isFinite(offset) ? Math.trunc(offset) : 0);
  const slice = pending.slice(safeOffset, safeOffset + safeLimit);
  return {
    pending,
    slice,
    alreadyThere: entries.length - pending.length,
    remaining: Math.max(0, pending.length - (safeOffset + slice.length)),
  };
}

/**
 * Interrupteur du **mode hybride** (rang 61, lot S2).
 *
 * Par défaut (`false`), le proxy **ne sort plus** sur Internet pour un sprite : il sert le
 * fichier siphonné, sinon le picto. C'est ce qui rend la souveraineté réelle — un sprite manquant
 * ne dépend plus d'un service tiers.
 *
 * `ASSETS_REMOTE_FETCH=true` rallume le téléchargement à la volée **sans redéployer** : c'est la
 * position à prendre le temps d'une mise à jour de contenu, puis à recouper. Volontairement
 * strict : seule la valeur exacte `true` active le réseau (`1`, `yes`, `TRUE` ne comptent pas).
 *
 * ⚠️ Ne concerne que l'**espace apparence** (`?sprite=1`). Les autres chemins du proxy (items,
 * sorts, succès, id d'entité) gardent leur comportement tant qu'ils ne sont pas siphonnés.
 */
export function isRemoteSpriteFetchEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ASSETS_REMOTE_FETCH === "true";
}
