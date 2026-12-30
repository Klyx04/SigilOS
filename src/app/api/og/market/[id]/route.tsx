import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { db } from "@/lib/prisma";
import { resolveDofusStatTheme } from "@/lib/dofus-stats-theme";
// Constat beta — une ligne de jet `0 → 0` (« Échangeable : », « Compatible
// avec : ») n'est pas une statistique : jamais peinte, ni comptée dans la carte.
import { isStatBearingStatRow } from "@/lib/market/effects";
import { buildMarketStatusLines } from "@/lib/market/discord-payload";
import { loadItemImageDataUrl, loadKamasIconDataUrl, loadStatIconDataUrl } from "@/lib/market/og-assets";
import {
    MARKET_OG_COLORS as G,
    marketFmKindColor,
    marketStatBadge as statBadge,
    marketStatValueColor as statValueColor,
    summarizeMarketFm,
} from "@/lib/market/og-card";

// Prisma impose le runtime Node (pas d'edge).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CARD_WIDTH = 760;
const CARD_HEIGHT = 560;
const ITEM_BOX = 236;
/**
 * BUG-4 — quand l'annonce n'a **aucune ligne de stats** (cosmétique, ressources,
 * vente brute), l'objet est affiché **en grand** : il n'y a pas de colonne
 * d'effets à équilibrer, et une petite vignette au milieu d'un cadre vide est
 * illisible sur Discord.
 */
const ITEM_BOX_LARGE = 340;
/**
 * Constat beta (14/09) — « n'affiche pas "+3 autres lignes", affiche **toutes**
 * les lignes, compresse un peu plus intelligemment ». Plus de troncature : la
 * carte **grandit** et la densité des lignes s'adapte au volume (hauteur de
 * ligne, icône, valeur, libellé, badge, plage).
 */
const CARD_HEADER_HEIGHT = 80;
const CARD_BODY_PADDING = 32;
/**
 * 🧨 Constat beta (14/09/2026) — « ça cache le mot *EFFETS* en haut, ça ajoute
 * une ligne horizontale en bas, les effets sont écrasés ».
 *
 * La hauteur de carte **oubliait** le titre `EFFETS` et l'espacement des lignes
 * (la colonne empile `gap: 7` par ligne) : dès ~14 lignes, le bloc débordait
 * **vers le haut**, recouvrait le titre. On réserve désormais explicitement le
 * titre + un `gap` par ligne. Le **pied** (vendeur, `#annonce`, date,
 * `SigilOS Market`) est **supprimé** (décision user) : plus de `borderTop`, donc
 * plus de « ligne horizontale en bas ».
 */
const STATS_HEADING_HEIGHT = 20;
const STATS_ROW_GAP = 7;

type StatRowMetrics = {
    /** Hauteur d'une ligne (px). */
    row: number;
    /** Côté de l'icône officielle (px). */
    icon: number;
    value: number;
    label: number;
    badge: number;
    range: number;
};

/** Métriques d'une ligne de jet, **compressées** au-delà de 12 / 18 / 24 lignes. */
function statRowMetrics(count: number): StatRowMetrics {
    if (count > 24) return { row: 19, icon: 12, value: 12.5, label: 12.5, badge: 9, range: 10.5 };
    if (count > 18) return { row: 21, icon: 14, value: 13.5, label: 13.5, badge: 10, range: 11.5 };
    if (count > 12) return { row: 24, icon: 16, value: 15, label: 14.5, badge: 10, range: 12.5 };
    return { row: 29, icon: 18, value: 16, label: 15, badge: 11, range: 13 };
}

/** Statuts dont la carte est publique (déjà exposée dans l'embed Discord). */
const PUBLIC_STATUSES = ["ACTIVE", "RESERVED", "SOLD", "EXPIRED", "WITHDRAWN"];

/** Plage native lisible : `[81 à 100]`, `[1]`, jamais `[null]`. */
function formatRange(min: number | null, max: number | null): string {
    if (min == null && max == null) return "";
    if (min == null) return `[${max}]`;
    if (max == null) return `[${min}]`;
    if (min === max) return `[${min}]`;
    return `[${Math.min(min, max)} à ${Math.max(min, max)}]`;
}

function formatKamas(value: number | null): string {
    return value == null ? "Prix non fixé" : `${value.toLocaleString("fr-FR")} K`;
}

