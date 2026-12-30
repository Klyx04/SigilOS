import { Metadata } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, AlertTriangle } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { GameDataVersionBadge } from "@/components/shared/game-data-version-badge";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { JsonLd } from "@/components/shared/json-ld";
import { auth } from "@/auth";
import { getAppBaseUrl } from "@/lib/utils";
import { clampSerpDescription, composeBossTitle } from "@/lib/seo";
import { db } from "@/lib/prisma";
import { bountyIdFromLegacySlug } from "@/lib/bounty";
import { getMonsterStats, getDungeonMonsters } from "@/server/actions/game-data-actions";
import { getBossDofensiveSpells, getDofensiveDungeonForBoss } from "@/server/actions/dofensive-actions";
import { getAnomalyBossBattleMap, getAnomalyBossFamily } from "@/server/actions/anomaly-boss-actions";
import { getBountyFiche, type BountyFichePayload } from "@/server/actions/bounty-actions";
import { knownSpellIdsForMerge, mergeDofensiveSpells } from "@/lib/dofensive-spells";
import { PublicBossDetailClient, type DungeonFamily } from "./_components/PublicBossDetailClient";
import { getPublicLinkedQuests, getPublicDungeonAchievements } from "@/server/actions/public-boss-tabs-actions";
import { bossSovereigntyKey } from "@/lib/boss-sovereignty";
import { readLocalDungeonCatalogue } from "@/lib/dungeon-monsters-siphon";
import { resolveDungeonBossPair } from "@/lib/dungeon-boss-pair";
import { getMultiBossConfig } from "@/lib/dungeon-multi-boss";
import { resolveMonsterDisplayImageUrl } from "@/lib/dofus-image-url";

export const revalidate = 3600;

interface PageProps {
  params: Promise<{ dungeonId: string }>;
}

/**
 * Résolution **une seule fois par requête** (React `cache`) : `generateMetadata` et la page
 * lisent le même donjon / titan / avis (mêmes requêtes SQL, plus de doublon metadata+page).
 * Pour un avis, la ligne légère `bountyRow` garde les champs SEO exacts (dont `imageUrl` brute)
 * tandis que `bounty` porte la fiche complète locale (`getBountyFiche`) partagée avec la page.
 */
