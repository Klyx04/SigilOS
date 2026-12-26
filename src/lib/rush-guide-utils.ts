import type { RushMilestone, RushSequence, RushActivityTag } from "@/types/rush-guide-types";
import { getJob } from "@/lib/dofus-assets";
import { QUEST_TYPE_KEYS, questTypeIconPath, type QuestTypeKey } from "@/lib/quest-type-icon";
import { normalizeAlignmentCamp, previousOrderRank } from "@/lib/rush-route";
import { normalizeOrderCode } from "@/lib/rush-order-codes";
import { isRushNonQuestBlock, isRushSequenceBannerMarker } from "@/lib/rush-block-types";
import {
  evaluatePrereqExprGroups,
  readPrereqExprGroups,
  resolvePrereqAlternative,
} from "@/lib/rush-prereq-expr";
import { getChoiceGroup } from "@/lib/rush-choice-groups";
import { hasRushAlignmentVariantTag } from "@/lib/rush-alignment-variant";
const LOCAL_ASSET_PREFIXES = ["/uploads/assets-dofus/", "/assets-dofus/"];

/**
 * Un id d objet Dofus tient dans un Int32 positif. Mesure du 22/11/2026 : 60 tags
 * « Kamas » portent `10000000001`, un marqueur editorial et non un id — le resoudre
 * produisait un 404 puis un placeholder. Aucune URL ne doit etre construite pour lui.
 */
export function isResolvableItemId(id?: string | number | null): boolean {
  if (id == null || id === "") return false;
  const raw = String(id);
  if (!/^\d+$/.test(raw)) return false;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
}

/**
 * 🛡️ Résolution locale-first des images d'items (comme ItemSearchPanel).
 *
 * Priorité (autonomie) :
 * 1. Chemin local déjà fourni (WebP siphonné) -> servi en STATIQUE direct
 *    (0 appel proxy, 0 dépendance DofusDB).
 * 2. `id` numérique connu -> on tente directement le WebP local siphonné
 *    `/uploads/assets-dofus/items/{id}.webp` (indépendant si le fichier existe).
 * 3. `id` non numérique / inconnu -> proxy `/api/assets-dofus/items/{id}` qui
 *    siphonne à la volée depuis DofusDB (fallback).
 * 4. Sinon URL distante telle quelle.
 *
 * Helper PUR (client-safe) partagé overlay + dashboard.
 */
export const KAMAS_ICON_PATH = "/assets/dofus/icons/kamas.png";

function isKamasLabel(name?: string | null): boolean {
  return (
    typeof name === "string" &&
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase() === "kamas"
  );
}

export function resolveItemImage(
  id?: string | number | null,
  imageUrl?: string | null,
  name?: string | null
): string {
  // 1) Chemin local connu -> statique direct.
  if (imageUrl && LOCAL_ASSET_PREFIXES.some((p) => imageUrl.startsWith(p))) {
    return imageUrl;
  }
  // 1 bis) Kamas : les tags portent un marqueur éditorial (10000000001) sans image
  // exploitable → icône officielle du jeu (jamais le picto « ressources » par défaut).
  if (isKamasLabel(name) && !imageUrl) return KAMAS_ICON_PATH;
  // 2) id numérique -> WebP local siphonné (autonome).
  if (isResolvableItemId(id)) {
    return `/uploads/assets-dofus/items/${id}.webp`;
  }
  // 2 bis) id numerique HORS BORNES = marqueur editorial : aucune URL possible.
  if (id != null && id !== "" && /^\d+$/.test(String(id))) return imageUrl || "";
  // 3) id non numérique -> proxy (fallback ?url=).
  if (id != null && id !== "") {
    const q = imageUrl ? `?url=${encodeURIComponent(imageUrl)}` : "";
    return `/api/assets-dofus/items/${id}${q}`;
  }
  // 4) URL distante / vide.
  return imageUrl || "";
}

/**
 * URL de secours (proxy) pour une image d'item — à utiliser comme `onError` /
 * fallback quand `resolveItemImage` pointe vers un WebP local absent. Le proxy
 * `/api/assets-dofus/items/{id}` sert le WebP localisé ou le siphonne à la
 * volée depuis DofusDB (auto-healing), puis renvoie un placeholder (jamais 404).
 */
export function getItemImageFallback(
  id?: string | number | null,
  imageUrl?: string | null,
  name?: string | null
): string {
  if (isKamasLabel(name) && !imageUrl) return KAMAS_ICON_PATH;
  if (id != null && id !== "" && /^\d+$/.test(String(id)) && !isResolvableItemId(id)) return imageUrl || "";
  if (id != null && id !== "") {
    // On ne passe jamais un chemin local comme source distante (ce n'est pas un URL).
    const remote = imageUrl && !imageUrl.startsWith("/") ? imageUrl : null;
    const q = remote ? `?url=${encodeURIComponent(remote)}` : "";
    return `/api/assets-dofus/items/${id}${q}`;
  }
  return imageUrl || "";
}

/**
 * Picto « Ressources » du jeu — SOURCE UNIQUE des trois surfaces (guide interne,
 * guide public, overlay PiP).
 *
 * Mesure du 08/10/2026 (`sharp`, pixels opaques seulement, sonde `src/temp/`) :
 *  · `/assets/nav/resources.png` = tracé **255,255,255** (blanc pur) ⇒ invisible
 *    en thème clair (guide public + overlay `.light`) : jamais utilisable ici ;
 *  · `/assets/dofus/modules/resources.png` = tracé **121,130,53** + contours
 *    sombres ⇒ lisible en clair ET en sombre. C'est le picto du module
 *    « Ressources » du jeu, déjà utilisé par `RushOverlayHeader`.
 *
 * Demande user du 08/10/2026 : « ajouter la vraie icône ressources et non un
 * placeholder » — le carré Lucide `Package` faisait diverger les trois surfaces.
 */
export const RUSH_RESOURCES_PICTO = "/assets/dofus/modules/resources.png";

/**
 * Métadonnées graphiques des tags d'activité Rush Sylvestre.
 *
 * Pictos : ce sont les pictos RÉELS du jeu (art Ankama coloré), importés par
 * `refonte-guide-sylvestre/import-dofus-pictos.mjs` vers
 * `public/assets/dofus-ui/pictos/`. Les masques blancs de `icons_assets_*` sont
 * volontairement écartés : invisibles en thème clair. `imagePath` est la source
 * unique — vue publique, overlay et GOD le lisent ici.
 */
export const RUSH_ACTIVITY_TAG_CONFIG: Record<
  string,
  { label: string; color: string; imagePath: string }
