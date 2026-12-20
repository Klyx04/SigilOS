/**
 * Module « Avis de recherche » (bounties) — module **PUR** (aucun import serveur / prisma /
 * auth), importable côté client comme côté serveur.
 *
 * Source de vérité du contenu : **siphon** (`src/lib/bounty-siphon.ts`, phase 4 du cron
 * `sync-monster-stats`), jamais saisi à la main :
 *   - DofusDB `monster-races/{32,90,127,147,156}` → la **LISTE** des avis (l'appartenance se
 *     lit par **RACE** : le drapeau `isBounty` est faux pour 14 des 96 — mesuré le 16/09/2026) ;
 *   - DofusDB `monsters?race=…` → grades, butin (`drops`), sous-zones, sorts, visuel ;
 *   - Dofensive `/monsters/{id}` → **preuve d'appartenance** (`Race.Name`), **zone de traque**
 *     (`Subareas[].IsFavorite`), critères de quête, sorts de combat.
 *
 * Mesures de référence (sondes `_probe-bounties-gap.mjs` + `_probe-bounty-list.mjs`) :
 * 96 avis (38 + 21 + 15 + 19 + 3, 0 doublon) · niveaux **1 → 1600** · 81 sous-zones ·
 * 15 avis sans sous-zone · 5 sans sort · **maps sauvages non exposées par Dofensive**
 * (grille `Cells` = stub) ⇒ carte de simulation = **grille vide**, jamais une carte inventée.
 *
 * Périmètre verrouillé le 09/10/2026 (`monster-races?superRaceId=27` : 13 races, dont
 * exactement 5 « Avis ») : 32 classiques · 90 Frigost · 127 Dimensions · 147 alignés ·
 * 156 Sufokia. Les libellés « Créatures de quête — Avis de … » sont côté **Dofensive**
 * (`Race.Name` + famille 27, preuve `isProvenBounty`), pas des races manquantes.
 */

/** Races DofusDB « Avis de recherche » (ordre = source, stable d'un siphon à l'autre). */
export const BOUNTY_RACE_IDS = [32, 90, 127, 147, 156] as const;

/** Libellés officiels DofusDB des races d'avis (affichage fiche / catalogue / filtres). */
export const BOUNTY_RACE_NAMES: Record<number, string> = {
    32: "Avis de recherche",
    90: "Avis de recherche de Frigost",
    127: "Avis de recherche des Dimensions",
    147: "Avis de recherche alignés",
    156: "Avis de recherche de Sufokia",
};

/**
 * Libellés COURTS des types d'avis (filtre God — les libellés officiels sont trop
 * longs pour des pastilles). Vocabulaire repris de DofusDB/DPLN, jamais inventé.
 */
export const BOUNTY_RACE_SHORT: Record<number, string> = {
    32: "Classiques",
    90: "Frigost",
    127: "Dimensions",
    147: "Alignés",
    156: "Sufokia",
};

/** Libellé court d'un type d'avis (repli : le libellé officiel, jamais vide). */
export function bountyRaceShortLabel(raceId: number | null | undefined, fallback?: string | null): string {
    const id = Math.floor(Number(raceId) || 0);
    return BOUNTY_RACE_SHORT[id] ?? bountyRaceName(id, fallback);
}