/** Total d'un lot = somme des prix **par objet** (l'annonce porte `NULL`). */
function bundleTotal(components: readonly { priceKamas?: number | null }[]): number | null {
    if (components.length === 0) return null;
    return components.reduce((sum, c) => sum + Math.max(0, Math.trunc(c.priceKamas ?? 0)), 0);
}

/**
 * GET /api/og/market/[id] — **carte d'annonce** du Marché (S2.16, refonte S8.22).
 *
 * ⚠️ Discord récupère l'image des embeds **sans session** : la carte reste donc
 * publique pour les annonces publiées (statut public) et son contenu est
 * exactement celui de l'embed (nom, jet, statut de forge, troc, prix, poids,
 * pseudo Dofus du vendeur). **Aucune donnée privée** : pas d'id Discord, pas de
 * montant d'offre, pas d'id interne. Le cache est invalidé par `v=`
 * (= `statsHash`), donc régénéré à chaque modification du jet (§12.7).
 *
 * Rendu calqué sur la **tooltip Dofus** : image de l'objet à droite, effets à
 * gauche avec les **assets officiels** des statistiques et la colorisation
 * over / malus / exo / transcendance.
 */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
    try {
        const { id } = await context.params;
        const componentId = req.nextUrl.searchParams.get("component");
        const listing = await db.marketListing.findUnique({
            where: { id },
            include: {
                stats: true,
                components: {
                    orderBy: { position: "asc" },
                    include: { componentStats: true },
                },
            },
        });
        if (!listing || !PUBLIC_STATUSES.includes(listing.status)) {
            return new Response("Carte introuvable", { status: 404 });
        }

        // 🧺 Carte **d'un objet de lot** (correctif 10/10/2026) : miniature de
        // stats de **cet** équipement, comme l'unitaire. `componentId` inconnu
        // ou hors lot ⇒ 404 (jamais la carte d'un autre objet).
        const component =
            componentId != null ? listing.components.find((c) => c.id === componentId) ?? null : null;
        if (componentId != null && !component) {
            return new Response("Carte introuvable", { status: 404 });
        }

        const headerName = component?.name ?? listing.itemName ?? listing.title;
        const cardPrice = component ? component.priceKamas : (listing.priceKamas ?? bundleTotal(listing.components));

        // Les PODS viennent du CATALOGUE (GameItem), pas de l'annonce.
        const catalogItem = (component?.dofusDbItemId ?? listing.dofusDbItemId)
            ? await db.gameItem.findUnique({
                  where: { ankamaId: (component?.dofusDbItemId ?? listing.dofusDbItemId) as number },
                  select: { realWeight: true },
              })
            : null;
        const realWeight = catalogItem?.realWeight ?? null;

        // BUG-5 — image de l'objet **inlinée** (WebP siphonné → PNG via Sharp) :
        // Satori ne décode pas le WebP et un auto-appel HTTP pouvait échouer.
        // Constat beta — un **lot** n'a pas d'`ankamaId` d'annonce : on retombe
        // sur le **1ᵉʳ composant** (la carte montrait un cadre vide).
        // Correctif 10/10/2026 — carte d'objet : l'image de **cet** objet.
        const itemImageDataUrl = await loadItemImageDataUrl(
            component?.dofusDbItemId ?? listing.dofusDbItemId ?? listing.components[0]?.dofusDbItemId ?? null
        );
        // BUG-5 — icône Kamas officielle, embarquée DANS l'image (spec §2.4).
        const kamasIconDataUrl = loadKamasIconDataUrl();

        /**
         * Constat beta — les lignes de **métadonnées** (`0 → 0`) sont écartées
         * avant tout calcul : une annonce ancienne qui les porte s'affiche comme
         * un objet sans jet (objet en grand), jamais « +0 Échangeable : [0] ».
         * Correctif 10/10/2026 — carte d'objet : le jet de **cet** objet.
         */
        const statLines = (component ? component.componentStats : listing.stats).filter(isStatBearingStatRow);
        // Constat beta — **toutes** les lignes sont peintes (aucune troncature,
        // aucun « + N autre(s) ligne(s) ») : la carte grandit, les lignes se
        // compressent par paliers (`statRowMetrics`).
        const visibleStats = statLines;
        const metrics = statRowMetrics(statLines.length);
        const fmLines = summarizeMarketFm(visibleStats);
        const fmBlockHeight = fmLines.length > 0 ? 30 + fmLines.length * 22 : 0;
        /**
         * BUG-4 — pas de lignes de stats ⇒ **objet en grand** (et l'image est
         * proportionnellement plus grande) : c'est le seul contenu utile de la
         * carte. Sinon on garde la composition « tooltip Dofus » (effets à
         * gauche, objet à droite).
         */
        const hasStatLines = visibleStats.length > 0;
        const boxSize = hasStatLines ? ITEM_BOX : ITEM_BOX_LARGE;
        // Correctif 10/10/2026 — carte d'objet : pas de bloc « contenu du lot »
        // (c'est la carte de **cet** objet) ; carte d'annonce : contenu + prix.
        const visibleComponents = component ? [] : listing.components.slice(0, 6);
        /**
         * Hauteur **dynamique** : la carte s'allonge avec le nombre de lignes de
         * jet et le contenu du lot (jamais de ligne perdue, jamais de texte
         * écrasé) — minimum `CARD_HEIGHT`.
         */
        const componentBlockHeight =
            visibleComponents.length > 0 ? 26 + visibleComponents.length * 21 : 0;
        const cardHeight = Math.max(
            CARD_HEIGHT,
            CARD_HEADER_HEIGHT +
                CARD_BODY_PADDING +
                (hasStatLines
                    ? STATS_HEADING_HEIGHT + statLines.length * (metrics.row + STATS_ROW_GAP)
                    : 32) +
                fmBlockHeight +
                componentBlockHeight
        );

        // S8.17 — source **unique** du bloc statut (Transcendé, élément + palier,
        // arme de chasse, « Troc accepté » / « Kamas uniquement »).
        const statusLines = buildMarketStatusLines({
            transcended: listing.transcendenceRuneId !== null,
            transcendenceLabel: listing.transcendenceLabel,
            dracoruneType: component?.dracoruneType ?? listing.dracoruneType,
            dracoruneLabel: component?.dracoruneLabel ?? listing.dracoruneLabel,
            dracoruneTo: component?.dracoruneTo ?? listing.dracoruneTo,
            strikeElement: listing.strikeElement,
            elementPotionTier: listing.elementPotionTier,
            huntingWeapon: listing.huntingWeapon,
            acceptsTrade: listing.acceptsTrade,
        });



        // Lignes prêtes à peindre : icône officielle + valeur + couleur + badge.
        const statRows = visibleStats.map((stat) => {
            const theme = resolveDofusStatTheme(stat.characteristic, stat.effectId, null, stat.label);
            return {
                id: stat.id,
                // BUG-5 — icône officielle **inlinée** (data-URI) : plus de 404,
                // plus de dépendance réseau au moment du rendu Discord.
                iconUrl: theme ? loadStatIconDataUrl(theme.asset) : null,
                valueLabel: stat.actualValue >= 0 ? `+${stat.actualValue}` : `${stat.actualValue}`,
                color: statValueColor(stat),
                badge: statBadge(stat),
                label: stat.label,
                range: formatRange(stat.naturalMin, stat.naturalMax),
            };
        });

        return new ImageResponse(
            (
                <div
                    style={{
                        width: CARD_WIDTH,
                        height: cardHeight,
                        display: "flex",
                        flexDirection: "column",
                        background: `linear-gradient(160deg, ${G.bgFrom} 0%, ${G.bgMid} 55%, ${G.bgTo} 100%)`,
                        border: `3px solid ${G.outline}`,
                        borderRadius: 12,
                        overflow: "hidden",
                        fontFamily: "sans-serif",
                    }}
                >
                    {/* ─── En-tête : nom + niveau/type + statut de forge ─────────── */}
                    <div
                        style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 16,
                            padding: "16px 22px",
                            background: `linear-gradient(90deg, ${G.headerFrom} 0%, ${G.headerTo} 100%)`,
                            borderBottom: `2px solid ${G.line}`,
                        }}
                    >
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <div style={{ display: "flex", fontSize: 26, fontWeight: 800, color: G.title }}>
                                {headerName}
                            </div>
                            <div style={{ display: "flex", width: 84, height: 5, borderRadius: 2, background: G.gold }} />
                            <div style={{ display: "flex", gap: 12, fontSize: 15, color: G.muted }}>
                                {listing.itemLevel != null && (
                                    <div style={{ display: "flex" }}>Niveau {listing.itemLevel}</div>
                                )}
                                {listing.itemTypeName && <div style={{ display: "flex" }}>{listing.itemTypeName}</div>}
                                {realWeight != null && <div style={{ display: "flex" }}>{realWeight} pods</div>}
                            </div>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5 }}>
                            {statusLines.slice(0, 3).map((line) => {
                                const isTranscend = line.startsWith("Transcendé");
                                const isDracorune = line.startsWith("Dracorune");
                                const color = isTranscend ? G.gold : isDracorune ? G.good : G.exo;
                                const border = isTranscend ? G.goldLine : isDracorune ? "#3f6a52" : "#2c6f7d";
                                const background = isTranscend ? G.goldBg : isDracorune ? "#16301f" : "#102c34";
                                return (
                                    <div
                                        key={line}
                                        style={{
                                            display: "flex",
                                            fontSize: 13,
                                            fontWeight: 700,
                                            color,
                                            border: `1px solid ${border}`,
                                            background,
                                            borderRadius: 4,
                                            padding: "3px 10px",
                                        }}
                                    >
                                        {line}
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* ─── Corps : effets (gauche) + objet & prix (droite) ────────── */}
                    <div style={{ display: "flex", flex: 1, gap: 18, padding: "16px 22px" }}>
                        <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 7 }}>
                            <div
                                style={{
                                    display: "flex",
                                    fontSize: 12,
                                    letterSpacing: 3,
                                    color: G.gold,
                                    fontWeight: 800,
                                }}
                            >
                                EFFETS
                            </div>
                            {statRows.length === 0 && (
                                <div style={{ display: "flex", fontSize: 15, color: G.muted }}>
                                    Jet non déclaré par le vendeur.
                                </div>
                            )}
                            {statRows.map((row) => (
                                <div key={row.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    {row.iconUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={row.iconUrl} width={metrics.icon} height={metrics.icon} alt="" />
                                    ) : (
                                        <div
                                            style={{
                                                display: "flex",
                                                width: metrics.icon,
                                                height: metrics.icon,
                                                borderRadius: 4,
                                                background: "#24463a",
                                            }}
                                        />
                                    )}
                                    <div
                                        style={{
                                            display: "flex",
                                            width: 58,
                                            justifyContent: "flex-end",
                                            fontSize: metrics.value,
                                            fontWeight: 800,
                                            color: row.color,
                                        }}
                                    >
                                        {row.valueLabel}
                                    </div>
                                    <div style={{ display: "flex", flex: 1, fontSize: metrics.label, color: G.ink }}>
                                        {row.label}
                                    </div>
                                    {row.badge && (
                                        <div
                                            style={{
                                                display: "flex",
                                                fontSize: metrics.badge,
                                                fontWeight: 800,
                                                color: row.color,
                                                border: `1px solid ${row.color}`,
                                                borderRadius: 4,
                                                padding: "1px 6px",
                                            }}
                                        >
                                            {row.badge}
                                        </div>
                                    )}
                                    <div
                                        style={{
                                            display: "flex",
                                            width: 82,
                                            justifyContent: "flex-end",
                                            fontSize: metrics.range,
                                            color: "#8aa89a",
                                        }}
                                    >
                                        {row.range}
                                    </div>
                                </div>
                            ))}
                            {fmLines.length > 0 && (
                                <div
                                    style={{
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 4,
                                        marginTop: 4,
                                        paddingTop: 6,
                                        borderTop: `1px solid ${G.panelLine}`,
                                    }}
                                >
                                    <div
                                        style={{
                                            display: "flex",
                                            fontSize: 12,
                                            letterSpacing: 3,
                                            color: G.gold,
                                            fontWeight: 800,
                                        }}
                                    >
                                        FORGEMAGIE
                                    </div>
                                    {fmLines.map((line, index) => {
                                        const color = marketFmKindColor(line.kind);
                                        return (
                                            <div
                                                key={`${line.kind}-${index}`}
                                                style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}
                                            >
                                                <div
                                                    style={{
                                                        display: "flex",
                                                        fontSize: 10,
                                                        fontWeight: 800,
                                                        color,
                                                        border: `1px solid ${color}`,
                                                        borderRadius: 4,
                                                        padding: "1px 6px",
                                                    }}
                                                >
                                                    {line.kind}
                                                </div>
                                                <div style={{ display: "flex", flex: 1, color: G.ink }}>{line.label}</div>
                                                <div style={{ display: "flex", fontWeight: 800, color }}>{line.valueLabel}</div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {visibleComponents.length > 0 && (
                                <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 4 }}>
                                    <div
                                        style={{
                                            display: "flex",
                                            fontSize: 12,
                                            letterSpacing: 3,
                                            color: G.gold,
                                            fontWeight: 800,
                                        }}
                                    >
                                        CONTENU DU LOT
                                    </div>
                                    {visibleComponents.map((lotComponent, index) => (
                                        <div key={index} style={{ display: "flex", fontSize: 14, color: G.ink }}>
                                            ×{lotComponent.quantity.toLocaleString("fr-FR")} {lotComponent.name}
                                            {lotComponent.priceKamas != null
                                                ? ` — ${lotComponent.priceKamas.toLocaleString("fr-FR")} K`
                                                : ""}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>


                        {/* ─── Objet (image en gros) + prix + conditions ──────────── */}
                        <div
                            style={{
                                display: "flex",
                                flexDirection: "column",
                                alignItems: "center",
                                justifyContent: "space-between",
                                width: boxSize + 20,
                                gap: 10,
                            }}
                        >
                            <div
                                style={{
                                    display: "flex",
                                    width: boxSize,
                                    height: boxSize,
                                    alignItems: "center",
                                    justifyContent: "center",
                                    border: `2px solid ${G.panelLine}`,
                                    borderRadius: 12,
                                    background: "radial-gradient(circle at 50% 40%, #24463a 0%, #10241d 100%)",
                                }}
                            >
                                {itemImageDataUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={itemImageDataUrl}
                                        width={boxSize - 40}
                                        height={boxSize - 40}
                                        alt=""
                                    />
                                ) : (
                                    /*
                                     * BUG-4 — plus jamais de « ? » : un cadre neutre
                                     * (aucun glyphe de question) quand l'asset est
                                     * introuvable après les trois tentatives.
                                     */
                                    <div
                                        style={{
                                            display: "flex",
                                            width: boxSize - 80,
                                            height: boxSize - 80,
                                            border: `2px dashed ${G.line}`,
                                            borderRadius: 10,
                                        }}
                                    />
                                )}
                            </div>

                            {/* BUG-5 — le **prix + l'icône Kamas** sont dans l'image (spec §2.4). */}
                            <div
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: 8,
                                    padding: "4px 12px",
                                    borderRadius: 8,
                                    border: `2px solid ${G.goldLine}`,
                                    background: G.goldBg,
                                }}
                            >
                                {kamasIconDataUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={kamasIconDataUrl} width={22} height={22} alt="" />
                                )}
                                <div style={{ display: "flex", fontSize: 26, fontWeight: 900, color: G.goldSoft }}>
                                    {formatKamas(cardPrice)}
                                </div>
                            </div>

                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
                                <div
                                    style={{
                                        display: "flex",
                                        fontSize: 13,
                                        fontWeight: 700,
                                        color: G.exo,
                                        border: "1px solid #2c6f7d",
                                        background: "#102c34",
                                        borderRadius: 4,
                                        padding: "3px 10px",
                                    }}
                                >
                                    {listing.acceptsTrade ? "Troc accepté" : "Kamas uniquement"}
                                </div>
                                {listing.negotiable && (
                                    <div
                                        style={{
                                            display: "flex",
                                            fontSize: 13,
                                            fontWeight: 700,
                                            color: G.goldSoft,
                                            border: `1px solid ${G.goldLine}`,
                                            background: G.goldBg,
                                            borderRadius: 4,
                                            padding: "3px 10px",
                                        }}
                                    >
                                        Négociable
                                    </div>
                                )}
                                {listing.quantity != null && (
                                    <div
                                        style={{
                                            display: "flex",
                                            fontSize: 13,
                                            fontWeight: 700,
                                            color: G.ink,
                                            border: `1px solid ${G.line}`,
                                            background: G.panel,
                                            borderRadius: 4,
                                            padding: "3px 10px",
                                        }}
                                    >
                                        {listing.unitLabel || `×${listing.quantity}`}
                                    </div>
                                )}
                            </div>

                            <div style={{ display: "flex", fontSize: 13, color: "#8aa89a" }}>
                                Échange conclu en jeu — non garanti
                            </div>
                        </div>
                    </div>


{/* Pied supprimé (décision user du 14/09/2026) : « Annonce #… / date /
                        SigilOS Market / pseudo du vendeur » ne figure plus dans l'image
                        générée — ces informations sont déjà dans le message Discord
                        (titre + auteur de l'embed) et le pied créait la « ligne
                        horizontale en bas » qui écrasait les dernières stats. */}
                </div>
            ),
            {
                width: CARD_WIDTH,
                height: cardHeight,
                headers: {
                    "Cache-Control": "public, max-age=86400, stale-while-revalidate=43200",
                },
            }
        );
    } catch {
        return new Response("Échec de génération de la carte", { status: 500 });
    }
}