> = {
  combat_tactique: {
    label: "Combat Tactique",
    color: "#ef4444",
    imagePath: "/assets/dofus-ui/pictos/combat-tactique.png",
  },
  combat_vagues: {
    label: "Combat à vagues",
    color: "#3b82f6",
    imagePath: "/assets/dofus-ui/pictos/combat-vagues.png",
  },
  songes: {
    label: "Songes",
    color: "#8b5cf6",
    imagePath: "/assets/dofus-ui/pictos/songes.png",
  },
  combat_solo: {
    label: "Combat Solo",
    color: "#f43f5e",
    imagePath: "/assets/dofus-ui/pictos/combat-solo.png",
  },
  combat_plusieurs: {
    label: "Combat à plusieurs",
    color: "#a855f7",
    imagePath: "/assets/dofus-ui/pictos/combat-plusieurs.png",
  },
  plusieurs_personnes: {
    label: "Multi joueurs",
    color: "#10b981",
    imagePath: "/assets/dofus-ui/pictos/plusieurs-personnes.png",
  },
  contrainte_horaire: {
    label: "Horaire Spécifique",
    color: "#f59e0b",
    imagePath: "/assets/dofus-ui/pictos/contrainte-horaire.png",
  },
  donjon: {
    label: "Donjon requis",
    color: "#3b82f6",
    imagePath: "/assets/dofus-ui/pictos/donjon.png",
  },
  sort: {
    label: "Sort requis",
    color: "#ec4899",
    imagePath: "/assets/dofus-ui/pictos/sort.png",
  },
  metier: {
    label: "Métier requis",
    color: "#eab308",
    imagePath: "/assets/dofus-ui/pictos/metier.png",
  },
  quest_group: {
    label: "À faire ensemble",
    color: "#f59e0b",
    imagePath: "/assets/dofus-ui/pictos/plusieurs-personnes.png",
  },
  solver: {
    label: "Solver",
    color: "#10b981",
    imagePath: "/assets/icons/dofusdb.png",
  },
};

/**
 * Normalise le chemin d'icône pour un métier donné.
 * Les pictos de métier (art Ankama 64×64, un par profession) vivent dans
 * `public/assets/rush-sylvestre/` ; sans nom, on retombe sur le picto générique
 * « professions » du référentiel partagé (haches croisées), pas sur un métier
 * particulier.
 */
export function getMetierIconPath(metierName?: string): string {
  if (!metierName) return RUSH_ACTIVITY_TAG_CONFIG.metier.imagePath;
  // Le libelle porte parfois un suffixe editorial (« Eleveur . Etre Eleveur 20 »).
  // Mesure : le chemin construit avec le libelle entier repondait 404 alors que
  // `/assets/rush-sylvestre/eleveur.png` existe. On ne garde que le metier.
  const base = String(metierName).split(/[.,:|·]/)[0]?.trim() || "";
  const job = getJob(base) ?? getJob(String(metierName).trim());
  const normalized = (job?.name || base || String(metierName))
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ç/g, "c")
    .trim();
  if (!normalized) return RUSH_ACTIVITY_TAG_CONFIG.metier.imagePath;
  return `/assets/rush-sylvestre/${normalized}.png`;
}

/**
 * Métiers requis AGRÉGÉS sur tout le guide (tags `metier` de toutes les séquences),
 * dédupliqués par id canonique, avec le niveau max rencontré.
 * Utilisé par le GOD (aperçu) et la modale de lancement (détection).
 */
export function getGuideMetiersRequires(
  milestones: RushMilestone[]
): { id: string; name: string; level: number }[] {
  const seen = new Map<string, { id: string; name: string; level: number }>();
  for (const ms of milestones) {
    for (const seq of ms.sequences) {
      for (const tag of (seq.activityTags || []) as RushActivityTag[]) {
        if (tag.type !== "metier" || !tag.name) continue;
        const job = getJob(tag.name);
        const id = job?.id || tag.name.trim().toLowerCase();
        const name = job?.name || tag.name;
        const level = typeof tag.level === "number" ? tag.level : 200;
        const cur = seen.get(id);
        if (!cur || level > cur.level) seen.set(id, { id, name, level });
      }
    }
  }
  return [...seen.values()];
}

/**
 * Détecte si une séquence est purement informative (non cochable, pas de progression)
 *
 * Le paramètre est **structurel** (le seul champ lu est `activityTags`) : les surfaces
 * partagent la règle mais pas leurs types de séquence (le rail `RushChapterSidebar` et
 * `RushTimelineClient` portent leur propre copie du type, sans `order`). Une signature
 * `RushSequence` obligerait ces appelants à caster — la règle doit rester la même pour
 * toutes les surfaces, sans cast.
 *
 * Depuis le 22/11/2026, la règle couvre aussi un **bandeau de séquence** : le tag
 * dédié `sequence_banner` (kind `combat_tactique` / `combat_semi_tactique`) posé
 * entre deux quêtes. ⚠️ Le tag `combat_tactique` SEUL reste une quête cochable : c'est
 * le marqueur « cette quête comporte un combat tactique », pas un bandeau.
 */
export function isInfoSequence(
  seq: { activityTags?: ReadonlyArray<{ type?: string | null; kind?: string | null }> | null } | null | undefined
): boolean {
  if (!seq) return false;
  if (!Array.isArray(seq.activityTags)) return false;
  return seq.activityTags.some((tag) => isRushSequenceBannerMarker(tag));
}

/** Les types de blocs qui ne sont PAS des étapes : rien à cocher, pas de « n/N ». */
export const NON_CHECKABLE_BLOCK_TYPES = [
  "SEPARATEUR",
  "INFO",
  "DOFUS_OBTAINED",
  // Bandeaux Combat : un bloc de ce type n'est pas une étape (0/0 interdit).
  // ⚠️ La source de vérité reste `isRushNonQuestBlock` (bloc-types) — voir plus bas.
  "COMBAT_TACTIQUE",
  "COMBAT_SEMI_TACTIQUE",
] as const;

/**
 * Un bloc qui n'est pas une étape : séparateur, encart CONSEIL/TIPS, « Dofus obtenu ».
 * Il n'a **aucune progression** — donc il ne peut jamais être « fait », ni être sauté
 * comme tel par une navigation, ni compter dans une numérotation de chapitres.
 *
 * SOURCE UNIQUE : la même règle pilote le selecteur d'étapes de l'overlay, son
 * `defaultMsIndex`, son `goToNextMs` et sa numérotation de chapitres.
 */
export function isNonCheckableBlock(
  ms: Pick<RushMilestone, "type"> | null | undefined
): boolean {
  if (!ms) return false;
  // Règle PARTAGÉE (bloc-types) : séparateur, conseil, bandeaux Combat, « Dofus obtenu ».
  // La liste locale ci-dessus n'existe que pour la lecture historique ; toute nouvelle
  // surface doit appeler cette fonction, jamais comparer un type à la main.
  return isRushNonQuestBlock(ms.type);
}

/**
 * Table `id → rang` des CHAPITRES du guide (blocs cochables), bandeaux exclus.
 *
 * 🎯 Mesure du 12/11/2026 : les deux guides navigateur numérotaient chacun à leur
 * façon — le guide membre avec `msIdx + 1`, c'est-à-dire le rang **dans le chapitre**
 * (sa liste ne porte que les blocs d'un chapitre), le guide public avec
 * `milestones.indexOf(ms) + 1`, c'est-à-dire le rang **bandeaux compris**. Deux
 * numérotations différentes pour le même guide, et des numéros qui sautaient dès
 * qu'un séparateur ou un encart s'intercalait. L'overlay suivait déjà la bonne règle.
 *
 * 🛡️ SOURCE UNIQUE : construite sur `isNonCheckableBlock`, et `rushChapterPosition`
 * en dérive — une liste n'a donc pas à rappeler la règle ligne par ligne (O(n), pas
 * O(n²)), et les deux surfaces lisent la MÊME table.
 */