/** Normalisation d'un nom d'avis pour la comparaison (casse + espaces). Pur, client-safe. */
export function normalizeBountyName(name: string | null | undefined): string {
    return String(name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export interface BountyOrphanView {
    id: string;
    dofusdbId: number | null;
    name: string;
    slug: string;
}

/**
 * Orphelins **visibles** dans God : l'instantané du siphon moins ce qui a déjà été
 * exclu depuis (la passe complète suivante recalcule — entre-temps, on ne remontre pas
 * ce que God vient d'exclure). Pur et testé : le composant n'a qu'à afficher.
 */
export function filterVisibleBountyOrphans(
    orphans: BountyOrphanView[] | null | undefined,
    ignoredIds?: number[] | null,
    ignoredNames?: (string | null)[] | null,
): BountyOrphanView[] {
    const list = Array.isArray(orphans) ? orphans : [];
    const ids = Array.isArray(ignoredIds) ? ignoredIds : [];
    const names = (Array.isArray(ignoredNames) ? ignoredNames : []).map(normalizeBountyName);
    return list.filter((o) => {
        if (!o || typeof o.id !== "string" || o.id === "") return false;
        const id = Math.floor(Number((o as { dofusdbId?: unknown }).dofusdbId) || 0);
        if (id > 0 && ids.includes(id)) return false;
        if (names.includes(normalizeBountyName((o as { name?: unknown }).name as string | null | undefined))) return false;
        return true;
    });
}

/** Famille Dofensive des avis (« Créatures de quête ») — 2ᵉ preuve d'appartenance. */
export const BOUNTY_FAMILY_ID = 27;
export const BOUNTY_FAMILY_NAME = "Cr\u00e9atures de qu\u00eate";

/** Sous-chaîne discriminant un libellé de race « avis de recherche » (comparaison normalisée). */
const BOUNTY_LABEL = "avis de recherche";

/**
 * Carte de combat de la **simulation** d'un avis : **aucune**.
 *
 * Dofensive n'expose NI carte NI grille pour un avis (`PreferredMaps: []`, `Dungeons: []`) et la
 * grille d'une map **sauvage** (sous-zone) renvoie un stub (`Name: null`, `Cells: {}`) — mesuré.
 * Emprunter une carte générique (« Abysses du temps ») affichait une **salle sans rapport** avec la
 * traque (constat user du 16/09/2026) ⇒ la simulation tourne désormais sur la **grille vide** de
 * `SpellRangeGrid` (« Map vide », 17×17, placements libres) : aucun décor trompeur.
 */
export const BOUNTY_MAP_EMPTY_LABEL = "Map vide";

/** Origine de la carte de simulation d'un avis : `dofensive` (grille réelle) ou `none` (grille vide). */
export type BountyMapSource = "none" | "dofensive";

/** Une sous-zone DofusDB/Dofensive (`subareas` / `Subareas`). */
export interface BountySubarea {
    id: number;
    name: string;
    isFavorite?: boolean;
}

/**
 * Slug public d'un avis — **le nom seul** (« fojumo », jamais « fojumo-4015 »).
 *
 * 🐛 Décision user du 27/09/2026 : « les avis ont un chiffre dans l'URL, c'est pas propre ».
 * L'ancienne forme `${nom}-${id}` garantissait l'unicité des homonymes (3 × « Ronce »
 * 3530/3555/3531, plusieurs « Mouchâme ») au prix d'une URL illisible. L'unicité se règle
 * désormais **en base** (`uniqueBountySlug`), exactement comme pour les donjons :
 * `ronce`, `ronce-2`, `ronce-3`. Les anciennes URL `nom-<id>` restent servies en **308**
 * (cf. `src/app/boss/[dungeonId]/page.tsx`).
 */
export function bountySlug(name: string): string {
    return (
        String(name ?? "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/['\u2019`]/g, " ")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/-+/g, "-")
            .replace(/^-+|-+$/g, "") || "avis"
    );
}

/** Un slug est-il de l'ANCIENNE forme, suffixée par l'identifiant DofusDB (`fojumo-4015`) ? */
export function isIdSuffixedBountySlug(
    slug: string | null | undefined,
    dofusdbId: number | string | null | undefined
): boolean {
    const id = Math.floor(Number(dofusdbId) || 0);
    const value = String(slug ?? "").trim();
    return id > 0 && value.endsWith(`-${id}`);
}

/**
 * Identifiant DofusDB extrait d'une **ancienne URL** d'avis (`fojumo-4015` → `4015`), sinon `null`.
 * Sert la redirection 308 : l'ancienne URL est reconnue par son suffixe, puis la page renvoie
 * vers le slug propre courant (`permanentRedirect`).
 */
export function bountyIdFromLegacySlug(slug: string | null | undefined): number | null {
    const match = /-(\d{1,12})$/.exec(String(slug ?? "").trim());
    if (!match) return null;
    const id = Math.floor(Number(match[1]) || 0);
    return id > 0 ? id : null;
}

/**
 * Slug **unique** face à ceux déjà pris (`ronce`, `ronce-2`, `ronce-3`) — insensible à la casse.
 * Le suffixe numérique n'apparaît QUE s'il y a collision : c'est ce qui distingue une URL propre
 * d'une URL technique.
 */
export function uniqueBountySlug(base: string, taken: Iterable<string | null | undefined>): string {
    const clean = bountySlug(base);
    const set = new Set<string>();
    for (const value of taken ?? []) {
        const slug = String(value ?? "").trim().toLowerCase();
        if (slug) set.add(slug);
    }
    if (!set.has(clean)) return clean;
    let suffix = 2;
    while (set.has(`${clean}-${suffix}`)) suffix++;
    return `${clean}-${suffix}`;
}

/**
 * Ligne `Bounty` **historique** (seed de déploiement / carte du monde) telle qu'il faut la voir
 * pour décider d'une adoption. Sous-ensemble du modèle Prisma : le strict nécessaire, sans base.
 */
export interface BountyAdoptionRow {
    id: string;
    name?: string | null;
    slug?: string | null;
    dofusdbId?: number | null;
    isBountyMonster?: boolean | null;
}

/**
 * Trouve la ligne `Bounty` à **adopter** pour un avis siphonné — celle qui porte la curation saisie
 * dans God (`doplons`, `milice`, `rewardType`, `mechanics`, `position`, `dpnlUrl`, `rewards`).
 *
 * 🐛 Mesure du 27/09/2026 (base locale, `psql`) : **83 lignes historiques** (`dofusdbId = null`),
 * dont **83/83** avec `doplons > 0`, `milice`, `mechanics` (≈ 230 caractères) et `position` — face
 * à **91 avis siphonnés à côté, vides** (`doplons = 0`, `rewardType` « Doplon » par défaut, aucun
 * texte). Les 15+ paires relevées (`Armada l'Invincible`, `Chevalier de Glace`, `Crasper`, …)
 * montrent la conséquence : l'upsert par `dofusdbId` seul fabrique un **jumeau vide**, et la
 * curation reste sur une ligne que les surfaces avis ne servent pas (`isBountyMonster: false`).
 *
 * Règles (fail-closed — **jamais** de vol de ligne, **jamais** de choix au hasard) :
 *   · adoptable seulement si la ligne **n'est liée à aucun `dofusdbId`** (une ligne déjà rattachée
 *     appartient à un autre avis) et qu'elle n'est **pas déjà** déclarée comme avis ;
 *   · correspondance par **clé de nom** (`bountySlug` : casse, accents, apostrophes) — la même clé
 *     que celle des URL publiques ;
 *   · **ambiguïté ⇒ `null`** : plusieurs lignes candidatent (homonymes) ⇒ le siphon crée la sienne
 *     (comportement inchangé) plutôt que d'attacher la curation d'un avis à un autre.
 */
export function pickAdoptableBounty<T extends BountyAdoptionRow>(
    rows: T[] | null | undefined,
    name: string | null | undefined
): T | null {
    const key = bountySlug(String(name ?? ""));
    if (!key) return null;
    const candidates = (Array.isArray(rows) ? rows : []).filter((row) => {
        if (row?.dofusdbId != null) return false;
        if (row?.isBountyMonster === true) return false;
        const rowKey = bountySlug(String(row?.name ?? "")) || String(row?.slug ?? "").trim().toLowerCase();
        return rowKey === key;
    });
    return candidates.length === 1 ? candidates[0] : null;
}

/** L'id de race appartient-il au périmètre « avis de recherche » ? */
export function isBountyRace(raceId: number | string | null | undefined): boolean {
    const id = Math.floor(Number(raceId) || 0);
    return id > 0 && (BOUNTY_RACE_IDS as readonly number[]).includes(id);
}

/**
 * DofusDB marque chaque monstre du drapeau `isBounty` : seuls les `true` sont de vrais avis.
 *
 * 🐛 Mesure du 20/12/2026 : 14 des 96 monstres des 5 races « Avis de recherche » portent
 * `isBounty: false` (Mefisto, Gobus instable, Germe de Dremoan, Feu des âmes perdues,
 * Exi Guman, Cromignons, Citwouillette, Mi, Chi, Cactruc, Ronce, Ronce animée, Œuf de la Mort).
 * Ce sont des monstres de quête / boss rangés dans ces races, pas des avis à traquer : la race
 * seule les faisait entrer dans le siphon (et les recréait dès qu'on les supprimait dans God).
 * Le client Dofus Unity porte le même drapeau `isBounty` (0/1) — mesuré le 20/12/2026 :
 * Mefisto/Cromignons/Germe de Dremoan… = 0, Predagob = 1 — donc DofusDB et le client concordent.
 * `undefined` reste accepté (fixtures / anciens payloads) : seul un `false` explicite exclut.
 */
export function isBountyCandidate(monster: unknown): boolean {
    const flag = (monster as { isBounty?: unknown } | null | undefined)?.isBounty;
    if (flag === undefined || flag === null) return true;
    if (flag === false || flag === 0) return false;
    if (typeof flag === "string" && ["false", "0"].includes(flag.trim().toLowerCase())) return false;
    return true;
}

/** Le libellé de race est-il un « avis de recherche » ? (repli quand aucun id n'est fourni.) */
export function isBountyRaceName(raceName: string | null | undefined): boolean {
    return String(raceName ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .includes(BOUNTY_LABEL);
}

/** Libellé de race d'un avis (source si connue, sinon libellé générique). */
export function bountyRaceName(raceId: number | null | undefined, fallback?: string | null): string {
    const id = Math.floor(Number(raceId) || 0);
    return BOUNTY_RACE_NAMES[id] ?? (String(fallback ?? "").trim() || "Avis de recherche");
}

/**
 * Normalise une liste de sous-zones DofusDB (`subareas: number[]`, ids nus) ou Dofensive
 * (`Subareas: [{ Id, Name, IsFavorite }]`) en `BountySubarea[]` dédoublonnée.
 * Aucune invention : une entrée sans id exploitable est écartée.
 */
export function normalizeBountySubareas(raw: unknown): BountySubarea[] {
    const out: BountySubarea[] = [];
    const seen = new Set<number>();
    for (const item of Array.isArray(raw) ? raw : []) {
        // DofusDB renvoie des **ids nus** (883) ; Dofensive des objets `{ Id, Name, IsFavorite }`.
        const rawId = item !== null && typeof item === "object"
            ? ((item as any)?.id ?? (item as any)?.Id)
            : item;
        const id = Math.floor(Number(rawId) || 0);
        if (id <= 0 || seen.has(id)) continue;
        seen.add(id);
        out.push({
            id,
            name: String((item as any)?.name ?? (item as any)?.Name ?? "").trim(),
            isFavorite: !!((item as any)?.isFavorite ?? (item as any)?.IsFavorite),
        });
    }
    return out;
}

/**
 * **Zone de traque** d'un avis : sous-zone favorite si la source la marque, sinon la première,
 * sinon `null` (15 des 96 avis n'ont aucune sous-zone — mesuré : on ne fabrique pas de zone).
 */
export function pickBountySubarea(raw: unknown): BountySubarea | null {
    const subareas = normalizeBountySubareas(raw);
    if (subareas.length === 0) return null;
    return subareas.find((s) => s.isFavorite) ?? subareas[0];
}

/** Niveaux d'un avis depuis ses grades DofusDB (5 ou 7 grades selon l'avis). */
export function bountyLevelRange(grades: unknown): { min: number | null; max: number | null } {
    const levels = (Array.isArray(grades) ? grades : [])
        .map((g: any) => Math.floor(Number(g?.level) || 0))
        .filter((n) => n > 0);
    if (levels.length === 0) return { min: null, max: null };
    return { min: Math.min(...levels), max: Math.max(...levels) };
}

/** Niveau affiché d'un avis : le plus haut grade (règle des fiches boss/titans). */
export function bountyLevel(grades: unknown, fallback = 1): number {
    const { max } = bountyLevelRange(grades);
    return max ?? fallback;
}

/**
 * Carte de simulation d'un avis : la grille Dofensive **si elle existe**, sinon **grille vide**
 * (id `0`, source `none`) — jamais une carte d'emprunt sans rapport avec la zone de traque.
 */
export function pickBountyBattleMap(mapId: number | null | undefined): { id: number; source: BountyMapSource } {
    const id = Math.floor(Number(mapId) || 0);
    return id > 0 ? { id, source: "dofensive" } : { id: 0, source: "none" };
}

/** URL publique DofusDB d'un avis (référence de source, affichée dans God et la fiche). */
export function bountyDofusDbUrl(dofusdbId: number | null | undefined): string | null {
    const id = Math.floor(Number(dofusdbId) || 0);
    return id > 0 ? `https://dofusdb.fr/fr/database/monster/${id}` : null;
}

/** URL publique Dofensive d'un avis (le bestiaire expose les 96). */
export function bountyDofensiveUrl(dofusdbId: number | null | undefined): string | null {
    const id = Math.floor(Number(dofusdbId) || 0);
    return id > 0 ? `https://dofensive.com/fr/monster/${id}` : null;
}

/** Ids de sorts d'un avis côté DofusDB (dédupliqués, ordre source). */
export function bountyDofusDbSpellIds(monster: unknown): number[] {
    const seen = new Set<number>();
    for (const id of (Array.isArray((monster as any)?.spells) ? (monster as any).spells : [])) {
        const n = Math.floor(Number(id) || 0);
        if (n > 0) seen.add(n);
    }
    return [...seen];
}

/**
 * Ids de sorts de combat côté Dofensive : `Spells[]` **+** le sort d'ouverture du grade 1
 * (`Grades[0].StartingSpell`, absent de `Spells[]` — ex. Predagob 4834 : 8586 + 8589/8590/8591).
 */
export function bountyDofensiveSpellIds(monster: unknown): number[] {
    const seen = new Set<number>();
    const push = (id: unknown) => {
        const n = Math.floor(Number(id) || 0);
        if (n > 0) seen.add(n);
    };
    for (const s of (Array.isArray((monster as any)?.Spells) ? (monster as any).Spells : [])) push((s as any)?.Id);
    for (const g of (Array.isArray((monster as any)?.Grades) ? (monster as any).Grades : [])) push((g as any)?.StartingSpell?.Id);
    return [...seen];
}

/**
 * Objets de butin d'un avis (DofusDB `drops[].objectId`) — la « preuve de chasse » est l'objet
 * portant le nom de l'avis, délivré sous critères de quête (`Drops[0].Criteria`).
 */
export function bountyDropObjectIds(monster: unknown): number[] {
    const seen = new Set<number>();
    for (const d of (Array.isArray((monster as any)?.drops) ? (monster as any).drops : [])) {
        const id = Math.floor(Number((d as any)?.objectId) || 0);
        if (id > 0) seen.add(id);
    }
    return [...seen];
}

/**
 * Libellés des **critères de quête** d'un avis (texte RÉEL de Dofensive, jamais reformulé) :
 * aplati depuis `Drops[].Criteria` (conditions « On recherche … », « Posséder Touflage », …).
 */
export function bountyCriteriaLabels(monster: unknown): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const drop of (Array.isArray((monster as any)?.Drops) ? (monster as any).Drops : [])) {
        for (const group of (Array.isArray((drop as any)?.Criteria) ? (drop as any).Criteria : [])) {
            for (const cond of (Array.isArray(group) ? group : [group])) {
                const label = String((cond as any)?.Name ?? "").trim();
                if (!label || seen.has(label)) continue;
                seen.add(label);
                out.push(label);
            }
        }
    }
    return out;
}

/**
 * Un avis Dofensive est-il **prouvé** ? (`Race.Name` = « Avis de recherche » **ou**
 * `Family.Id` = 27 « Créatures de quête ».) Sans preuve, l'entrée n'est pas servie comme avis.
 */
export function isProvenBounty(monster: unknown): boolean {
    const raceName = (monster as any)?.Race?.Name ?? (monster as any)?.raceName ?? null;
    const familyId = Math.floor(Number((monster as any)?.Family?.Id ?? (monster as any)?.familyId) || 0);
    return isBountyRaceName(raceName) || familyId === BOUNTY_FAMILY_ID;
}