const resolveBossEntity = cache(async (key: string) => {
  // Le segment d'URL accepte le **slug** (nom du boss, ex. `/boss/tournesol-affame`)
  // ou, en repli, l'identifiant historique (CUID) : les liens déjà publiés
  // (Discord, overlays) continuent de fonctionner — la page redirige alors en 308
  // vers l'URL canonique en slug (cf. `PublicBossDetailPage`).
  const dungeon = await db.dungeon.findFirst({
    where: { OR: [{ slug: key }, { id: key }] },
  });
  const titan = dungeon
    ? null
    : await db.titan.findFirst({
        where: { OR: [{ slug: key }, { id: key }] },
      });
  // 🎯 Avis de recherche (3ᵉ repli) : lecture locale uniquement (ligne + fiche complète).
  let bountyRow: {
    name: string;
    level: number;
    imageUrl: string | null;
    zoneName: string | null;
    slug: string | null;
  } | null = null;
  let bounty: BountyFichePayload | null = null;
  if (!dungeon && !titan) {
    const [row, res] = await Promise.all([
      db.bounty.findFirst({
        where: {
          isBountyMonster: true,
          // 🔁 3ᵉ clé possible : une ANCIENNE URL d'avis `nom-<idDofusDB>` (forme abandonnée le
          // 27/09/2026, « les avis ont un chiffre dans l'URL »). L'avis est retrouvé, puis la page
          // redirige en 308 vers le slug propre : Google ne perd pas la page déjà explorée.
          OR: [
            { id: key },
            { slug: key },
            ...(bountyIdFromLegacySlug(key) ? [{ dofusdbId: bountyIdFromLegacySlug(key)! }] : []),
          ],
        },
        select: { name: true, level: true, imageUrl: true, zoneName: true, slug: true },
      }),
      getBountyFiche(key),
    ]);
    bountyRow = row;
    bounty = res?.success ? res.data! : null;
  }
  return { dungeon, titan, bounty, bountyRow };
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { dungeonId } = await params;
  const key = decodeURIComponent(dungeonId);
  const { dungeon, titan, bountyRow: bounty } = await resolveBossEntity(key);

  const { getServerI18n } = await import("@/lib/i18n/server");
  const { t, locale } = await getServerI18n();

  if (!dungeon && !titan && !bounty) {
    return { title: { absolute: locale === "en" ? "Boss not found — SigilOS" : "Boss introuvable — SigilOS" } };
  }

  const bossName = dungeon ? dungeon.bossName || dungeon.name : bounty ? bounty.name : titan!.name;
  /**
   * Nom « propre » pour les extraits SERP : certaines entrées de la base portent un espace
   * parasite (`"Phossile "`), qui produisait « Phossile , boss du donjon … » en production
   * (relevé le 20/10/2026). Le titre est déjà normalisé par `composeSerpTitle`.
   */
  const cleanBossName = String(bossName).replace(/\s+/g, " ").trim();
  const dungeonLabel = dungeon ? dungeon.name : bounty ? bounty.zoneName || (locale === "en" ? "Wanted Bounty" : "Avis de recherche") : titan!.zone || "Titan";
  const level = dungeon ? dungeon.level : bounty ? bounty.level : titan!.level;
  const imageUrl = dungeon ? dungeon.imageUrl : bounty ? bounty.imageUrl : titan!.imageUrl;
  // Les nouveaux boss portent une URL DofusDB (`img/monsters/<gfx>.png`) : on publie l'URL
  // interne absolue du proxy SigilOS (jamais un lien externe potentiellement 404 dans OG/JSON-LD).
  const resolvedImage = resolveMonsterDisplayImageUrl(imageUrl, null);
  const publicImageUrl = resolvedImage
    ? /^https?:\/\//i.test(resolvedImage)
      ? resolvedImage
      : `${getAppBaseUrl()}${resolvedImage}`
    : null;
  /** Segment canonique (slug prioritaire, repli identifiant) : canonical + Open Graph. */
  const canonicalSegment = dungeon?.slug || titan?.slug || bounty?.slug || key;
  const canonicalUrl = `${getAppBaseUrl()}/boss/${canonicalSegment}`;
  // Fiches homonymes `…-2` : préciser le donjon (ou sa variante entre parenthèses) dans le
  // suffixe de niveau pour ne pas publier deux titres SERP identiques (11 pages, 389 impr., 0 clic).
  const variantShortLabel = /-2$/.test(canonicalSegment)
    ? (dungeonLabel.match(/\(([^)]+)\)/)?.[1] ?? dungeonLabel)
    : null;
  if (bounty) {
    return {
      // `absolute` : on maîtrise la longueur SERP — le template du layout ajouterait
      // « | SigilOS » et repousserait le titre au-delà de ce que Google affiche.
      title: {
        absolute: composeBossTitle(
          bossName,
          level,
          t.bossPage.levelShort,
          locale === "en" ? "wanted bounty" : "avis de recherche",
          variantShortLabel,
        ),
      },
      description: clampSerpDescription(locale === "en"
        ? `${cleanBossName}, wanted bounty (level ${level}, hunt zone: ${dungeonLabel}): spells, ranges, resistances, loot and range simulation. Free, no account required.`
        : `${cleanBossName}, avis de recherche niveau ${level} (zone de traque : ${dungeonLabel}) : sorts, portées, résistances, butin et simulation de portée. 100 % gratuit.`),
      alternates: {
        canonical: canonicalUrl,
      },
      openGraph: {
        title: locale === "en" ? `${bossName} — Wanted Bounty (100% Free) | SigilOS` : `${bossName} — Avis de recherche (100% Gratuit) | SigilOS`,
        description: locale === "en"
          ? `Spells, ranges, resistances and hunt zone for ${bossName}. Free, no account required.`
          : `Sorts, portées, résistances et zone de traque de ${bossName}. Gratuit et sans compte requis.`,
        url: canonicalUrl,
        images: publicImageUrl ? [{ url: publicImageUrl }] : [],
      },
    };
  }
  return {
    // `absolute` : même raison que pour l'avis — la longueur SERP est tenue par le composeur.
    title: {
      absolute: composeBossTitle(
        bossName,
        level,
        t.bossPage.levelShort,
        locale === "en" ? "spells, ranges & resistances" : "sorts, portées, résistances",
        variantShortLabel,
      ),
    },
    description: clampSerpDescription(locale === "en"
      // `dungeonLabel` porte déjà « Donjon … » pour la plupart des donjons : jamais de préfixe
      // « boss of » / « boss du donjon », qui produisait « donjon Donjon du Comte Harebourg ».
      ? `${cleanBossName}${dungeon ? "" : ", titan"} (${dungeonLabel}, level ${level}): spells, ranges, resistances and a detachable in-game overlay. Free.`
      : `${cleanBossName}${dungeon ? "" : ", titan"} (${dungeonLabel}, niveau ${level}) : sorts, portées, résistances et overlay in-game détachable. 100 % gratuit.`),
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: locale === "en" ? `${bossName} — Boss & Dungeon Sheet (100% Free) | SigilOS` : `${bossName} — Fiche Boss & Donjon (100% Gratuit) | SigilOS`,
      description: locale === "en"
        ? `Spells, ranges, resistances and room monsters for ${bossName}. Free, no account required.`
        : `Sorts, portées, résistances et compo de salle pour ${bossName}. Gratuit et sans compte requis.`,
      url: canonicalUrl,
      images: publicImageUrl ? [{ url: publicImageUrl }] : [],
    },
  };
}