export function rushChapterNumbers(
  blocks: ReadonlyArray<Pick<RushMilestone, "id" | "type">>
): ReadonlyMap<string, number> {
  const numbers = new Map<string, number>();
  let position = 0;
  for (const block of blocks) {
    if (isNonCheckableBlock(block)) continue;
    position += 1;
    numbers.set(block.id, position);
  }
  return numbers;
}

/**
 * Position d'un bloc dans la numérotation des CHAPITRES (les blocs non cochables ne
 * sont pas numérotés : sinon « Chapitre 12 / 45 » compterait des bandeaux).
 *
 * @returns `index` = rang 1-based du bloc s'il est cochable, `0` sinon ; `total` = nombre
 *          de chapitres (blocs cochables) du guide.
 */
export function rushChapterPosition(
  blocks: ReadonlyArray<Pick<RushMilestone, "id" | "type">>,
  msId: string | null | undefined
): { index: number; total: number } {
  const numbers = rushChapterNumbers(blocks);
  return { index: (msId ? numbers.get(msId) : 0) ?? 0, total: numbers.size };
}

/**
 * Extrait la coordonnée d'une séquence (pos_tag > titre > tips > note).
 * Ordre de priorité aligné sur l'édition GOD : le tag technique `pos_tags`
 * (saisi « x, y ; … ») est la source de vérité, puis on retombe sur le titre,
 * les tips et la note (qui peuvent contenir « [x, y] »).
 */
export function getSequenceCoord(seq: RushSequence | null | undefined) {
  if (!seq) return null;
  const posTag = (seq.activityTags || []).find((t) => t.type === "pos_tags") as
    | { name?: unknown; worldId?: unknown; allowZaap?: unknown; mapId?: unknown }
    | undefined;
  const posStr = posTag?.name ? String(posTag.name) : null;
  const parsed =
    parseCoordinates(posStr || "") ||
    parseCoordinates(seq.subGuideName || "") ||
    parseCoordinates(seq.tips || "") ||
    parseCoordinates(seq.note || "") ||
    null;
  if (!parsed) return null;
  // Le monde vit dans le TAG (`pos_tags.worldId`) : 527 positions sur 527 le portent,
  // mais `parseCoordinates` ne lit que le texte `[x, y]`. Sans cette fusion, l interface
  // retombait sur « monde 1 » par defaut — un sous-monde faux annonce comme vrai.
  const tagWorld =
    typeof posTag?.worldId === "number" && Number.isSafeInteger(posTag.worldId)
      ? posTag.worldId
      : undefined;
  const worldId = tagWorld ?? parsed.worldId;
  return {
    ...parsed,
    ...(worldId !== undefined ? { worldId } : {}),
    allowZaap: posTag?.allowZaap === true,
    ...(typeof posTag?.mapId === "number" && Number.isSafeInteger(posTag.mapId) && posTag.mapId > 0 && posTag.mapId <= 2147483647
      ? { mapId: posTag.mapId }
      : {}),
  };
}

/**
 * Coordonnée à afficher sur l'en-tête d'un **bloc** du guide interne.
 *
 * Parité guide public : côté public, chaque quête porte sa position à côté de son nom.
 * Côté interne, un bloc replié ne montrait que son titre et `0 / 1 étapes` — impossible
 * de savoir où aller sans déplier. Règle : un bloc à **une seule quête** affiche la
 * position de cette quête ; un bloc à plusieurs quêtes n'en affiche aucune (il n'existe
 * pas « une » position de bloc, on n'en invente pas).
 */
export function blockHeaderCoord(
  sequences: readonly RushSequence[] | null | undefined
): ReturnType<typeof getSequenceCoord> {
  const quests = (sequences ?? []).filter((seq) => !isInfoSequence(seq));
  if (quests.length !== 1) return null;
  return getSequenceCoord(quests[0]);
}

// ─── Alignement : camp « donné » par une quête + cascade de décoche ───────────
// Ces deux règles vivaient dans `src/lib/rush-helpers.ts`, avec le matching
// « qui peut aider » retiré le 22/10/2026 (badge interne jugé inutile, à remplacer
// plus tard par un vrai onglet de suivi entre membres). Elles n'ont rien à voir avec
// l'entraide : elles restent, au même endroit que les autres règles du guide.

/** Camp + niveau définis par une quête d'alignement (tag `alignment_set`). */
export type RushAlignmentSet = { camp: string; level: number };

/**
 * Camp porté par un tag `alignment_set` — **`camp` d'abord** (canonique), puis `name`
 * (legacy : import Tougli, exports JSON, tags écrits avant le 02/11/2026).
 *
 * Une seule source de lecture pour les 4 surfaces (badges, serveur, reset) : sans ça,
 * les 67 lignes importées avec `camp` étaient lues comme « pas d'alignement » alors que
 * `getAlignmentSet` exigeait `name` (défaut mesuré le 02/11/2026).
 */
export function alignmentTagCamp(tag: RushActivityTag | null | undefined): string | null {
  if (!tag || tag.type !== "alignment_set") return null;
  const raw = (tag as { camp?: unknown }).camp ?? (tag as { name?: unknown }).name;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/**
 * Lit le tag `alignment_set` d'une séquence : la quête « donne » cet alignement
 * (camp + niveau) quand elle est cochée. `null` si ce n'est pas une quête d'alignement.
 *
 * Le camp rendu est **normalisé** (`Bonta` → `bontarien`) pour que les libellés et les
 * comparaisons soient stables ; une valeur inconnue est rendue telle quelle (jamais
 * rattachée d'office).
 */
export function getAlignmentSet(seq: RushSequence | null | undefined): RushAlignmentSet | null {
  if (!seq || !Array.isArray(seq.activityTags)) return null;
  const tag = seq.activityTags.find((t) => t.type === "alignment_set");
  const raw = alignmentTagCamp(tag);
  if (!raw) return null;
  return {
    camp: normalizeAlignmentCamp(raw) ?? raw,
    level: typeof tag?.level === "number" ? Math.max(0, Math.min(100, tag.level)) : 0,
  };
}

/**
 * Cascade décoche : quand on décoche `targetSeqId`, on décoche aussi TOUTES les quêtes
 * qui en dépendent (directement ou transitivement via les prérequis).
 * Retourne l'ensemble des ids à décocher (cible incluse). Point fixe : tant qu'une
 * quête cochée redevient « bloquée », on la décoche.
 */
export function collectCascadeUncheck(
  targetSeqId: string,
  milestones: RushMilestone[],
  allCompletedSeqIds: Set<string>
): Set<string> {
  const completed = new Set(allCompletedSeqIds);
  completed.delete(targetSeqId);
  const cascade = new Set<string>([targetSeqId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const ms of milestones) {
      if (!ms || ms.type === "SEPARATEUR" || ms.type === "INFO" || ms.type === "DOFUS_OBTAINED") continue;
      for (const seq of ms.sequences) {
        if (!seq || cascade.has(seq.id) || !completed.has(seq.id)) continue;
        if (isSequenceBlockedByPrereqs(seq, completed, milestones)) {
          completed.delete(seq.id);
          cascade.add(seq.id);
          changed = true;
        }
      }
    }
  }
  return cascade;
}

/**
 * Analyse et extrait les coordonnées Dofus d'un texte.
 *
 * Formes reconnues (dans cet ordre) :
 *   1. canonique `[x, y]` / `[x, y, worldId]` — c'est la forme AFFICHÉE (`raw`) ;
 *   2. commande de déplacement écrite dans le texte : `/w x,y` (Dofus actuel) ou
 *      `/travel x,y` (ancienne forme, toujours reconnue à la saisie) ;
 *   3. « pos_tags » saisi au GOD sans crochets (`x, y ; x2, y2`).
 *
 * `travelCommand` est la commande COPIÉE par le presse-papier : `/w x,y`. SOURCE UNIQUE —
 * aucune surface ne fabrique cette commande à la main.
 */
export function parseCoordinates(
  text: string
): { x: number; y: number; worldId?: number; raw: string; travelCommand: string } | null {
  if (!text) return null;
  // 1) Priorité au format canonique [x, y] / [x, y, worldId] (tips, notes).
  let match = text.match(/\[\s*(-?\d+)\s*,\s*(-?\d+)(?:\s*,\s*(\d+))?\s*\]/);
  // 2) Commande de déplacement saisie telle quelle dans un texte.
  const cmdMatch = match
    ? null
    : text.match(/\/(?:w|travel)\s+(-?\d+)\s*[,;]?\s*(-?\d+)(?:\s*,\s*(\d+))?(?!\d)/i);
  if (!match && cmdMatch) match = cmdMatch;
  // 3) Repli : format « pos_tags » saisi au GOD (x, y ; x2, y2) sans crochets.
  if (!match) match = text.match(/(-?\d+)\s*,\s*(-?\d+)/);
  if (!match) return null;

  const x = parseInt(match[1], 10);
  const y = parseInt(match[2], 10);
  const worldId = match[3] ? parseInt(match[3], 10) : undefined;
  const travelCommand = worldId !== undefined ? `/travel ${x} ${y} ${worldId}` : `/travel ${x},${y}`;

  return {
    x,
    y,
    worldId,
    // Une commande ne s'affiche jamais crue : on rend la position canonique.
    raw: cmdMatch ? `[${x}, ${y}]` : match[0],
    travelCommand,
  };
}

/** Référence vers une quête prérequis d'une autre quête. */
export type RushPrereqRef = { seqId: string; milestoneId: string; name: string };

/**
 * PNJ donneur d'une séquence Rush (tag `npc` {name, npcId, imageUrl} posé en
 * God) — `null` si aucun (jamais d'invention). Source unique des 4 rendus.
 */
export function getSequenceNpc(
  seq: RushSequence | null | undefined,
): { id: number | null; name: string | null; imageUrl: string | null } | null {
  const tag = (seq?.activityTags || []).find((t) => t?.type === "npc") as
    | { name?: unknown; npcId?: unknown; imageUrl?: unknown }
    | undefined;
  if (!tag) return null;
  const name = typeof tag.name === "string" && tag.name.trim() !== "" ? tag.name.trim() : null;
  const rawId = Math.floor(Number(tag.npcId));
  const id = Number.isSafeInteger(rawId) && rawId > 0 ? rawId : null;
  const imageUrl = typeof tag.imageUrl === "string" && tag.imageUrl.trim() !== "" ? tag.imageUrl.trim() : null;
  if (!name && id === null && !imageUrl) return null;
  return { id, name, imageUrl };
}

/**
 * Détour zaap proposé pour une séquence Rush — **décision DPLN**, jamais
 * calculée pour une position sans donnée (demande user du 25/11/2026 :
 * « on ne peut pas inventer des positions avec le zaap »).
 *
 * `pos_tags.allowZaap` est posé par le siphon des positions DPLN ; `false`
 * correspond à une exclusion explicite (`[x,y!]` ou page `.no-auto-zaap`).
 * Un zaap manuel `zaapX/zaapY` saisi en God reste toujours servi.
 */
export function isZaapCopyEnabled(seq: RushSequence | null | undefined): boolean {
  const tag = (seq?.activityTags || []).find((t) => t?.type === "pos_tags") as
    | { allowZaap?: unknown; zaapX?: unknown; zaapY?: unknown }
    | undefined;
  if (tag?.allowZaap === true) return true;
  if (tag?.allowZaap === false) return false;
  return getSequenceManualZaap(seq) !== null;
}

/**
 * Zaap **manuel** d'une séquence Rush (`pos_tags.zaapX/zaapY` saisis en God) :
 * prioritaire sur le zaap auto le plus proche côté rendus. `null` si non
 * saisi (les rendus retombent alors sur l'auto quand `allowZaap` est coché).
 */
export function getSequenceManualZaap(
  seq: RushSequence | null | undefined,
): { x: number; y: number } | null {
  const tag = (seq?.activityTags || []).find((t) => t?.type === "pos_tags") as
    | { zaapX?: unknown; zaapY?: unknown }
    | undefined;
  const zx = typeof tag?.zaapX === "number" && Number.isSafeInteger(tag.zaapX) ? tag.zaapX : null;
  const zy = typeof tag?.zaapY === "number" && Number.isSafeInteger(tag.zaapY) ? tag.zaapY : null;
  if (zx === null || zy === null) return null;
  return { x: zx, y: zy };
}

/** Normalise un nom de ressource (casse, espaces) — base de la clé stable. */
const normResourceName = (name = "") => name.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Clé STABLE d'une ressource `item` du guide — celle portée par `RushResourceAgg.key`
 * (agrégation) ET stockée par les coches manuelles (base comme navigateur). Une seule
 * définition : une ressource cochée est la MÊME sur toutes les surfaces.
 */
export function rushResourceKey(tag: { id?: string | null; name?: string | null }): string {
  return `id:${tag.id ?? ""}|${normResourceName(tag.name ?? "")}`;
}

type PrereqCandidate = {
  seqId: string;
  milestoneId: string;
  /** Libellé affichable (libellé d'origine de la séquence). */
  name: string;
  /** Libellé normalisé (casse + espaces insécables). */
  label: string;
  /**
   * Groupe de choix exclusif de la cible, ou `null`. Un prérequis qui vise une
   * variante (ex. « Le magnanime ») est satisfait par **n'importe laquelle** de
   * ses sœurs : elles racontent la même étape, seul le nom change.
   */
  choiceGroup: string | null;
};

/** Index des cibles possibles d'un prérequis : les séquences des VRAIS chapitres. */
function prereqCandidates(allMilestones: RushMilestone[]): PrereqCandidate[] {
  const out: PrereqCandidate[] = [];
  for (const ms of allMilestones) {
    if (ms.type === "SEPARATEUR" || ms.type === "INFO") continue;
    for (const seq of ms.sequences) {
      out.push({
        seqId: seq.id,
        milestoneId: ms.id,
        name: seq.subGuideName || seq.subGuideRef || seq.id,
        label: normPrereqName(seq.subGuideName || seq.subGuideRef),
        choiceGroup: getChoiceGroup(seq),
      });
    }
  }
  return out;
}

/**
 * La cible d'un prérequis est-elle satisfaite par une **variante sœur** ?
 *
 * Mesure du 25/11/2026 : « Supermilicien » porte `prereq_text: "Le magnanime"` et
 * « Contre-espion » porte `prereq_text: "Les ordres sont-ils les ordres ?"`. Sans
 * cette règle, un joueur qui choisit « Les kamas résolvent tout » (ou « On m'appelle
 * l'Escargot ») resterait bloqué à vie sur la quête suivante.
 */
function isPrereqSatisfiedByChoice(
  hit: PrereqCandidate,
  allMilestones: RushMilestone[],
  completed: Set<string>
): boolean {
  if (!hit.choiceGroup) return false;
  const milestone = allMilestones.find((ms) => ms.id === hit.milestoneId);
  if (!milestone) return false;
  return milestone.sequences.some(
    (seq) => getChoiceGroup(seq) === hit.choiceGroup && completed.has(seq.id)
  );
}

/** Un succès attaché à une quête (tag `succes` : id officiel, nom, icône du client). */
export type RushSuccessRef = { id: string | null; name: string; iconId: number | null };

/**
 * Succès portés par une séquence — **jamais une coche** : le succès est un groupe de quêtes.
 * Une valeur illisible est écartée (jamais devinée), comme partout dans le module.
 */
export function getSequenceSuccesses(
  seq: { activityTags?: unknown } | null | undefined
): RushSuccessRef[] {
  const tags = Array.isArray(seq?.activityTags) ? (seq!.activityTags as Array<Record<string, unknown>>) : [];
  const out: RushSuccessRef[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    if (tag?.type !== "succes") continue;
    const name = typeof tag.name === "string" ? tag.name.trim().slice(0, 200) : "";
    const id = typeof tag.id === "string" ? tag.id.trim().slice(0, 64) : "";
    if (!name && !id) continue;
    const key = id || name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: id || null,
      name: name || "Succès",
      iconId: typeof tag.iconId === "number" && Number.isFinite(tag.iconId) ? tag.iconId : null,
    });
  }
  return out;
}