export default async function PublicBossDetailPage({ params }: PageProps) {
  const { dungeonId } = await params;
  const key = decodeURIComponent(dungeonId);
  const session = await auth();
  const { getUserContext } = await import("@/server/actions/user-actions");
  const { getServerI18n } = await import("@/lib/i18n/server");
  const [userContext, { t, locale }] = await Promise.all([getUserContext(), getServerI18n()]);

  // 🎯 Chantier « Avis de recherche » — **3ᵉ repli** (Dungeon → Titan → Avis), même logique que
  // les Titans : un avis n'a ni salle ni carte Dofensive, mais il a une fiche SIPHONNÉE
  // (`Bounty` + `MonsterStat` + carte de repli déclarée) ⇒ **aucun appel réseau** ici.
  // Résolution partagée avec `generateMetadata` via React `cache`.
  const { dungeon, titan, bounty } = await resolveBossEntity(key);

  if (!dungeon && !titan && !bounty) {
    notFound();
  }

  // 🔗 URL canonique en **slug** (nom du boss). Un lien historique en identifiant
  // (`/boss/<cuid>`) est redirigé **définitivement** (308) : Google transfère la
  // valeur de l'ancienne URL vers la nouvelle et l'utilisateur atterrit sur l'URL
  // propre. Aucun slug en base (entité créée hors migration) ⇒ on sert l'URL telle
  // quelle plutôt que de casser la fiche.
  const canonicalSegment = dungeon?.slug || titan?.slug || bounty?.dungeon.slug;
  if (canonicalSegment && canonicalSegment !== key) {
    permanentRedirect(`/boss/${canonicalSegment}`);
  }

  const isTitan = !dungeon && !bounty && !!titan;
  const isBounty = !dungeon && !titan && !!bounty;
  const bossName = dungeon
    ? dungeon.bossName || dungeon.name
    : isBounty
      ? bounty!.dungeon.bossName
      : titan!.name;
  const dungeonName = dungeon
    ? dungeon.name
    : isBounty
      ? bounty!.dungeon.name
      : titan!.mapName || titan!.zone || titan!.name;
  // 🐛 Double boss (mesure du 20/10/2026) : `bossName` porte le **nom du donjon**
  // (« Comte et Nileza ») et non un monstre ⇒ les stats, les sorts et la carte étaient
  // résolus sur le Comte, et la simulation ouvrait *toutes* les salles. La règle
  // `resolveDungeonBossPair` désigne le vrai boss de la salle (`dofensiveMonsterName`)
  // et son partenaire ; `bossName` reste le nom du donjon (SEO, famille).
  const bossPair = dungeon
    ? resolveDungeonBossPair({
        name: dungeon.name,
        bossName: dungeon.bossName,
        dofensiveMonsterName: dungeon.dofensiveMonsterName,
        dofensiveDungeonName: dungeon.dofensiveDungeonName,
      })
    : { focus: bossName, partner: null, isDoubleBoss: false };
  const multiBossConfig = dungeon ? getMultiBossConfig(dungeon) : null;
  const focusMonsterName = multiBossConfig ? multiBossConfig.bossNames[0] : bossPair.focus;
  // 🌀 Boss d'anomalie (« Gardiens des anomalies ») : Dofensive n'expose PAS ces donjons.
  // Sans branchement dédié, la landing publique restait sans carte ⇒ ni « Salle », ni
  // « Placements de départ », ni Placement/Butin (constat user du 15/09/2026).
  // 🐉 Boss de raid : Dofensive n'expose PAS de carte de salle pour un raid (constat user du
  // 09/10/2026 : « Sanctuaire de Torkélonia » propose pour Reine Ecarlate). La simulation reste
  // sur la grille vide (« Map vide ») : aucune salle n'est devinee, la resolution Dofensive est sautee.
  const isRaidBoss = !!dungeon?.isRaidBoss;

  const isAnomalyBoss = !!dungeon?.isAnomalyBoss;

  // Avis de recherche : tout est déjà siphonné (fiche + carte) ⇒ on ne rappelle AUCUNE source.
  // Titan : son `dofusdbId` (ex. 8427 pour Zuhul) est la clé exacte du monstre — le nom du
  // titan peut différer du nom du monstre DofusDB sans casser la fiche.
  const bossMonsterId = titan?.dofusdbId ?? undefined;
  const [statsRes, spellsRes, familyRes, mapsRes] = await Promise.all([
    isBounty
      ? Promise.resolve({ success: true, data: bounty!.monsterStats })
      : getMonsterStats(focusMonsterName, dungeonName, false, bossMonsterId, locale),
    isBounty
      ? Promise.resolve({ success: false, data: null })
      : getBossDofensiveSpells(focusMonsterName, dungeonName, undefined, false, undefined, locale),
    // « Famille » (monstres accompagnateurs) : pour une anomalie = les autres gardiens de la
    // même carte + les monstres de l'anomalie (Briko/Bruto/Gromo), 100 % local (siphon).
    isBounty
      ? Promise.resolve({ success: false, data: null })
      : isAnomalyBoss
        ? getAnomalyBossFamily(bossName)
        : getDungeonMonsters(bossName, dungeonName, bossMonsterId),
    // Carte de combat : pour une anomalie, résolution locale puis repli map par défaut ;
    // pour un avis, la grille locale (ou le repli déclaré) fournie par `getBountyFiche`.
    isBounty
      ? Promise.resolve({ success: true, data: bounty!.dungeonMaps })
      : isAnomalyBoss
        ? getAnomalyBossBattleMap(bossName, dungeon!.anomalyMapId)
        : isRaidBoss
          ? Promise.resolve({ success: true, data: null })
          : getDofensiveDungeonForBoss(
            focusMonsterName,
            dungeonName,
            dungeon
              ? {
                  dofensiveMonsterName: dungeon.dofensiveMonsterName,
                  dofensiveDungeonName: dungeon.dofensiveDungeonName,
                }
              : undefined
          ),
  ]);

  let monsterStats = statsRes.success ? statsRes.data : null;
  if (monsterStats && multiBossConfig) {
    monsterStats = {
      ...monsterStats,
      coordinates: multiBossConfig.coordinates,
    };
  }
  const spellsData = spellsRes.success ? spellsRes.data : null;
  if (monsterStats && spellsData) {
    // Lot 6 — garde d'appartenance : seuls les sorts du monstre (DofusDB +
    // passif) survivent à la fusion (fini les sorts d'un boss étranger).
    const legitIds = knownSpellIdsForMerge([
      ...(monsterStats.spells ?? []).map((s: any) => Number(s?.id)),
      ...(Number((monsterStats as any)?.passive?.spellId) > 0 ? [Number((monsterStats as any).passive.spellId)] : []),
    ]);
    monsterStats = { ...monsterStats, spells: mergeDofensiveSpells(monsterStats.spells ?? [], spellsData, legitIds) };
  } else if (!monsterStats && spellsData) {
    monsterStats = { name: focusMonsterName, spells: spellsData, grades: [], drops: [] };
  }
  const family: DungeonFamily | null = familyRes.success ? ((familyRes.data as DungeonFamily) ?? null) : null;
  const dungeonMaps = mapsRes.success ? mapsRes.data : null;

  /**
   * Lot 6 — **repli explicite** : le catalogue local ne couvre que 187 donjons (mesure du
   * 18/10/2026, pour 207 en base). Quand ce donjon n'y est pas, la fiche s'appuie sur le
   * repli réseau : elle le dit au lieu de présenter ces valeurs comme locales.
   * `null` = catalogue illisible ⇒ on ne prétend rien (aucune bannière inventée).
   */
  const localCatalogue = dungeon ? readLocalDungeonCatalogue() : null;
  const localCovered: boolean | null = dungeon && localCatalogue
    ? localCatalogue.dungeons.some(
        (entry) => bossSovereigntyKey(entry.cleanName || entry.name) === bossSovereigntyKey(dungeon.name)
      )
    : null;

  // Quêtes et succès — uniquement pour les vrais donjons (pas titans, pas bounties).
  const [questsRes, achievementsRes] = dungeon
    ? await Promise.all([
        getPublicLinkedQuests(dungeon.name, dungeon.bossName ?? dungeon.name),
        getPublicDungeonAchievements(dungeon.id),
      ])
    : [{ success: false, data: undefined }, { success: false, data: undefined }];

  const initialQuestsData = questsRes.success && questsRes.data ? questsRes.data : null;
  const initialAchievements = achievementsRes.success && achievementsRes.data ? achievementsRes.data : null;

  const headersList = await headers();
  const nonce = headersList.get("x-nonce") ?? "";

  /** URL canonique de la fiche (une seule source pour les métadonnées ET le JSON-LD). */
  const sheetUrl = `${getAppBaseUrl()}/boss/${canonicalSegment ?? key}`;
  // `level`/`imageUrl` ne sont pris que là où ils existent (le payload d'avis de recherche
  // ne les expose pas) : le JSON-LD s'adapte, il ne fabrique rien.
  const sheetLevel = dungeon?.level ?? titan?.level ?? null;
  const sheetImageRaw = dungeon?.imageUrl ?? titan?.imageUrl ?? null;
  const sheetImageResolved = resolveMonsterDisplayImageUrl(sheetImageRaw, null);
  const sheetImage = sheetImageResolved
    ? /^https?:\/\//i.test(sheetImageResolved)
      ? sheetImageResolved
      : `${getAppBaseUrl()}${sheetImageResolved}`
    : null;
  /**
   * Résumé « machine » de la fiche, pour le JSON-LD : volontairement **court et factuel** —
   * la description SERP longue vit dans `generateMetadata` (elle vise le clic humain).
   */
  const sheetSummary = locale === "en"
    ? `Tactical sheet for ${bossName} (${dungeonName})${sheetLevel ? `, level ${sheetLevel}` : ""}: spells, ranges, resistances and in-game overlay.`
    : `Fiche tactique de ${bossName} (${dungeonName})${sheetLevel ? `, niveau ${sheetLevel}` : ""} : sorts, portées, résistances et overlay en jeu.`;

  const jsonLdData = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: t.bossPage.backHome, item: getAppBaseUrl() },
        { "@type": "ListItem", position: 2, name: t.bossPage.breadcrumbBoss, item: `${getAppBaseUrl()}/boss` },
        {
          "@type": "ListItem",
          position: 3,
          name: bossName,
          item: sheetUrl,
        },
      ],
    },
    {
      // Fiche de CONTENU (et non simple page de navigation) : dit à Google **et aux IA** de
      // quoi parle la page. Constat du 21/09/2026 : les fiches boss n'avaient que le fil
      // d'Ariane — aucune prise pour une citation, d'où ce bloc `Article`.
      "@context": "https://schema.org",
      "@type": "Article",
      headline: sheetLevel ? `${bossName} (${t.bossPage.levelShort} ${sheetLevel})` : bossName,
      description: sheetSummary,
      about: { "@type": "Thing", name: bossName },
      inLanguage: locale === "en" ? "en" : "fr",
      url: sheetUrl,
      mainEntityOfPage: { "@type": "WebPage", "@id": sheetUrl },
      ...(sheetImage ? { image: [sheetImage] } : {}),
      isPartOf: { "@type": "WebSite", name: "SigilOS", url: getAppBaseUrl() },
      publisher: { "@type": "Organization", name: "SigilOS", url: getAppBaseUrl() },
    },
  ];

  return (
    <div
      data-da="wakfu"
      data-block="emeraude"
      className="da-public da-grain da-boss-page registre relative min-h-screen w-full flex flex-col bg-background font-sans selection:bg-success/30 landing-theme text-foreground"
    >
      <DaWakfuFilters />
      <PublicHeader user={session?.user} activePage="boss" isMember={userContext.isMember} surface="wakfu" />

      <JsonLd id="json-ld-boss-detail" nonce={nonce} data={jsonLdData} />

      <main className="boss-detail-shell flex-1 pt-28 pb-20 px-4 sm:px-6 md:px-8 relative z-10 max-w-6xl mx-auto w-full">
        {/* Navigation retour */}
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/boss"
            className="da-public-back inline-flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors bg-surface/60 border border-border px-3.5 py-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {locale === "en" ? "All bosses & dungeons" : "Tous les boss & donjons"}
          </Link>
          <GameDataVersionBadge locale={locale} />
        </div>

        {/* Lot 6 — **repli explicite** : aucune donnée locale ⇒ on le dit (jamais un réseau déguisé). */}
        {localCovered === false && (
          <p className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-surface/60 px-3 py-2 text-xs text-warning">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {locale === "en"
                ? "Partial sheet: some data (resistances, loot, spells) may be missing for this dungeon."
                : "Fiche partielle : certaines données (résistances, butin, sorts) peuvent manquer pour ce donjon."}
            </span>
          </p>
        )}

        {/* Client Boss Detail Client */}
        <PublicBossDetailClient
          dungeon={
            dungeon
              ? {
                  id: dungeon.id,
                  name: dungeon.name,
                  bossName: dungeon.bossName,
                  level: dungeon.level,
                  imageUrl: dungeon.imageUrl || multiBossConfig?.dungeonImageUrl || null,
                  dofensiveUrl: dungeon.dofensiveUrl,
                  dofuspourlesnoobsUrl: dungeon.dofuspourlesnoobsUrl,
                  dofensiveMonsterName: dungeon.dofensiveMonsterName,
                  dofensiveDungeonName: dungeon.dofensiveDungeonName,
                  isAnomalyBoss: !!dungeon.isAnomalyBoss,
                  isRaidBoss: !!dungeon.isRaidBoss,
                  anomalyMapId: dungeon.anomalyMapId ?? null,
                  mapId: dungeon.mapId ?? null,
                  kind: "boss" as const,
                }
              : isBounty
                ? bounty!.dungeon
                : {
                    id: titan!.id,
                    name: titan!.mapName || titan!.zone || titan!.name,
                    bossName: titan!.name,
                    level: titan!.level,
                    imageUrl: titan!.imageUrl,
                    dofensiveUrl: titan!.dofensiveUrl,
                    dofuspourlesnoobsUrl: titan!.dofuspourlesnoobsUrl,
                    kind: "titan" as const,
                  }
          }
          monsterStats={monsterStats}
          bossMonsterId={bossMonsterId ?? null}
          zoneLabel={isTitan ? titan?.zone ?? null : null}
          initialFamily={family}
          initialDungeonMaps={dungeonMaps ?? undefined}
          bountyMeta={bounty?.meta ?? null}
          initialQuestsData={initialQuestsData}
          initialAchievements={initialAchievements}
        />
      </main>

      <GalacticFooter isMember={userContext.isMember} />
    </div>
  );
}