/**
 * Une quête du guide, telle que la fiche d'un succès la liste.
 * `sequenceId` permet de **sauter** vers la quête (la fiche la rend cliquable) et
 * de rattacher la validation d'un succès aux séquences réelles du guide.
 */
export type RushGuideQuestRef = {
  id: number;
  name: string;
  done: boolean;
  sequenceId?: string;
};

/**
 * Résout UN tag `prereq_text` vers sa séquence cible.
 *
 * **L'id d'abord** (T-2c) : un tag qui porte un id ne dépend plus du libellé, donc
 * renommer une quête dans le studio God ne casse plus ses prérequis.
 * **Fail-closed** : un id fourni mais introuvable ⇒ `null` — on ne devine pas par nom
 * (un id périmé doit se voir, pas retomber silencieusement sur un homonyme).
 * Sans id (tags historiques), on garde l'ordre historique : nom exact, puis partiel.
 */
function resolvePrereqTag(
  tag: { id?: string | null; name?: string | null },
  candidates: PrereqCandidate[]
): PrereqCandidate | null {
  const wantedId = (tag.id ?? "").trim();
  if (wantedId) return candidates.find((c) => c.seqId === wantedId) ?? null;

  const wanted = normPrereqName(tag.name);
  if (!wanted) return null;
  return (
    candidates.find((c) => c.label === wanted) ??
    candidates.find((c) => c.label.includes(wanted)) ??
    null
  );
}


/**
 * Retourne les quêtes prérequis d'une séquence.
 *
 * Deux sources, **une seule liste** :
 *  1. le tag `prereq_text` (résolu par **id** puis par libellé, indépendant de la
 *     complétion) ;
 *  2. la **chaîne des rangs** (L2) : le rang N d'un Ordre exige le rang N−1
 *     (`previousOrderRank`). Les 30 quêtes d'Ordre ne portent aucun tag : sans cette
 *     seconde source, la carte bloquée affichait « 0 prérequis à terminer » et le
 *     joueur ne savait pas quoi faire.
 */
export function getPrereqRefs(seq: RushSequence | null | undefined, allMilestones: RushMilestone[]): RushPrereqRef[] {
  if (!seq) return [];

  const out: RushPrereqRef[] = [];
  const seen = new Set<string>();

  const tags = Array.isArray(seq.activityTags)
    ? seq.activityTags.filter((tag) => tag.type === "prereq_text")
    : [];
  if (tags.length) {
    const candidates = prereqCandidates(allMilestones);
    for (const tag of tags) {
      const hit = resolvePrereqTag(tag, candidates);
      if (!hit || hit.seqId === seq.id || seen.has(hit.seqId)) continue;
      seen.add(hit.seqId);
      out.push({ seqId: hit.seqId, milestoneId: hit.milestoneId, name: hit.name });
    }
  }

  const rankRef = previousOrderRank(seq, allMilestones);
  if (rankRef && rankRef.seqId !== seq.id && !seen.has(rankRef.seqId)) {
    seen.add(rankRef.seqId);
    out.push(rankRef);
  }

  return out;
}

/**
 * Résout la CIBLE d'un prérequis vers la séquence à ouvrir.
 *
 * **T-2c** : le tag `prereq_text` porte désormais un **id** stable (écrit par le studio
 * God). La résolution est donc : **id** d'abord, puis libellé (tags historiques) —
 * nom exact, puis nom partiel. Un id fourni mais introuvable renvoie `null` :
 * on ne devine pas (fail-closed), sinon un id périmé viserait un homonyme.
 *
 * Fonction PURE (exportée pour les tests) : `null` quand rien ne correspond.
 */
export function resolvePrereqTarget(
  name: string | null | undefined,
  allMilestones: RushMilestone[],
  id?: string | null
): { seqId: string; milestoneId: string } | null {
  const hit = resolvePrereqTag({ id, name }, prereqCandidates(allMilestones));
  return hit ? { seqId: hit.seqId, milestoneId: hit.milestoneId } : null;
}

/** Normalisation d'un libellé de prérequis : espaces (dont insécables), casse. */
function normPrereqName(value: string | null | undefined): string {
  return (value ?? "").replace(/\u00a0/g, " ").trim().toLowerCase();
}

/** Camp d'alignement d'une séquence : `alignReq` d'abord, sinon le tag `alignment_set`. */
function alignmentCampOf(seq: RushSequence): string | null {
  const raw = (seq.alignReq ?? "").trim();
  if (raw) return raw;
  const tags = Array.isArray(seq.activityTags) ? seq.activityTags : [];
  return alignmentTagCamp(tags.find((t) => t.type === "alignment_set"));
}

/**
 * **Compteur** de quêtes d'alignement validées pour une cité.
 *
 * C'est lui qui remplace la « tranche » : il se met à jour en cochant, sans aucune
 * saisie. Les quêtes d'Ordre au palier N exigent `count >= N` (20/40/60/80/100).
 */
export function alignmentCountForCamp(
  allMilestones: RushMilestone[],
  completedSeqIds: Set<string>,
  camp: string | null | undefined
): number {
  const wanted = normalizeAlignmentCamp(camp);
  if (!wanted) return 0;
  let count = 0;
  // Une étape à choix (variantes exclusives) compte UNE fois même si plusieurs
  // variantes ont été cochées dans d'anciennes données.
  const seenChoiceGroups = new Set<string>();
  for (const ms of allMilestones) {
    for (const seq of ms.sequences || []) {
      if (!completedSeqIds.has(seq.id)) continue;
      // Une quête d'ORDRE porte aussi `alignReq` : elle ne compte PAS dans la série de
      // cité. Sans cette exclusion, 15 quêtes d'Ordre gonflaient le palier de 15
      // (défaut mesuré le 02/11/2026 : 15 quêtes de rang 5 cochées « débloquaient » le
      // palier 100 sans les 100 quêtes de cité).
      if ((seq.alignOrderCode ?? "").trim()) continue;
      // Variante d'alignement hors série (La destinée / La fatalité) : filtrée par la
      // route, jamais comptée dans les 100/102 quêtes de cité.
      if (hasRushAlignmentVariantTag(seq)) continue;
      if (normalizeAlignmentCamp(alignmentCampOf(seq)) !== wanted) continue;
      const group = getChoiceGroup(seq);
      if (group) {
        const key = `${ms.id}::${group}`;
        if (seenChoiceGroups.has(key)) continue;
        seenChoiceGroups.add(key);
      }
      count += 1;
    }
  }
  return count;
}

/**
 * Une séquence est-elle bloquée ? Trois verrous, dans cet ordre :
 *  1. **palier de cité** (`alignLevelReq` = 20/40/60/80/100 validé par le compteur) ;
 *  2. **chaîne des rangs** (L2) : le rang N d'un Ordre exige le rang N−1 ;
 *  3. **prérequis explicites** (`prereq_text`), résolus par id puis par libellé.
 *
 * `false` dès qu'aucun des trois ne s'applique ou que tout est satisfait — un prérequis
 * introuvable ne bloque jamais à vie (il est signalé dans le studio God).
 */
export function isSequenceBlockedByPrereqs(
  seq: RushSequence,
  allCompletedSeqIds: Set<string>,
  allMilestones: RushMilestone[]
): boolean {
  if (!seq) return false;

  // 1. Verrou de palier : une quête d'Ordre au palier N exige N quêtes de cité
  //    validées. Il est vérifié AVANT les tags : une quête d'Ordre n'en porte pas.
  const levelReq = seq.alignLevelReq ?? 0;
  if (levelReq > 0) {
    const count = alignmentCountForCamp(allMilestones, allCompletedSeqIds, alignmentCampOf(seq));
    if (count < levelReq) return true;
  }

  // 2. Chaîne des rangs (L2) : le rang N d'un Ordre exige le rang N−1 validé. Comme le
  //    verrou de palier, il est vérifié AVANT les tags — les quêtes d'Ordre n'en portent
  //    aucun (mesure du 02/11/2026 : 0 `prereq_text` sur les 30).
  const rankRef = previousOrderRank(seq, allMilestones);
  if (rankRef && !allCompletedSeqIds.has(rankRef.seqId)) return true;

  // 3. Groupes « au choix » (`prereq_expr`) : au moins une alternative par groupe.
  //    Une alternative hors guide est **non vérifiable** : elle ne bloque jamais.
  const choiceGroups = readPrereqExprGroups(seq);
  if (choiceGroups.length > 0) {
    const evaluation = evaluatePrereqExprGroups(
      choiceGroups,
      (alternative) => resolvePrereqAlternative(alternative, allMilestones),
      (seqId) => allCompletedSeqIds.has(seqId)
    );
    if (evaluation.blocked) return true;
  }

  // 4. Prérequis explicites (`prereq_text`), tous requis (ET).
  const tags = Array.isArray(seq.activityTags)
    ? seq.activityTags.filter((tag) => tag.type === "prereq_text")
    : [];
  if (!tags.length) return false;

  const candidates = prereqCandidates(allMilestones);
  for (const tag of tags) {
    const hit = resolvePrereqTag(tag, candidates);
    if (!hit || hit.seqId === seq.id) continue;
    // Cible connue et non cochée ⇒ bloqué, SAUF si une variante sœur de la même étape
    // exclusive est validée (elles sont interchangeables). Un prérequis introuvable ne
    // bloque pas : il est signalé dans le studio, il ne peut pas verrouiller à vie.
    if (
      !allCompletedSeqIds.has(hit.seqId) &&
      !isPrereqSatisfiedByChoice(hit, allMilestones, allCompletedSeqIds)
    ) {
      return true;
    }
  }
  return false;
}

/** Cible du bouton « prochaine quête d'alignement » d'une carte bloquée par le palier. */
export type RushNextAlignmentQuest = {
  seqId: string;
  milestoneId: string;
  name: string;
};

/**
 * **Prochaine quête de CITE** à faire pour débloquer un palier d'Ordre.
 *
 * Mesure du 25/11/2026 : une carte « Encore 16 quêtes de cité (84/100) » laissait le
 * joueur sans geste. On cherche la première quête de la **même cité**, hors Ordre,
 * non validée, de préférence **non bloquée** par ses propres prérequis (sinon la
 * première non validée). Aucun identifiant en dur : tout vient du guide et de la
 * progression. `null` quand il n'y a plus rien à faire.
 */
export function findNextAlignmentCityQuest(
  seq: Pick<RushSequence, "id" | "alignReq" | "alignOrderCode">,
  allMilestones: RushMilestone[],
  completed: Set<string>
): RushNextAlignmentQuest | null {
  const camp = normalizeAlignmentCamp(seq.alignReq);
  if (!camp) return null;

  const candidates: RushNextAlignmentQuest[] = [];
  for (const ms of allMilestones) {
    for (const candidate of ms.sequences || []) {
      if (candidate.id === seq.id) continue;
      if (completed.has(candidate.id)) continue;
      if (normalizeAlignmentCamp(candidate.alignReq) !== camp) continue;
      // Une quête d'Ordre n'est jamais la « prochaine quête de cité ».
      if ((candidate.alignOrderCode ?? "").trim()) continue;
      // Une variante d'alignement hors série (La destinée / La fatalité) non plus.
      if (hasRushAlignmentVariantTag(candidate)) continue;
      // ⚠️ Une variante d'étape à choix (Brak 55/66) n'est PAS une quête de cité à
      // faire : elle est exclusive, une seule est jouée. Sans ce filtre, le bouton
      // envoyait le joueur sur « Les kamas résolvent tout » alors qu'il avait déjà
      // coché « Le magnanime » (mesure du 25/11/2026).
      if (getChoiceGroup(candidate)) continue;
      candidates.push({
        seqId: candidate.id,
        milestoneId: ms.id,
        name: candidate.subGuideName || candidate.subGuideRef || candidate.id,
      });
    }
  }
  if (candidates.length === 0) return null;

  // Le premier candidat actionnable est le plus utile ; si tous sont bloqués par
  // leur propre chaîne, on renvoie le premier pour ne pas laisser un bouton mort.
  for (const candidate of candidates) {
    const target = allMilestones
      .find((ms) => ms.id === candidate.milestoneId)
      ?.sequences.find((s) => s.id === candidate.seqId);
    if (target && !isSequenceBlockedByPrereqs(target, completed, allMilestones)) return candidate;
  }
  return candidates[0];
}

/**
 * Trouve la prochaine séquence actionnable du guide en appliquant la priorité :
 * 1. Bookmark actif non terminé et non bloqué
 * 2. Première séquence non terminée, non-info et non bloquée par un prérequis
 */
export function findNextActionableSequence(
  milestones: RushMilestone[],
  completedSeqIds: Set<string>,
  bookmarkedSeqId?: string | null
): { milestone: RushMilestone; sequence: RushSequence } | null {
  // 1. Si un bookmark est défini
  if (bookmarkedSeqId) {
    for (const milestone of milestones) {
      if (milestone.type === "SEPARATEUR" || milestone.type === "INFO") continue;
      const seq = milestone.sequences.find((s) => s.id === bookmarkedSeqId);
      if (seq && !completedSeqIds.has(seq.id) && !isInfoSequence(seq)) {
        return { milestone, sequence: seq };
      }
    }
  }

  // 2. Sinon, première séquence non terminée et non bloquée
  for (const milestone of milestones) {
    if (milestone.type === "SEPARATEUR" || milestone.type === "INFO") continue;
    for (const sequence of milestone.sequences) {
      if (
        !completedSeqIds.has(sequence.id) &&
        !isInfoSequence(sequence) &&
        !isSequenceBlockedByPrereqs(sequence, completedSeqIds, milestones)
      ) {
        return { milestone, sequence };
      }
    }
  }

  return null;
}

/**
 * Formatage standardisé des libellés de progression avec unités explicites
 */
export function formatProgressLabel(
  completed: number,
  total: number,
  unit: "étapes" | "quêtes" | "jalons" | "blocs" = "étapes"
): string {
  return `${completed} / ${total} ${unit}`;
}

/**
 * Résout l'icône d'une séquence Rush.
 * - Clé de type de quête (`principale`, `repetable-event`, … — `QUEST_TYPE_KEYS`)
 *   → sprite siphonné du client (`questTypeIconPath`, `src/lib/quest-type-icon.ts`).
 * - Clé preset (ex. "serie-de-quete", "icone-succes", "ocre") → `/assets/icons/<clé>.png`
 * - URL absolue ou chemin relatif (import d'image via upload) → renvoyée telle quelle
 * - Vide/null → null
 */
export function resolveRushSeqIcon(icon?: string | null | undefined): string | null {
  if (!icon) return null;
  const trimmed = icon.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) return trimmed;
  if ((QUEST_TYPE_KEYS as readonly string[]).includes(trimmed)) {
    return questTypeIconPath(trimmed as QuestTypeKey);
  }
  return `/assets/icons/${trimmed}.png`;
}

/**
 * Blocs qui n'appartiennent à AUCUN chapitre du guide : ils vivent ENTRE les chapitres
 * (séparateur visuel, encart d'information, bannière d'obtention de Dofus). Le studio GOD
 * les range donc hors du tri par chapitre.
 */
export const OUTSIDE_CHAPTER_BLOCK_TYPES = ["SEPARATEUR", "INFO", "DOFUS_OBTAINED"] as const;

/**
 * Où INSÉRER un nouveau bloc dans la liste ordonnée du studio GOD (même règle que le
 * glisser-déposer, appliquée à la création).
 *
 * Motif du correctif (mesuré le 20/09/2026) : un bloc créé arrivait **toujours en fin de
 * guide** (`order = nombre de blocs`) — donc hors de son chapitre et à l'autre bout du
 * scroll, à remonter à la main. On se place désormais :
 *   · bloc hors chapitre (séparateur, encart, bannière) → **à la fin** (il n'a pas de rang
 *     de chapitre à respecter) ;
 *   · bloc d'un chapitre → **après le dernier bloc de ce chapitre** ;
 *   · chapitre encore inexistant → **avant le premier bloc d'un chapitre supérieur** (les
 *     chapitres restent croissants), sinon à la fin.
 *
 * Le tableau reçu doit être **ordonné** (l'appelant passe la liste triée par `order`).
 * Retour : l'index d'insertion (`0` = en tête, `ordered.length` = en fin).
 */
export function findMilestoneInsertIndex(
  ordered: { type?: string | null; chapter?: number | null }[],
  target: { type: string; chapter: number }
): number {
  const isOutside = (type?: string | null) =>
    (OUTSIDE_CHAPTER_BLOCK_TYPES as readonly string[]).includes(String(type ?? ""));

  if (isOutside(target.type)) return ordered.length;

  let lastOfChapter = -1;
  for (let i = 0; i < ordered.length; i++) {
    const ms = ordered[i];
    if (isOutside(ms.type)) continue;
    if ((ms.chapter ?? 0) === target.chapter) lastOfChapter = i;
  }
  if (lastOfChapter >= 0) return lastOfChapter + 1;

  for (let i = 0; i < ordered.length; i++) {
    const ms = ordered[i];
    if (isOutside(ms.type)) continue;
    if ((ms.chapter ?? 0) > target.chapter) return i;
  }
  return ordered.length;
}

/**
 * **Graines du reset d'alignement** — toutes les quêtes de la cité (`alignReq`), Ordre
 * compris. C'est la règle de jeu : changer de cité efface la branche de l'**ancienne**
 * cité, pas seulement les 67 quêtes qui portent le tag `alignment_set` (défaut mesuré
 * le 02/11/2026 : 67 racines sur 236).
 *
 * Camp inconnu ou « neutre » ⇒ repli sur les tags `alignment_set` : le bouton « reset »
 * historique continue de nettoyer quelque chose, même sans cité mémorisée.
 *
 * Règle PURE : aucun accès base, aucune mutation.
 */
export function alignmentResetSeeds(
  allMilestones: RushMilestone[],
  camp: string | null | undefined
): string[] {
  const wanted = normalizeAlignmentCamp(camp);
  const ids: string[] = [];
  for (const ms of allMilestones) {
    for (const seq of ms.sequences || []) {
      const isSeed = wanted
        ? normalizeAlignmentCamp(seq.alignReq) === wanted
        : Array.isArray(seq.activityTags) && seq.activityTags.some((t) => t.type === "alignment_set");
      if (isSeed) ids.push(seq.id);
    }
  }
  return ids;
}

/**
 * **Décision** du reset quand l'alignement d'un personnage change — sans toucher à la base.
 *
 * Règle de jeu : un changement de **cité** remet à zéro toute la branche quittée (cité +
 * ses Ordres + dépendants) ; un changement d'**Ordre** seul ne décoche que les 5 quêtes de
 * l'ancien Ordre. Un envoi **identique** ne décoche rien — c'est ce qui permet à
 * l'onboarding ou à une fiche de réenregistrer le profil sans perdre de progression
 * (mesure du 12/11/2026 : `updateUserProfile` acceptait `alignment` sans aucun reset).
 *
 * @returns `"camp"` pour un reset de cité, `"order"` pour un reset d'Ordre, `null` sinon.
 */
export function alignmentChangeReset(input: {
  current: { alignment?: string | null; alignmentOrder?: string | null };
  next: { alignment?: string | null; alignmentOrder?: string | null };
}): "camp" | "order" | null {
  const currentCamp = normalizeAlignmentCamp(input.current.alignment) ?? "neutre";
  const nextCamp =
    input.next.alignment === undefined
      ? currentCamp
      : normalizeAlignmentCamp(input.next.alignment) ?? "neutre";
  if (nextCamp !== currentCamp) return "camp";

  const currentOrder = (input.current.alignmentOrder ?? "").trim() || null;
  const nextOrder =
    input.next.alignmentOrder === undefined
      ? currentOrder
      : (input.next.alignmentOrder ?? "").trim() || null;
  // Sans Ordre quitté, il n'y a rien à décocher : fail-closed, on ne devine pas.
  if (currentOrder && nextOrder !== currentOrder) return "order";
  return null;
}

/**
 * **Graines du reset de changement d'ORDRE** (L2) — les 5 quêtes de l'Ordre quitté.
 *
 * Règle de jeu (`ARCHITECTURE-ALIGNEMENT-RUSH-SYLVESTRE.md` § 8.2) : changer d'Ordre
 * décoche **les 5 quêtes de l'ancien Ordre** ; le nouvel Ordre repart de son rang 1 et la
 * progression de cité n'est pas touchée.
 *
 * Pas de cascade ici, volontairement :
 *  · mesuré le 02/11/2026 — **aucun** tag `prereq_text` ne vise une quête d'Ordre, donc
 *    il n'y a aucun dépendant à décocher ;
 *  · une cascade emprunterait la **chaîne des rangs** (`previousOrderRank`) et effacerait
 *    la branche du nouvel Ordre au lieu des 5 quêtes de l'ancien.
 *
 * Cité ou Ordre inconnu ⇒ **aucune** graine (fail-closed : on ne décoche rien au hasard).
 *
 * Règle PURE : aucun accès base, aucune mutation.
 */
export function orderResetSeeds(
  allMilestones: RushMilestone[],
  camp: string | null | undefined,
  order: string | null | undefined
): string[] {
  const wantedCamp = normalizeAlignmentCamp(camp);
  const wantedOrder = normalizeOrderCode(order);
  if (!wantedCamp || !wantedOrder) return [];

  const ids: string[] = [];
  for (const ms of allMilestones) {
    for (const seq of ms.sequences || []) {
      if (normalizeOrderCode(seq.alignOrderCode) !== wantedOrder) continue;
      // L'Ordre est déjà propre à une cité ; la vérifier évite qu'une donnée mal taguée
      // fasse déborder le reset sur l'autre branche.
      if (normalizeAlignmentCamp(seq.alignReq) !== wantedCamp) continue;
      ids.push(seq.id);
    }
  }
  return ids;
}

/**
 * **Cascade de réinitialisation** d'un changement de cité.
 *
 * En jeu, refaire son alignement invalide aussi les quêtes qui **dépendent** d'une
 * quête d'alignement (prérequis), puis celles qui dépendent de celles-ci, etc.
 * On calcule la **fermeture transitive** du graphe de prérequis à partir des graines.
 *
 * Fonction PURE : aucun accès base, aucune mutation. Les cycles sont absorbés.
 */
export function cascadeResetIds(
  allMilestones: RushMilestone[],
  seedIds: Iterable<string>
): Set<string> {
  const toReset = new Set(seedIds);
  if (toReset.size === 0) return toReset;

  let grew = true;
  while (grew) {
    grew = false;
    for (const ms of allMilestones) {
      for (const seq of ms.sequences || []) {
        if (toReset.has(seq.id)) continue;
        const refs = getPrereqRefs(seq, allMilestones);
        if (refs.some((ref) => toReset.has(ref.seqId))) {
          toReset.add(seq.id);
          grew = true;
        }
      }
    }
  }
  return toReset;
}

/**
 * **S0-7 (surfaces locales) — décocher un donjon dévalide la quête.**
 *
 * Le guide public et l'overlay invité n'ont pas de serveur pour corriger l'état : c'est
 * la surface qui doit retirer la quête de ses étapes cochées. Règle pure, une seule fois
 * pour les deux surfaces (aucune copie), et sans mutation des entrées.
 *
 * Le bloc redevient « non terminé » dès qu'une de ses quêtes cochables manque — les
 * encarts informatifs (`info_sequence`) ne comptent jamais comme une étape à cocher.
 */
export function deselectSequenceFromProgress(input: {
  completedStepsByMs: Map<string, Set<string>>;
  completedIds: Set<string>;
  milestones: Array<{ id: string; sequences?: Array<{ id: string; activityTags?: unknown }> }>;
  sequenceId: string;
}): {
  completedStepsByMs: Map<string, Set<string>>;
  completedIds: Set<string>;
  /** Bloc propriétaire de la quête (`null` si la quête n'est pas dans le guide). */
  milestoneId: string | null;
  /** `false` = rien à faire (quête inconnue ou déjà décochée). */
  changed: boolean;
} {
  const { completedStepsByMs, completedIds, milestones, sequenceId } = input;

  const owner = milestones.find((m) => (m.sequences ?? []).some((s) => s.id === sequenceId));
  if (!owner) {
    return { completedStepsByMs, completedIds, milestoneId: null, changed: false };
  }

  const steps = new Set(completedStepsByMs.get(owner.id) ?? []);
  if (!steps.has(sequenceId)) {
    return { completedStepsByMs, completedIds, milestoneId: owner.id, changed: false };
  }

  steps.delete(sequenceId);
  const nextSteps = new Map(completedStepsByMs);
  nextSteps.set(owner.id, steps);

  const contentIds = (owner.sequences ?? [])
    .filter((s) => !isInfoSequence(s as { activityTags?: Array<{ type?: string | null }> }))
    .map((s) => s.id);
  const allDone = contentIds.length > 0 && contentIds.every((id) => steps.has(id));

  const nextIds = new Set(completedIds);
  if (allDone) nextIds.add(owner.id);
  else nextIds.delete(owner.id);

  return {
    completedStepsByMs: nextSteps,
    completedIds: nextIds,
    milestoneId: owner.id,
    changed: true,
  };
}

