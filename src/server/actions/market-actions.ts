"use server";

import { db } from "@/lib/prisma";
import { auth } from "@/auth";
import { logger } from "@/lib/logger";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma, type MarketOfferStatus, type MarketReservationStatus } from "@prisma/client";
import { getUserContext, type ActionResponse } from "./user-actions";
import { applyEffectSign, isNegativeNativeEffect, isStatBearingStatRow, normalizeNativeRange, resolveStatLabel, resolveStoredStatLabel } from "@/lib/market/effects";
import { loadMarketReferential, type MarketReferential } from "@/lib/market/referential";
import {
    SMITHMAGIC_ELEMENT_POTION_TYPE_ID,
    SMITHMAGIC_TRANSCENDENCE_TYPE_ID,
    TRANSCENDENCE_LABEL,
    parseTranscendenceRunes,
    resolveElementPotions,
    type ElementPotion,
    type SmithmagicPalier,
    type TranscendenceRune,
} from "@/lib/market/smithmagic";
// S8.10/S8.11 — gardes **pures** de forge réelle : les mêmes règles servent
// l'UI (S8.7/S8.9) et ce serveur, qui reste **seul juge** (D40/D41).
import { validateForgeDeclaration } from "@/lib/market/forge-guards";
import {
    buildDracoruneFields,
    dracoruneLabel,
    isDracoruneType,
    validateDracoruneDeclaration,
} from "@/lib/market/dracorunes";
// BUG-11/T10 — familles d'objets : la **famille** est relue au catalogue et
// décide de la nature d'annonce, de la forge et du jet (règle partagée avec l'UI).
import {
    MARKET_ITEM_FAMILY_LABELS,
    marketListingKindForFamily,
    resolveMarketItemPolicy,
} from "@/lib/market/item-families";
import { publishListingToDiscord, syncListingMessage, deleteListingDiscordMessage } from "@/server/market/discord";
import { listGuildMembers } from "@/server/discord";
// BUG-1 — une seule forme d'URL d'icône d'objet (proxy auto-siphon, jamais 404) :
// normalisée **à l'écriture** et **à la lecture** (annonces déjà en base).
import { iconVersionOf, normalizeItemIconUrl, withItemImageVersion } from "@/lib/market/item-image";
import { writeMarketAuditLog } from "@/server/market/audit";
import { reserveMarketListingCore, cancelMarketReservationCore } from "@/server/market/reservations";
import { reserveBundleComponentCore } from "@/server/market/bundle";
import { notifyMarketSellerActivity } from "@/server/market/notifications";
import {
    cancelMarketOfferCore,
    createMarketOfferCore,
    respondToMarketOfferCore,
    type MarketOfferCounterDraft,
    type MarketOfferDecisionInput,
} from "@/server/market/offers";
import { completeMarketSaleCore } from "@/server/market/sales";
import { normalizeMarketOfferDraft } from "@/lib/market/discord-interactions";
import { sanitizeMarketText } from "@/lib/market/text";
import { resolveServerStats } from "@/server/market/stats";
import {
    MARKET_AUDIT_ACTIONS,
    MARKET_DELETE_REASONS,
    MARKET_LIMITS,
    MARKET_REPORT_REASONS,
    MARKET_TERMINAL_STATUSES,
    isMarketTransitionAllowed,
    type MarketStatLineView,
} from "./market-constants";

// ---------------------------------------------------------------------------
// TYPES
// ---------------------------------------------------------------------------

export type MarketListingRecord = Prisma.MarketListingGetPayload<{
    include: {
        stats: true;
        components: true;
        profile: {
            select: {
                id: true;
                pseudoDofus: true;
                classe: true;
                userId: true;
                user: { select: { name: true; image: true } };
            };
        };
    };
}>;

export type MarketCatalogFilters = {
    search?: string;
    type?: "EQUIPMENT" | "RESOURCE" | "SERVICE" | "WANTED" | "BUNDLE" | "ALL";
    status?: "DRAFT" | "ACTIVE" | "RESERVED" | "SOLD" | "EXPIRED" | "WITHDRAWN" | "ALL";
    mineOnly?: boolean;
    hideTerminal?: boolean;
    sort?: "recent" | "price_asc" | "price_desc" | "level_desc";
};

/**
 * S7.8 — **réservation active** telle qu'affichée au dashboard.
 *
 * §13.7 : cet écran est **privé à la guilde** — le pseudo Dofus du réservataire
 * y est légitime pour que l'acheteur et le vendeur puissent se retrouver en jeu.
 * Le salon Discord, lui, ne reçoit **jamais** de pseudo (compteur d'offres seul).
 * Aucun identifiant Discord n'est exposé : `buyerProfileId` reste un id interne.
 */
export type MarketReservationView = {
    id: string;
    status: MarketReservationStatus;
    expiresAt: string;
    buyerProfileId: string;
    /** Pseudo Dofus du réservataire (repli : nom d'utilisateur SigilOS). */
    buyerLabel: string;
    buyerClasse: string | null;
    /** Avatar Discord du réservataire (`User.image`) — même niveau que la bulle vendeur. */
    buyerImage: string | null;
    /** `true` si c'est **le membre courant** qui a posé la réservation. */
    isMine: boolean;
};

/** Fiche d'annonce : la fiche + sa réservation active (ou `null`). */
export type MarketListingDetail = MarketListingRecord & {
    reservation: MarketReservationView | null;
    /**
     * 🕒 Constat beta 14/09 — **timeline des offres** de l'annonce (statut + date
     * seulement, §13.7 : jamais un montant ni un offrant). Vide s'il n'y a aucune
     * offre.
     */
    offerHistory: MarketOfferTimelineEntry[];
};

/**
 * S8.14 — **DTO minimal** d'un profil affiché en bulle (avatar + pseudo + classe).
 *
 * Aucune donnée sensible : pas d'email, pas de token, et surtout **aucun
 * identifiant Discord** — `id` est le `UserProfile.id` **interne**. Écran privé à
 * la guilde : le pseudo y est légitime, il ne l'est jamais dans l'embed (§13.7).
 */
export type MarketCounterpartProfile = {
    /** `UserProfile.id` **interne** (jamais un snowflake Discord). */
    id: string;
    /** Pseudo Dofus (repli : pseudo Discord puis « Membre »). */
    name: string;
    /** Avatar Discord (`User.image`) — `null` ⇒ repli initiales côté UI. */
    image: string | null;
    /** Classe Dofus déclarée (`UserProfile.classe`). */
    classe: string | null;
};

/**
 * Offre du **centre de négociation** (S4.10), telle que vue par le membre courant.
 * §13.7 : cet écran est privé — le pseudo de l'autre partie y est légitime, il ne
 * l'est jamais dans le salon Discord (seul le compteur d'offres y est public).
 */
export type MarketNegotiationOffer = {
    id: string;
    listingId: string;
    listingTitle: string;
    status: MarketOfferStatus;
    /** `true` = contre-offre rattachée à une offre précédente (§11.4). */
    isCounter: boolean;
    /** `AUTHOR` = j'ai déposé cette offre · `COUNTERPART` = c'est à moi de répondre. */
    role: "AUTHOR" | "COUNTERPART";
    offeredKamas: number | null;
    tradeDescription: string | null;
    note: string | null;
    createdAt: string;
    expiresAt: string | null;
    /** Pseudo de l'autre partie, quand c'est à moi de répondre. */
    counterpartLabel: string | null;
    /** S8.14 — bulle profil de l'autre partie (`null` si l'offre est la mienne). */
    counterpart: MarketCounterpartProfile | null;
    /** S8.15 — jet déclaré de l'annonce concernée (icônes officielles). */
    listingStats: MarketStatLineView[];
    /** `true` = accepter / refuser / contre-proposer (§11.4). */
    canRespond: boolean;
    /** `true` = retirer mon offre (§14.1). */
    canCancel: boolean;
};

export type MyMarketData = {
    active: MarketListingRecord[];
    archived: MarketListingRecord[];
    /** S4.10 — offres reçues sur mes annonces, encore `PENDING`. */
    receivedOffers: MarketNegotiationOffer[];
    /** S4.10 — mes offres (en cours **et** tranchées) + contre-offres qui m'attendent. */
    sentOffers: MarketNegotiationOffer[];
};

// ---------------------------------------------------------------------------
// ZOD — validation systématique (§0.1 exigences)
// ---------------------------------------------------------------------------
// Schémas **partagés** avec l'assistant (`src/lib/market/listing-schemas.ts`, pur) :
// le client pré-valide le même payload avant l'appel — fini les refus découverts
// au clic « Publier » avec un message brut. Chaque contrainte y porte un message FR.
import {
    firstFrenchError,
    marketListingBaseSchema,
    salePriceError,
    wantedBasicsError,
} from "@/lib/market/listing-schemas";

export type MarketListingInput = z.input<typeof marketListingBaseSchema>;

// ---------------------------------------------------------------------------
// HELPERS INTERNES (non exportés — fichier "use server")
// ---------------------------------------------------------------------------

/**
 * Résout le contexte (guildConfig interne) + vérifie module + permission.
 * ⚠️ L'isolation vient TOUJOURS du contexte serveur (§16.2).
 */
async function resolveMarketContext(guildId: string) {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember || !user.canViewMarket) {
        return { error: "Accès refusé" as const };
    }
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: {
            id: true,
            marketMaxActivePerMember: true,
            // Lot M1 — quota WANTED séparé (compteur indépendant des ventes).
            marketMaxWantedPerMember: true,
            marketMaxLifetimeDays: true,
            marketReservationHours: true,
            marketOfferHours: true,
            marketNegotiationsEnabled: true,
            marketNotifyChannelId: true,
            marketNotifyRoleId: true,
            marketChannelKind: true,
            marketAllowedPingRoleIds: true,
        },
    });
    if (!guildConfig) return { error: "Guilde introuvable" as const };
    return { user, guildConfig };
}

const MARKET_INCLUDE = {
    stats: true,
    // Lot M1 — critères d'une recherche d'achat (fiche, catalogue, embed).
    wantedCriteria: true,
    // Correctif 10/10/2026 — jets **par objet** (lot multiple) : la fiche, le
    // catalogue et l'édition lisent les stats de chaque équipement du lot.
    components: { orderBy: { position: "asc" }, include: { componentStats: true } },
    profile: {
        select: {
            id: true,
            pseudoDofus: true,
            classe: true,
            userId: true,
            user: { select: { name: true, image: true } },
        },
    },
} satisfies Prisma.MarketListingInclude;

/**
 * S7.3/S7.4 — prépare les lignes de jet pour **l'affichage** (aucune écriture).
 *
 * (1) **Libellés** : la base conserve le libellé figé au moment de la
 * déclaration ; les tables ayant été corrigées (S7.1/S7.3), les annonces créées
 * **avant** le correctif affichaient « Effet ». On re-résout depuis les
 * identifiants sans jamais écraser un libellé connu.
 * (2) **Plages** : une plage déjà persistée sous forme décroissante
 * (`[10 à 0]`, `diceSide` absent) est ramenée à la valeur fixe — aucune migration.
 */
function withDisplayReadyStats<
    T extends {
        stats: {
            characteristic: number | null;
            effectId: number;
            label: string;
            naturalMin: number | null;
            naturalMax: number | null;
        }[];
    }
>(listing: T, referential?: MarketReferential | null): T {
    if (listing.stats.length === 0) return listing;
    // Constat beta — les lignes de **métadonnées** du catalogue (`0 → 0`,
    // « Échangeable : », « Compatible avec : »…) écrites dans des annonces
    // **antérieures** à la garde d'écriture ne sont jamais affichées : la carte
    // ne montre plus « +0 Échangeable : [0] » (aucune migration, filtre lu).
    const bearingStats = listing.stats.filter(isStatBearingStatRow);
    if (bearingStats.length === 0) return { ...listing, stats: [] } as T;
    // Correction 13/09 — le **signe** des malus est rétabli ici pour les
    // annonces **déjà publiées** (avant le correctif, leurs bornes étaient
    // positives) : les nouvelles le sont dès l'écriture (`resolveServerStats`).
    // Correction 13/09 (3ᵉ passe) — même règle de signe que la carte : le
    // référentiel **puis** le repli curated (`isNegativeNativeEffect`), pour
    // qu'une annonce déjà publiée affiche « -100 Force » même si le référentiel
    // est momentanément indisponible.
    return {
        ...listing,
        stats: bearingStats.map((stat) => {
            const range = applyEffectSign(
                normalizeNativeRange(
                    stat.naturalMin ?? stat.naturalMax ?? 0,
                    stat.naturalMax ?? stat.naturalMin ?? 0
                ),
                isNegativeNativeEffect(stat.effectId, {
                    negativeEffectIds: referential?.negativeEffectIds,
                })
            );
            // Libellé : table d'infobulle → référentiel d'effets siphonné →
            // re-résolution historique (S7.3, qui n'écrase jamais l'inconnu).
            const label =
                resolveStatLabel(
                    { effectId: stat.effectId, characteristic: stat.characteristic },
                    referential?.effectLabels?.[stat.effectId] ??
                        (stat.characteristic != null
                            ? referential?.labels?.[stat.characteristic]
                            : null)
                ) ?? resolveStoredStatLabel(stat);
            return {
                ...stat,
                label,
                naturalMin: stat.naturalMin == null ? null : range.from,
                naturalMax: stat.naturalMax == null ? null : range.to,
            };
        }),
    } as T;
}

/**
 * BUG-1 — **une seule forme d'URL d'image** pour tout le module : le **proxy
 * auto-siphon** (`/api/assets-dofus/items/{ankamaId}`, jamais de 404) — y compris
 * pour les annonces **déjà en base** qui portent encore un chemin statique
 * (`/uploads/assets-dofus/items/32239.webp`) ou un nom nu (`25757.webp`).
 *
 * Fonction **pure, dérivée à la lecture** : aucune écriture, aucune migration.
 */
function withDisplayReadyIcons<
    T extends {
        dofusDbItemId: number | null;
        itemIconUrl: string | null;
        updatedAt: Date;
        components: { dofusDbItemId: number | null; iconUrl: string | null }[];
    }
>(listing: T): T {
    // 10/10/2026 — icônes versionnées (`?v=updatedAt` de l'annonce, bumpée à chaque
    // écriture) : un resiphon change l'URL, fini le cache périmé (fiches + Discord).
    const version = iconVersionOf(listing.updatedAt);
    return {
        ...listing,
        itemIconUrl: withItemImageVersion(
            normalizeItemIconUrl(listing.itemIconUrl, listing.dofusDbItemId),
            version
        ),
        components: listing.components.map((component) => ({
            ...component,
            iconUrl: withItemImageVersion(
                normalizeItemIconUrl(component.iconUrl, component.dofusDbItemId),
                version
            ),
        })),
    };
}

/**
 * S7.8 — Construit la vue **réservation** d'une annonce (pseudo, échéance, « c'est
 * moi »). Le profil du réservataire est lu **dans la guilde du contexte**
 * (défense en profondeur : un id de profil ne suffit jamais, cf. docs/RULES.md).
 */
async function buildReservationView(
    reservation: {
        id: string;
        status: MarketReservationStatus;
        expiresAt: Date;
        buyerProfileId: string;
    },
    viewerProfileId: string | null,
    guildConfigId: string
): Promise<MarketReservationView> {
    const buyer = await db.userProfile.findFirst({
        where: { id: reservation.buyerProfileId, guildId: guildConfigId },
        select: { pseudoDofus: true, classe: true, user: { select: { name: true, image: true } } },
    });
    return {
        id: reservation.id,
        status: reservation.status,
        expiresAt: reservation.expiresAt.toISOString(),
        buyerProfileId: reservation.buyerProfileId,
        buyerLabel: buyer?.pseudoDofus || buyer?.user?.name || "Un membre de la guilde",
        buyerClasse: buyer?.classe ?? null,
        // Constat beta — le bloc « annonce réservée » doit montrer **qui** a
        // réservé : avatar Discord + lien vers son profil **lecture seule**.
        // On n'expose que l'id **interne** du profil et son avatar (même niveau
        // d'information que la bulle vendeur) : jamais d'id Discord.
        buyerImage: buyer?.user?.image ?? null,
        isMine: !!viewerProfileId && viewerProfileId === reservation.buyerProfileId,
    };
}

 // ---------------------------------------------------------------------------
// LECTURE (S1.13)
// ---------------------------------------------------------------------------

/** Catalogue d'annonces de la guilde — filtré côté serveur, jamais par le client. */
export async function getMarketListings(
    guildId: string,
    filters?: MarketCatalogFilters
): Promise<ActionResponse<MarketListingRecord[]>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;

        const status = filters?.status ?? "ALL";
        const hideTerminal = filters?.hideTerminal !== false;
        const where: Prisma.MarketListingWhereInput = {
            guildId: guildConfig.id,
            deletedAt: null,
        };

        if (filters?.mineOnly) {
            // « Mes annonces » : brouillons et retirées inclus (le vendeur voit tout).
            where.profileId = user.profileId ?? "__none__";
            if (status !== "ALL") where.status = status;
            else if (hideTerminal) where.status = { notIn: MARKET_TERMINAL_STATUSES };
        } else {
            // Catalogue public : jamais les brouillons ni les annonces retirées.
            if (status !== "ALL" && status !== "DRAFT" && status !== "WITHDRAWN") {
                where.status = status;
            } else if (hideTerminal) {
                where.status = { in: ["ACTIVE", "RESERVED"] };
            } else {
                where.status = { in: ["ACTIVE", "RESERVED", "SOLD", "EXPIRED"] };
            }
        }

        if (filters?.type && filters.type !== "ALL") {
            where.type = filters.type;
        }

        const search = filters?.search?.trim();
        if (search) {
            where.OR = [
                { title: { contains: search, mode: "insensitive" } },
                { itemName: { contains: search, mode: "insensitive" } },
                { description: { contains: search, mode: "insensitive" } },
            ];
        }

        let orderBy: Prisma.MarketListingOrderByWithRelationInput[] = [{ publishedAt: "desc" }, { createdAt: "desc" }];
        if (filters?.sort === "price_asc") orderBy = [{ priceKamas: "asc" }, { createdAt: "desc" }];
        if (filters?.sort === "price_desc") orderBy = [{ priceKamas: "desc" }, { createdAt: "desc" }];
        if (filters?.sort === "level_desc") orderBy = [{ itemLevel: "desc" }, { createdAt: "desc" }];

        const listings = await db.marketListing.findMany({
            where,
            include: MARKET_INCLUDE,
            orderBy,
            take: MARKET_LIMITS.CATALOG_PAGE_SIZE,
        });

        // Correction 13/09 — référentiel (cache 5 min) pour rétablir les libellés
        // exacts et le **signe** des malus à l'affichage.
        const referential = await loadMarketReferential();

        return { success: true, data: listings.map((listing) => withDisplayReadyIcons(withDisplayReadyStats(listing, referential))) };
    } catch (error) {
        logger.error("[getMarketListings] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/** Fiche d'une annonce (isolation stricte : appartient à la guilde du contexte). */
export async function getMarketListing(
    guildId: string,
    listingId: string
): Promise<ActionResponse<MarketListingDetail>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;

        const parsed = z.string().min(1).safeParse(listingId);
        if (!parsed.success) return { success: false, error: "Annonce introuvable" };

        const listing = await db.marketListing.findFirst({
            where: { id: parsed.data, guildId: guildConfig.id, deletedAt: null },
            include: MARKET_INCLUDE,
        });
        if (!listing) return { success: false, error: "Annonce introuvable" };

        const isOwner = listing.profileId === user.profileId;
        // Brouillons / retirées : visibles uniquement par le vendeur ou un modérateur.
        if ((listing.status === "DRAFT" || listing.status === "WITHDRAWN") && !isOwner && !user.canManageMarket) {
            return { success: false, error: "Annonce introuvable" };
        }

        // S7.8 — la réservation active est lue **seulement pour la fiche** (une
        // requête indexée) et uniquement sur une annonce réservée : le catalogue
        // n'a pas besoin du pseudo du réservataire, seulement de l'échéance
        // (`MarketListing.reservedUntil`, déjà porté par la ligne).
        const reservationRow =
            listing.status === "RESERVED"
                ? await db.marketReservation.findFirst({
                      where: { listingId: listing.id, status: "ACTIVE" },
                      orderBy: { createdAt: "desc" },
                      select: { id: true, status: true, expiresAt: true, buyerProfileId: true },
                  })
                : null;

        // Correction 13/09 — même référentiel que le catalogue (cache 5 min) :
        // libellés exacts + signe des malus sur la fiche.
        const referential = await loadMarketReferential();

        /**
         * 🕒 Constat beta (14/09/2026) — **timeline des offres** (décision user :
         * « un historique en live des offres validées / non validées, une sorte de
         * timeline sous l'item »).
         *
         * 🔒 §13.7 — une timeline visible par **toute la guilde** ne peut porter
         * **ni montant ni identité** : on ne sélectionne donc que `status` et les
         * horodatages (jamais `offeredKamas`, `tradeDescription`, `note`,
         * `buyerProfileId`). Le détail chiffré reste dans le centre de négociation
         * (privé vendeur/offrant). Lecture **bornée** (`take`) et **scopée** par la
         * guilde de l'annonce (isolation §16.2).
         */
        const offerRows = await db.marketOffer.findMany({
            where: { listingId: listing.id, listing: { guildId: guildConfig.id } },
            orderBy: { createdAt: "desc" },
            take: MARKET_OFFER_TIMELINE_LIMIT,
            select: { id: true, status: true, createdAt: true, updatedAt: true },
        });
        const offerHistory: MarketOfferTimelineEntry[] = offerRows.map((row) => ({
            id: row.id,
            status: row.status,
            // Une offre `PENDING` s'est « passée » à sa création ; une offre
            // tranchée (acceptée/refusée/annulée/expirée) à sa dernière écriture.
            at: (row.status === "PENDING" ? row.createdAt : row.updatedAt).toISOString(),
        }));

        return {
            success: true,
            data: {
                ...withDisplayReadyIcons(withDisplayReadyStats(listing, referential)),
                reservation: reservationRow
                    ? await buildReservationView(reservationRow, user.profileId ?? null, guildConfig.id)
                    : null,
                offerHistory,
            },
        };
    } catch (error) {
        logger.error("[getMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/** Sélection commune aux offres du centre de négociation (S4.10). */
const NEGOTIATION_OFFER_SELECT = {
    id: true,
    listingId: true,
    status: true,
    counterOfId: true,
    buyerProfileId: true,
    offeredKamas: true,
    tradeDescription: true,
    note: true,
    createdAt: true,
    expiresAt: true,
    listing: {
        select: {
            id: true,
            title: true,
            // S8.15 — **jet déclaré** de l'annonce : affiché dans la ligne d'offre
            // avec les icônes officielles (projection **lecture seule**, isolée
            // par la guilde de l'offre via `NEGOTIATION_OFFER_SELECT`).
            stats: true,
        },
    },
} as const;

/** Ligne brute renvoyée par `NEGOTIATION_OFFER_SELECT`. */
type NegotiationOfferRow = {
    id: string;
    listingId: string;
    status: MarketOfferStatus;
    counterOfId: string | null;
    buyerProfileId: string;
    offeredKamas: number | null;
    tradeDescription: string | null;
    note: string | null;
    createdAt: Date;
    expiresAt: Date | null;
    listing: { id: string; title: string; stats: MarketStatLineView[] };
};

/** Nombre d'offres conservées dans l'historique « mes offres » (S4.10). */
const MARKET_NEGOTIATION_HISTORY_LIMIT = 20;

/**
 * 🕒 Nombre d'événements de la **timeline publique** d'une annonce (constat
 * beta 14/09). Volontairement petit : c'est un **indicateur d'activité**, pas
 * un journal (le détail vit dans la négociation, privée).
 */
const MARKET_OFFER_TIMELINE_LIMIT = 12;

/**
 * Entrée **anonyme** de la timeline des offres — §13.7 : le **statut** et la
 * **date**, jamais un montant ni l'identité d'un offrant.
 */
export type MarketOfferTimelineEntry = {
    id: string;
    status: MarketOfferStatus;
    /** Horodatage de l'événement (ISO 8601). */
    at: string;
};

/**
 * Met une ligne `MarketOffer` en forme pour le centre de négociation (§14.1).
 *
 * Les capacités (`canRespond` / `canCancel`) sont calculées **serveur** : une
 * offre `PENDING` mais déjà **périmée** n'est plus actionnable (l'expiration est
 * écrite par le cron, §15.1 point 5 — le moteur la refuserait de toute façon).
 */
function toNegotiationOffer(
    row: NegotiationOfferRow,
    params: { role: "AUTHOR" | "COUNTERPART"; counterpart: MarketCounterpartProfile | null; now: number }
): MarketNegotiationOffer {
    const live = row.status === "PENDING" && !(row.expiresAt && row.expiresAt.getTime() <= params.now);
    return {
        id: row.id,
        listingId: row.listing.id,
        listingTitle: row.listing.title,
        status: row.status,
        isCounter: row.counterOfId !== null,
        role: params.role,
        offeredKamas: row.offeredKamas,
        tradeDescription: row.tradeDescription,
        note: row.note,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
        // S8.14 — le libellé texte est **dérivé** du DTO : une seule source.
        counterpartLabel: params.counterpart?.name ?? null,
        counterpart: params.counterpart,
        // S8.15 — jet déclaré de l'annonce (copie explicite, jamais un spread
        // qui laisserait fuiter des colonnes futures).
        listingStats: row.listing.stats.map((stat) => ({
            id: stat.id,
            effectId: stat.effectId,
            characteristic: stat.characteristic,
            label: stat.label,
            actualValue: stat.actualValue,
            origin: stat.origin,
            naturalMin: stat.naturalMin,
            naturalMax: stat.naturalMax,
        })),
        // Répondre = être **la contrepartie** (§11.4) ; retirer = être l'**auteur**.
        canRespond: live && params.role === "COUNTERPART",
        canCancel: live && params.role === "AUTHOR",
    };
}

/** « Mon espace » (S1.23 / S1.31) : mes annonces actives, mes archives et, depuis S4.10, mon centre de négociation. */
export async function getMyMarketData(guildId: string): Promise<ActionResponse<MyMarketData>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const rows = await db.marketListing.findMany({
            where: { guildId: guildConfig.id, profileId: user.profileId, deletedAt: null },
            include: MARKET_INCLUDE,
            orderBy: [{ updatedAt: "desc" }],
        });

        // BUG-1 — icônes **normalisées** (proxy auto-siphon) y compris pour les
        // annonces déjà en base : la vignette de « Mon espace » ne peut pas 404.
        // Constat beta — on écarte ici les lignes de **métadonnées** (`0 → 0`,
        // « Échangeable : ») : le **résumé** de jet et son compteur
        // (« + N autre(s) ligne(s) ») restent justes sur une annonce ancienne.
        const displayRows = rows.map((row) => ({
            ...withDisplayReadyIcons(row),
            stats: row.stats.filter(isStatBearingStatRow),
        }));
        const active = displayRows.filter((row) => !MARKET_TERMINAL_STATUSES.includes(row.status));
        const archived = displayRows.filter((row) => MARKET_TERMINAL_STATUSES.includes(row.status));

        // S4.10 — centre de négociation. Une seule règle de lecture, deux listes :
        //  • « reçues » : offres `PENDING` déposées par d'autres sur mes annonces ;
        //  • « mes offres » : celles dont je suis l'auteur (en cours **et**
        //    tranchées), **plus** les contre-offres qui me répondent — une
        //    contre-offre est écrite au nom de son auteur, pas du destinataire,
        //    donc c'est `counterOfId` qui dit « c'est à moi de répondre » (§11.4).
        const receivedRows = rows.length
            ? await db.marketOffer.findMany({
                  where: {
                      listingId: { in: rows.map((row) => row.id) },
                      status: "PENDING",
                      buyerProfileId: { not: user.profileId },
                  },
                  select: NEGOTIATION_OFFER_SELECT,
                  orderBy: [{ createdAt: "desc" }],
              })
            : [];

        const myOfferRows = await db.marketOffer.findMany({
            where: {
                buyerProfileId: user.profileId,
                listing: { guildId: guildConfig.id, deletedAt: null },
            },
            select: NEGOTIATION_OFFER_SELECT,
            orderBy: [{ createdAt: "desc" }],
            take: MARKET_NEGOTIATION_HISTORY_LIMIT,
        });

        const incomingRows = myOfferRows.length
            ? await db.marketOffer.findMany({
                  where: { counterOfId: { in: myOfferRows.map((offer) => offer.id) }, status: "PENDING" },
                  select: NEGOTIATION_OFFER_SELECT,
                  orderBy: [{ createdAt: "desc" }],
              })
            : [];

        // S8.14 — **bulles profil** des contreparties : `MarketOffer.buyerProfileId`
        // n'a pas de relation Prisma, une requête dédiée évite une jointure
        // implicite. Les identifiants viennent d'offres **déjà filtrées par
        // guilde** : la lecture reste isolée (§16.2).
        const counterpartIds = Array.from(
            new Set(
                [...receivedRows, ...incomingRows]
                    .map((offer) => offer.buyerProfileId)
                    .filter((profileId) => profileId !== user.profileId)
            )
        );
        const counterpartProfiles = counterpartIds.length
            ? await db.userProfile.findMany({
                  where: { id: { in: counterpartIds } },
                  select: {
                      id: true,
                      pseudoDofus: true,
                      discordNickname: true,
                      classe: true,
                      // Avatar Discord : DTO **minimal** (id interne + nom + image),
                      // jamais l'identifiant Discord lui-même (§13.7).
                      user: { select: { image: true } },
                  },
              })
            : [];
        const counterpartByProfileId = new Map<string, MarketCounterpartProfile>(
            counterpartProfiles.map((profile) => [
                profile.id,
                {
                    id: profile.id,
                    name: profile.pseudoDofus?.trim() || profile.discordNickname?.trim() || "Membre",
                    image: profile.user?.image ?? null,
                    classe: profile.classe ?? null,
                },
            ])
        );

        const now = Date.now();
        const receivedOffers = receivedRows.map((row) =>
            toNegotiationOffer(row, {
                role: "COUNTERPART",
                counterpart: counterpartByProfileId.get(row.buyerProfileId) ?? null,
                now,
            })
        );
        const sentOffers = [
            ...myOfferRows.map((row) =>
                toNegotiationOffer(row, { role: "AUTHOR", counterpart: null, now })
            ),
            ...incomingRows.map((row) =>
                toNegotiationOffer(row, {
                    role: "COUNTERPART",
                    counterpart: counterpartByProfileId.get(row.buyerProfileId) ?? null,
                    now,
                })
            ),
        ];

        return { success: true, data: { active, archived, receivedOffers, sentOffers } };
    } catch (error) {
        logger.error("[getMyMarketData] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}


// ---------------------------------------------------------------------------
// RÉSERVATIONS (S4.2)
// ---------------------------------------------------------------------------

/**
 * Réserve une annonce `ACTIVE` « au prix » (l'acheteur ne peut pas être le
 * vendeur). Le verrou transactionnel de §11.3 et l'unicité de la réservation
 * active vivent dans `reserveMarketListingCore()`, **partagé** avec les
 * interactions Discord : une seule implémentation, deux points d'entrée.
 */
export async function reserveMarketListing(
    guildId: string,
    listingId: string
): Promise<ActionResponse<{ reservationId: string }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = z.string().min(1).max(64).safeParse(listingId);
        if (!parsed.success) return { success: false, error: "Annonce introuvable" };

        const session = await auth();
        const outcome = await reserveMarketListingCore({
            guildConfigId: guildConfig.id,
            listingId: parsed.data,
            buyerProfileId: user.profileId,
            buyerUserId: session?.user?.id ?? user.id ?? "",
            reservationHours: guildConfig.marketReservationHours,
        });
        if (!outcome.ok) return { success: false, error: outcome.error };

        revalidatePath(`/dashboard/${guildId}/marche`);
        return { success: true, data: { reservationId: outcome.reservationId } };
    } catch (error) {
        logger.error("[reserveMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/**
 * 🧺 **Option A (§A4)** — « **Réserver cet objet** » depuis la **fiche SigilOS**
 * (`/dashboard/<guild>/marche/<listingId>`), exactement comme le fait le bouton du
 * message Discord par objet.
 *
 * Réutilise le moteur partagé `reserveBundleComponentCore()` (§13.4 : aucune règle
 * dupliquée) : la disponibilité de l'objet est portée par le `WHERE` de l'`updateMany`
 * (`status: "AVAILABLE"`) ⇒ deux clics simultanés, un seul gagne. Le contexte
 * acheteur (profil SigilOS) **et** la guilde interne sont résolus côté serveur ;
 * `listingId`/`componentId` sont bornés par Zod et re-vérifiés par le moteur
 * (l'objet doit appartenir à l'annonce **et** à la guilde — isolation §16.2).
 *
 * Après succès : le vendeur est prévenu (§11.9) et les messages Discord du lot sont
 * resynchronisés — les deux appels sont **non bloquants** (une panne d'alerte ne
 * peut pas transformer une réservation déjà commitée en échec affiché).
 */
export async function reserveMarketBundleComponent(
    guildId: string,
    listingId: string,
    componentId: string
): Promise<ActionResponse<{ reservationId: string; priceKamas: number }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = z
            .object({
                listingId: z.string().min(1).max(64),
                componentId: z.string().min(1).max(64),
            })
            .safeParse({ listingId, componentId });
        if (!parsed.success) return { success: false, error: "Objet introuvable" };

        const session = await auth();
        const outcome = await reserveBundleComponentCore({
            guildId: guildConfig.id,
            listingId: parsed.data.listingId,
            componentId: parsed.data.componentId,
            buyerProfileId: user.profileId,
            buyerUserId: session?.user?.id ?? user.id ?? "",
            reservationHours: guildConfig.marketReservationHours,
        });
        if (!outcome.success) return { success: false, error: outcome.error };

        // §11.9 — le vendeur est la cible n°1 (notification + mention dans le fil).
        try {
            const listing = await db.marketListing.findFirst({
                where: { id: parsed.data.listingId, guildId: guildConfig.id },
                select: {
                    id: true,
                    title: true,
                    userId: true,
                    profileId: true,
                    guild: { select: { discordGuildId: true } },
                },
            });
            if (listing) {
                await notifyMarketSellerActivity({
                    type: "MARKET_RESERVED",
                    ownerUserId: listing.userId,
                    ownerProfileId: listing.profileId,
                    actorProfileId: user.profileId,
                    listingId: listing.id,
                    discordGuildId: listing.guild.discordGuildId,
                    itemLabel: listing.title,
                    reservationHours: reservationHoursForLabel(guildConfig),
                });
            }
        } catch (err) {
            logger.warn("[reserveMarketBundleComponent] alerte vendeur différée", { err: String(err) });
        }

        // Messages Discord du lot (l'objet réservé passe en « réservé ») — différé.
        void syncListingMessage(parsed.data.listingId).catch((err) =>
            logger.warn("[reserveMarketBundleComponent] synchronisation Discord différée", {
                listingId: parsed.data.listingId,
                err: String(err),
            })
        );

        revalidatePath(`/dashboard/${guildId}/marche`);
        revalidatePath(`/dashboard/${guildId}/marche/${parsed.data.listingId}`);
        return {
            success: true,
            data: {
                reservationId: outcome.data.reservationId,
                priceKamas: outcome.data.priceKamas,
            },
        };
    } catch (error) {
        logger.error("[reserveMarketBundleComponent] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/** Durée de réservation lisible transmise aux notifications (§11.2). */
function reservationHoursForLabel(guildConfig: { marketReservationHours: number }): number {
    return Math.max(1, guildConfig.marketReservationHours);
}

/**
 * Annule une réservation `ACTIVE` — **acheteur ou vendeur** (§11.2).
 *
 * Le rôle n'est **jamais** transmis par le client : il est déduit des identités
 * résolues par le contexte serveur (§16.2). La garde de statut, la remise en
 * vente de l'annonce et les deux notifications §11.9 vivent dans
 * `cancelMarketReservationCore()`, partagé avec les interactions Discord (§13.4).
 */
export async function cancelMarketReservation(
    guildId: string,
    reservationId: string,
    reason?: string | null
): Promise<ActionResponse<{ cancelledBy: "BUYER" | "SELLER" }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = z.string().min(1).max(64).safeParse(reservationId);
        if (!parsed.success) return { success: false, error: "Réservation introuvable" };

        const session = await auth();
        const outcome = await cancelMarketReservationCore({
            guildConfigId: guildConfig.id,
            reservationId: parsed.data,
            actorProfileId: user.profileId,
            actorUserId: session?.user?.id ?? user.id ?? "",
            reason: sanitizeMarketText(reason),
        });
        if (!outcome.ok) return { success: false, error: outcome.error };

        revalidatePath(`/dashboard/${guildId}/marche`);
        return { success: true, data: { cancelledBy: outcome.cancelledBy } };
    } catch (error) {
        logger.error("[cancelMarketReservation] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/**
 * R3 (ratifié) — **le vendeur lève la réservation en cours** (« Lever la
 * réservation ») : l'annonce repasse `ACTIVE`, l'acheteur est prévenu, et les
 * offres reçues redeviennent **acceptables** (le serveur refuse l'acceptation
 * tant qu'une réservation est active, cf. `respondToMarketOfferCore`).
 *
 * 🛡️ Sécurité : garde **propriétaire** explicite, lue en base et scopée par la
 * guilde du contexte (fail-closed) — `cancelMarketReservationCore()` n'autorise
 * que l'acheteur ou le vendeur, et cette action refuse **avant** d'y entrer si
 * le lecteur n'est pas le vendeur ; garde de statut **dans le `WHERE`** du core ;
 * aucun identifiant Discord en entrée (ids internes uniquement).
 */
export async function releaseMarketReservation(
    guildId: string,
    reservationId: string
): Promise<ActionResponse<{ listingId: string }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = z.string().min(1).max(64).safeParse(reservationId);
        if (!parsed.success) return { success: false, error: "Réservation introuvable" };

        // Garde **propriétaire** (isolation par la guilde du contexte).
        const reservation = await db.marketReservation.findFirst({
            where: { id: parsed.data, listing: { guildId: guildConfig.id, deletedAt: null } },
            select: { listing: { select: { id: true, profileId: true } } },
        });
        if (!reservation) return { success: false, error: "Réservation introuvable" };
        if (reservation.listing.profileId !== user.profileId) {
            return { success: false, error: "Seul le vendeur peut lever la réservation." };
        }

        const session = await auth();
        const outcome = await cancelMarketReservationCore({
            guildConfigId: guildConfig.id,
            reservationId: parsed.data,
            actorProfileId: user.profileId,
            actorUserId: session?.user?.id ?? user.id ?? "",
        });
        if (!outcome.ok) return { success: false, error: outcome.error };

        revalidatePath(`/dashboard/${guildId}/marche/${reservation.listing.id}`);
        revalidatePath(`/dashboard/${guildId}/marche`);
        return { success: true, data: { listingId: reservation.listing.id } };
    } catch (error) {
        logger.error("[releaseMarketReservation] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}


// ---------------------------------------------------------------------------
// OFFRES (S4.4 — §11.4 / §13.5)
// ---------------------------------------------------------------------------

/** Saisie d'offre du dashboard : kamas tolérants (`"12 500 k"`), 2 textes facultatifs. */
export type MarketOfferInput = {
    /** Montant saisi en texte (`KAMAS_MAX` §11.4) ; vide ⇒ aucun montant offert. */
    offeredKamas?: string | number | null;
    /** Troc proposé (facultatif). */
    tradeDescription?: string | null;
    /** Message au vendeur (facultatif). */
    note?: string | null;
};

/**
 * Crée une offre `PENDING` sur une annonce négociable (§11.4).
 *
 * La **règle métier** (« kamas > 0 **ou** troc non vide », plafond Int32, refus
 * de sa propre annonce, isolation de guilde, statut `ACTIVE`) vit **une seule
 * fois** dans `createMarketOfferCore()` — **partagé** avec la soumission de la
 * modale Discord (S4.4, §13.4). Cette action ne fait donc que : résoudre le
 * contexte serveur (§16.2), **normaliser** la saisie avec la même fonction pure
 * que Discord (`normalizeMarketOfferDraft`) et déléguer.
 */
export async function createMarketOffer(
    guildId: string,
    listingId: string,
    input: MarketOfferInput = {}
): Promise<ActionResponse<{ offerId: string }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = z.string().min(1).max(64).safeParse(listingId);
        if (!parsed.success) return { success: false, error: "Annonce introuvable" };

        const draft = normalizeMarketOfferDraft({
            kamas:
                input.offeredKamas === null || input.offeredKamas === undefined
                    ? ""
                    : String(input.offeredKamas),
            trade: input.tradeDescription ?? "",
            note: input.note ?? "",
        });

        const session = await auth();
        const outcome = await createMarketOfferCore({
            guildConfigId: guildConfig.id,
            listingId: parsed.data,
            buyerProfileId: user.profileId,
            buyerUserId: session?.user?.id ?? user.id ?? "",
            negotiationsEnabled: guildConfig.marketNegotiationsEnabled,
            offerHours: guildConfig.marketOfferHours,
            offeredKamas: draft.offeredKamas,
            tradeDescription: draft.tradeDescription,
            note: draft.note,
            invalid: draft.invalid,
        });
        if (!outcome.ok) return { success: false, error: outcome.error };

        revalidatePath(`/dashboard/${guildId}/marche`);
        return { success: true, data: { offerId: outcome.offerId } };
    } catch (error) {
        logger.error("[createMarketOffer] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}


// ---------------------------------------------------------------------------
// RÉPONSE DU VENDEUR (S4.9 — §11.4 / §14.1)
// ---------------------------------------------------------------------------

/**
 * Répond à une offre reçue : `ACCEPT` (l'annonce passe `RESERVED` au prix de
 * l'offre, une réservation est créée, les autres offres expirent) ou `DECLINE`.
 *
 * Toute la règle — qui a le droit de répondre (le **vendeur** sur une offre
 * d'origine, l'auteur de l'offre référencée sur une contre-offre), offre encore
 * `PENDING`, offre non périmée, conflit de réservation/vente simultanée, journal,
 * embed et notifications (§11.9) — vit **une seule fois** dans
 * `respondToMarketOfferCore()`, partagé avec les interactions Discord (§13.4).
 *
 * S4.10 — `COUNTER` refuse l'offre courante et dépose une **contre-offre**
 * `PENDING` rattachée par `counterOfId` (§11.4). La saisie passe par la **même**
 * normalisation pure que la modale Discord (`normalizeMarketOfferDraft`).
 */
export async function respondToMarketOffer(
    guildId: string,
    offerId: string,
    decision: MarketOfferDecisionInput,
    counter: MarketOfferInput = {}
): Promise<
    ActionResponse<{
        status: "ACCEPTED" | "DECLINED" | "COUNTERED";
        reservationId?: string;
        expiresAt?: string;
        counterOfferId?: string;
    }>
> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = z.string().min(1).max(64).safeParse(offerId);
        if (!parsed.success) return { success: false, error: "Offre introuvable" };
        const parsedDecision = z.enum(["ACCEPT", "DECLINE", "COUNTER"]).safeParse(decision);
        if (!parsedDecision.success) return { success: false, error: "Décision invalide" };

        // Le nettoyage de la contre-offre est fait **ici** (kamas tolérants
        // « 12 500 k », textes bornés) puis vérifié par le moteur : une saisie
        // illisible est refusée en clair, jamais ramenée en silence (§0.1).
        let counterDraft: MarketOfferCounterDraft | undefined;
        if (parsedDecision.data === "COUNTER") {
            const draft = normalizeMarketOfferDraft({
                kamas:
                    counter.offeredKamas === null || counter.offeredKamas === undefined
                        ? ""
                        : String(counter.offeredKamas),
                trade: counter.tradeDescription ?? "",
                note: counter.note ?? "",
            });
            counterDraft = {
                offeredKamas: draft.offeredKamas,
                tradeDescription: draft.tradeDescription,
                note: draft.note,
                invalid: draft.invalid,
            };
        }

        const session = await auth();
        const outcome = await respondToMarketOfferCore({
            guildConfigId: guildConfig.id,
            offerId: parsed.data,
            responderUserId: session?.user?.id ?? user.id ?? "",
            responderProfileId: user.profileId,
            decision: parsedDecision.data,
            reservationHours: guildConfig.marketReservationHours,
            offerHours: guildConfig.marketOfferHours,
            counter: counterDraft,
        });
        if (!outcome.ok) return { success: false, error: outcome.error };

        revalidatePath(`/dashboard/${guildId}/marche`);
        return {
            success: true,
            data: {
                status: outcome.status,
                reservationId: outcome.reservationId,
                expiresAt: outcome.expiresAt?.toISOString(),
                counterOfferId: outcome.counterOfferId,
            },
        };
    } catch (error) {
        logger.error("[respondToMarketOffer] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/**
 * Retire une offre que **j'ai déposée** (S4.10, §14.1) tant qu'elle est `PENDING`.
 *
 * Aucune notification n'est émise : §11.9 ne prévoit rien pour un retrait
 * volontaire et D30 interdit tout message privé. Le compteur public « N offre(s)
 * en cours » (S4.7) est réécrit après coup, sans jamais bloquer le membre.
 */
export async function cancelMarketOffer(
    guildId: string,
    offerId: string
): Promise<ActionResponse<{ offerId: string }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = z.string().min(1).max(64).safeParse(offerId);
        if (!parsed.success) return { success: false, error: "Offre introuvable" };

        const session = await auth();
        const outcome = await cancelMarketOfferCore({
            guildConfigId: guildConfig.id,
            offerId: parsed.data,
            actorUserId: session?.user?.id ?? user.id ?? "",
        });
        if (!outcome.ok) return { success: false, error: outcome.error };

        revalidatePath(`/dashboard/${guildId}/marche`);
        return { success: true, data: { offerId: outcome.offerId } };
    } catch (error) {
        logger.error("[cancelMarketOffer] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// SIGNALEMENT (S4.11 — §6.9)
// ---------------------------------------------------------------------------

/** Motif de signalement validé (liste unique `MARKET_REPORT_REASONS`). */
export type MarketReportReasonInput = (typeof MARKET_REPORT_REASONS)[number];

/**
 * Signale une annonce (§6.9) : ouvre un **dossier de modération** avec l'état
 * de l'annonce **figé** (`snapshot`) et journalise `LISTING_REPORTED`.
 *
 * Un signalement ne sanctionne **jamais** automatiquement : il donne au
 * modérateur le contexte et l'accès au journal d'audit de l'annonce. Un membre
 * signale une seule fois par annonce, et **jamais la sienne** (§8.2).
 */
export async function reportMarketListing(
    guildId: string,
    listingId: string,
    reason: MarketReportReasonInput,
    details?: string | null
): Promise<ActionResponse<{ reportId: string }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = z.string().min(1).max(64).safeParse(listingId);
        if (!parsed.success) return { success: false, error: "Annonce introuvable" };
        const parsedReason = z.enum(MARKET_REPORT_REASONS).safeParse(reason);
        if (!parsedReason.success) return { success: false, error: "Motif invalide" };

        const listing = await db.marketListing.findFirst({
            where: { id: parsed.data, guildId: guildConfig.id, deletedAt: null },
            select: {
                id: true,
                profileId: true,
                status: true,
                type: true,
                title: true,
                priceKamas: true,
                negotiable: true,
                renewCount: true,
                publishedAt: true,
                expiresAt: true,
            },
        });
        if (!listing) return { success: false, error: "Annonce introuvable" };
        if (listing.profileId === user.profileId) {
            return { success: false, error: "Tu ne peux pas signaler ta propre annonce." };
        }
        // Un brouillon n'est pas public : rien à signaler (§11.1).
        if (listing.status === "DRAFT") {
            return { success: false, error: "Cette annonce n'est pas encore publiée." };
        }

        const existing = await db.marketReport.findFirst({
            where: { listingId: listing.id, reporterProfileId: user.profileId },
            select: { status: true },
        });
        if (existing) {
            return {
                success: false,
                error:
                    existing.status === "CLOSED"
                        ? "Tu as déjà signalé cette annonce : le dossier est clos."
                        : "Tu as déjà signalé cette annonce — le dossier est ouvert.",
            };
        }

        const session = await auth();
        const actorUserId = session?.user?.id ?? user.id ?? "";
        const report = await db.marketReport.create({
            data: {
                listingId: listing.id,
                reporterUserId: actorUserId,
                reporterProfileId: user.profileId,
                reason: parsedReason.data,
                details: sanitizeMarketText(details),
                // Contexte **figé** : le modérateur juge l'état au moment des faits,
                // même si le vendeur modifie l'annonce entre-temps (§6.9).
                snapshot: {
                    title: listing.title,
                    type: listing.type,
                    status: listing.status,
                    priceKamas: listing.priceKamas,
                    negotiable: listing.negotiable,
                    renewCount: listing.renewCount,
                    publishedAt: listing.publishedAt,
                    expiresAt: listing.expiresAt,
                    sellerProfileId: listing.profileId,
                    capturedAt: new Date().toISOString(),
                },
            },
            select: { id: true },
        });

        await writeMarketAuditLog({
            guildId: guildConfig.id,
            listingId: listing.id,
            actorUserId,
            action: MARKET_AUDIT_ACTIONS.LISTING_REPORTED,
            nextData: { reportId: report.id, reason: parsedReason.data },
        });

        revalidatePath(`/dashboard/${guildId}/marche`);
        return { success: true, data: { reportId: report.id } };
    } catch (error) {
        logger.error("[reportMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// CRÉATION & MISE À JOUR (S1.14, S1.32)
// ---------------------------------------------------------------------------

/**
 * S8.10 — champs de forge **persistés** (toujours définis, jamais `undefined`).
 * Le libellé de Transcendance est **dénormalisé** (robustesse d'affichage) avec
 * repli sur le libellé officiel ; il est vidé dès qu'aucune rune n'est déclarée.
 */
function toForgeData(data: z.infer<typeof marketListingBaseSchema>) {
    const transcendent = data.transcendenceRuneId != null;
    return {
        transcendenceRuneId: data.transcendenceRuneId ?? null,
        transcendenceLabel: transcendent
            ? sanitizeMarketText(data.transcendenceLabel) ?? TRANSCENDENCE_LABEL
            : null,
        strikeElement: data.strikeElement ?? null,
        elementPotionId: data.elementPotionId ?? null,
        elementPotionTier: data.elementPotionTier ?? null,
        huntingWeapon: sanitizeMarketText(data.huntingWeapon),
    };
}

/**
 * Champs Dracorune persistés (4 colonnes nullables). Le libellé et la cible
 * sont **dérivés côté serveur** (jamais crus du client) ; `from` résume les
 * lignes réellement converties.
 */
function toDracoruneData(
    data: z.infer<typeof marketListingBaseSchema>,
    stats: readonly { label: string; actualValue?: number | null }[]
) {
    const type = data.dracoruneType ?? null;
    if (!type || !isDracoruneType(type)) {
        return { dracoruneType: null, dracoruneLabel: null, dracoruneFrom: null, dracoruneTo: null };
    }
    const built = buildDracoruneFields({
        type,
        stats,
        target: type === "IVOIRE" ? data.dracoruneTo ?? null : null,
    });
    return {
        dracoruneType: built.dracoruneType,
        dracoruneLabel: built.dracoruneLabel,
        dracoruneFrom: sanitizeMarketText(built.dracoruneFrom) ?? built.dracoruneFrom,
        dracoruneTo: built.dracoruneTo,
    };
}

/**
 * S8.11 — applique les gardes de forge au moment de l'**écriture**.
 *
 * 🛡️ La famille de l'objet est relue au **catalogue** (`GameItem`) : un libellé
 * envoyé par le client n'est **jamais** cru. Objet absent du catalogue ⇒
 * `isWeaponItem()` faux ⇒ l'élément de frappe est refusé (fail-closed).
 * ⚡ Une annonce **sans** forge ne paie aucune requête supplémentaire.
 */
async function guardForgeDeclaration(
    data: z.infer<typeof marketListingBaseSchema>,
    stats: readonly { label: string; origin?: string | null; quality?: string | null }[]
): Promise<string | null> {
    const declaresDracorune = Boolean(data.dracoruneType);
    const hasForge =
        data.transcendenceRuneId != null ||
        data.strikeElement != null ||
        data.elementPotionId != null ||
        data.elementPotionTier != null ||
        Boolean(data.huntingWeapon) ||
        declaresDracorune;

    const item =
        hasForge && data.dofusDbItemId
            ? await db.gameItem.findUnique({
                  where: { ankamaId: data.dofusDbItemId },
                  select: {
                      typeName: true,
                      superTypeName: true,
                      typeId: true,
                      superTypeId: true,
                      category: true,
                      itemSetName: true,
                  },
              })
            : null;

    const policy = item
        ? resolveMarketItemPolicy({
              typeId: item.typeId,
              superTypeId: item.superTypeId,
              typeName: item.typeName,
              category: item.category,
          })
        : null;

    const dracoruneError = validateDracoruneDeclaration({
        dracoruneType: data.dracoruneType ?? null,
        dracoruneTo: data.dracoruneTo ?? null,
        isEquipmentListing: data.type === "EQUIPMENT",
        forgeAllowed: policy?.forgeAllowed ?? false,
        itemSetName: item?.itemSetName ?? null,
        stats: stats.map((stat) => ({
            label: stat.label,
            actualValue: (stat as { actualValue?: number | null }).actualValue ?? null,
            origin: stat.origin ?? "NATIVE",
        })),
    });
    if (dracoruneError) return dracoruneError;

    return validateForgeDeclaration({
        itemSuperTypeName: item?.superTypeName ?? null,
        itemTypeName: item?.typeName ?? null,
        transcendent: data.transcendenceRuneId != null,
        strikeElement: data.strikeElement ?? null,
        elementPotionId: data.elementPotionId ?? null,
        elementPotionTier: data.elementPotionTier ?? null,
        huntingWeapon: data.huntingWeapon ?? null,
        stats: stats.map((stat) => ({
            label: stat.label,
            origin: stat.origin ?? "NATIVE",
            quality: stat.quality ?? null,
        })),
    });
}

/**
 * BUG-11 / T10 — **garde de famille** appliquée à l'écriture.
 *
 * 🛡️ La famille de l'objet est relue **au catalogue** (`GameItem.typeId` /
 * `superTypeId`) : jamais depuis le client. Elle décide de trois choses :
 *   1. la **nature d'annonce** attendue (`RESOURCES_OTHER` ⇒ lot `RESOURCE`,
 *      `EQUIPMENT` / `COSMETIC` ⇒ annonce d'objet `EQUIPMENT`) ;
 *   2. la **forge** : un objet brut (compagnon, Dofus, Trophée, Prysmaradite,
 *      équipement de percepteur, apparat, familier) n'accepte aucune rune ni
 *      potion ;
 *   3. le **jet** : seul un objet modifiable peut déclarer des statistiques
 *      (les Ressources / Autres et le Cosmétique se vendent tels quels).
 *
 * Un objet absent du catalogue est **refusé** (fail-closed) : on n'invente
 * jamais une famille pour laisser passer une déclaration.
 */
async function guardItemFamilyPolicy(
    data: z.infer<typeof marketListingBaseSchema>,
    statsCount: number
): Promise<string | null> {
    // Constat beta — un **lot** ne porte jamais de jet, **même sans objet du
    // catalogue** (`dofusDbItemId` null) : la règle ne dépend donc pas du
    // catalogue. Avant, un lot composite pouvait transporter des stats
    // siphonnées (« Échangeable », « Compatible avec »…) affichées comme un jet.
    if (data.type === "RESOURCE" && statsCount > 0) {
        return "Une annonce de ressources se vend telle quelle : aucune statistique ne peut être déclarée.";
    }

    if (!data.dofusDbItemId) return null; // lots composites saisis à la main

    const item = await db.gameItem.findUnique({
        where: { ankamaId: data.dofusDbItemId },
        select: { typeId: true, superTypeId: true, typeName: true, category: true },
    });
    if (!item) return "Objet inconnu du catalogue : choisis un objet existant.";

    const policy = resolveMarketItemPolicy({
        typeId: item.typeId,
        superTypeId: item.superTypeId,
        typeName: item.typeName,
        category: item.category,
    });
    const expectedType = marketListingKindForFamily(policy.family);
    const label = MARKET_ITEM_FAMILY_LABELS[policy.family];

    if (data.type !== expectedType) {
        return `Nature d'annonce incohérente pour « ${item.typeName} » (${label}).`;
    }

    const declaresForge =
        data.transcendenceRuneId != null ||
        data.strikeElement != null ||
        data.elementPotionId != null ||
        data.elementPotionTier != null ||
        Boolean(data.huntingWeapon) ||
        Boolean(data.dracoruneType);

    if (declaresForge && !policy.forgeAllowed) {
        return `« ${item.typeName} » (${label}) ne peut pas être forgemagé : vente brute uniquement.`;
    }
    if (statsCount > 0 && !policy.statEditorAllowed) {
        return `« ${item.typeName} » (${label}) se vend tel quel : aucune statistique ne peut être déclarée.`;
    }
    return null;
}

/** Valide la cohérence métier d'une annonce (item catalogue / contenu du lot). */
function validateListingCoherence(input: z.infer<typeof marketListingBaseSchema>): string | null {
    if (input.type === "EQUIPMENT" && !input.dofusDbItemId) {
        return "Choisis un objet du catalogue pour une annonce d'équipement.";
    }
    if (input.type === "RESOURCE" && input.components.length === 0 && !input.quantity) {
        return "Renseigne au moins une ressource (lot) ou une quantité.";
    }
    // Lot M1-finalisation — vente sans prix ni troc = cul-de-sac (BUNDLE :
    // prix par objet, déjà validé par `bundleItemsSchema`).
    if (input.type === "EQUIPMENT" || input.type === "RESOURCE") {
        const priceError = salePriceError({ priceKamas: input.priceKamas, acceptsTrade: input.acceptsTrade });
        if (priceError) return priceError;
    }
    // Lot M1-finalisation — vente sans prix ni troc = cul-de-sac (BUNDLE :
    // prix par objet, déjà validé par `bundleItemsSchema`).
    if ((input.type === "EQUIPMENT" || input.type === "RESOURCE") && !input.dofusDbItemId) {
        // (gardé pour la lisibilité : la règle item est ci-dessus)
    }
    // Lot M1 — une recherche exige objet + quantité + budget (prix max).
    // Règle pure partagée (`listing-schemas.ts`, testée) : un seul endroit.
    if (input.type === "WANTED") {
        return wantedBasicsError({
            dofusDbItemId: input.dofusDbItemId,
            quantity: input.quantity,
            priceKamas: input.priceKamas,
            negotiable: input.negotiable,
            statsCount: input.stats.length,
            componentsCount: input.components.length,
            itemsCount: input.items.length,
            hasForge:
                input.transcendenceRuneId != null ||
                input.strikeElement != null ||
                input.elementPotionId != null ||
                input.elementPotionTier != null ||
                Boolean(input.huntingWeapon),
        });
    }
    if (input.minQuantity && input.quantity && input.minQuantity > input.quantity) {
        return "La quantité minimale ne peut pas dépasser la quantité du lot.";
    }
    return null;
}

/** Crée une annonce en `DRAFT` (la publication est une action distincte, §11.1). */
export async function createMarketListing(
    guildId: string,
    input: MarketListingInput
): Promise<ActionResponse<{ id: string }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = marketListingBaseSchema.safeParse(input);
        if (!parsed.success) {
            // Jamais de brut Zod (anglais) vers l'écran : message FR ciblé (10/10/2026).
            return { success: false, error: firstFrenchError(parsed.error).message };
        }
        const data = parsed.data;

        const coherenceError = validateListingCoherence(data);
        if (coherenceError) return { success: false, error: coherenceError };

        // Plafond d'annonces actives par membre (anti-abus, §8.4).
        // Lot M1 — les recherches d'achat (WANTED) ont leur PROPRE compteur
        // (`marketMaxWantedPerMember`, défaut 5) : publier des recherches ne
        // bloque jamais les ventes, et inversement.
        const isWanted = data.type === "WANTED";
        const activeCount = await db.marketListing.count({
            where: {
                guildId: guildConfig.id,
                profileId: user.profileId,
                deletedAt: null,
                ...(isWanted ? { type: "WANTED" } : {}),
                status: { in: ["ACTIVE", "RESERVED"] },
            },
        });
        const wantedQuota = (guildConfig as { marketMaxWantedPerMember?: number | null }).marketMaxWantedPerMember ?? 5;
        const quota = isWanted ? wantedQuota : guildConfig.marketMaxActivePerMember;
        if (activeCount >= quota) {
            return {
                success: false,
                error: isWanted
                    ? `Tu as atteint ton plafond de ${quota} recherches actives.`
                    : `Tu as atteint ton plafond de ${quota} annonces actives.`,
            };
        }

        // ── Lot M1 — recherche d'achat ──────────────────────────────────────
        // Ni jet déclaré, ni forge, ni composants : objet + quantité + budget
        // max + critères validés serveur (pastilles EXO/OVER calculées).
        if (isWanted) {
            const { resolveWantedCriteria } = await import("@/server/market/wanted");
            const session = await auth();
            const criteria = await resolveWantedCriteria(data.dofusDbItemId, data.criteria ?? []);
            if (!criteria.ok) return { success: false, error: criteria.error };
            const item = await db.gameItem.findUnique({
                where: { ankamaId: data.dofusDbItemId as number },
                select: { name: true, level: true, typeName: true },
            });
            const listing = await db.marketListing.create({
                data: {
                    guildId: guildConfig.id,
                    profileId: user.profileId,
                    userId: session?.user?.id ?? "",
                    type: "WANTED",
                    status: "DRAFT",
                    title: data.title,
                    description: sanitizeMarketText(data.description),
                    priceKamas: data.priceKamas ?? null,
                    negotiable: data.negotiable,
                    acceptsTrade: false,
                    dofusDbItemId: data.dofusDbItemId ?? null,
                    itemName: data.itemName ?? item?.name ?? null,
                    itemIconUrl: normalizeItemIconUrl(data.itemIconUrl ?? null, data.dofusDbItemId ?? null),
                    itemLevel: data.itemLevel ?? item?.level ?? null,
                    itemTypeName: data.itemTypeName ?? item?.typeName ?? null,
                    quantity: data.quantity ?? null,
                    unitLabel: data.unitLabel ?? null,
                    wantedTranscendence: data.wantedTranscendence ?? "ANY",
                    lastActivityAt: new Date(),
                    wantedCriteria:
                        criteria.rows.length > 0
                            ? {
                                create: criteria.rows.map((row) => ({
                                    effectId: row.effectId,
                                    characteristic: row.characteristic,
                                    label: row.label,
                                    minValue: row.minValue,
                                    naturalMax: row.naturalMax,
                                    exo: row.exo,
                                    tag: row.tag,
                                })),
                            }
                            : undefined,
                },
                select: { id: true },
            });

            await writeMarketAuditLog({
                guildId: guildConfig.id,
                listingId: listing.id,
                actorUserId: session?.user?.id ?? null,
                action: MARKET_AUDIT_ACTIONS.LISTING_CREATED,
                nextData: { title: data.title, type: "WANTED", priceKamas: data.priceKamas ?? null },
            });

            revalidatePath(`/dashboard/${guildId}/marche`);
            return { success: true, data: { id: listing.id } };
        }

        // ── 🧺 Lot multiple (décision user du 14/09/2026) ────────────────────
        // Le prix vit sur **chaque objet** : la création part dans le moteur
        // partagé (`createBundleListingCore`), qui **revalide** les bornes 2→5 et
        // recalcule le total côté serveur. Aucune règle dupliquée ici (§13.4).
        if (data.type === "BUNDLE") {
            const { createBundleListingCore } = await import("@/server/market/bundle");
            const bundleSession = await auth();
            const created = await createBundleListingCore({
                guildId: guildConfig.id,
                profileId: user.profileId,
                userId: bundleSession?.user?.id ?? "",
                title: data.title,
                description: sanitizeMarketText(data.description),
                items: data.items,
                negotiable: data.negotiable,
                acceptsTrade: data.acceptsTrade,
            });
            if (!created.success) return { success: false, error: created.error };
            return { success: true, data: { id: created.data.listingId } };
        }

        const resolvedStats = await resolveServerStats(data.dofusDbItemId, data.stats);
        // S8.11 — gardes de forge (transcende ⇒ aucun over/exo, armes seules…).
        const forgeError = await guardForgeDeclaration(data, resolvedStats.rows);
        if (forgeError) return { success: false, error: forgeError };
        // BUG-11/T10 — garde de **famille** (nature d'annonce, forge, jet).
        const familyError = await guardItemFamilyPolicy(data, resolvedStats.rows.length);
        if (familyError) return { success: false, error: familyError };

        const session = await auth();
        const listing = await db.marketListing.create({
            data: {
                guildId: guildConfig.id,
                profileId: user.profileId,
                userId: session?.user?.id ?? "",
                type: data.type,
                status: "DRAFT",
                title: data.title,
                description: sanitizeMarketText(data.description),
                forgedBy: sanitizeMarketText(data.forgedBy),
                priceKamas: data.priceKamas ?? null,
                negotiable: data.negotiable,
                acceptsTrade: data.acceptsTrade,
                dofusDbItemId: data.dofusDbItemId ?? null,
                itemName: data.itemName ?? null,
                // BUG-1 — jamais le chemin statique `/uploads/...` en base : le
                // proxy auto-siphon est la seule forme stockée.
                itemIconUrl: normalizeItemIconUrl(data.itemIconUrl ?? null, data.dofusDbItemId ?? null),
                itemLevel: data.itemLevel ?? null,
                itemTypeName: data.itemTypeName ?? null,
                quantity: data.quantity ?? null,
                unitLabel: data.unitLabel ?? null,
                minQuantity: data.minQuantity ?? null,
                statsHash: resolvedStats.hash,
                lastActivityAt: new Date(),
                // S8.10 — forge réelle déclarée (6 colonnes nullables).
                ...toForgeData(data),
                ...toDracoruneData(data, resolvedStats.rows),
                stats:
                    resolvedStats.rows.length > 0
                        ? { create: resolvedStats.rows }
                        : undefined,
                components:
                    data.components.length > 0
                        ? {
                            create: data.components.map((component, index) => ({
                                position: index,
                                dofusDbItemId: component.dofusDbItemId ?? null,
                                name: component.name,
                                // BUG-1 — même normalisation que l'objet (proxy auto-siphon).
                                iconUrl: normalizeItemIconUrl(
                                    component.iconUrl ?? null,
                                    component.dofusDbItemId ?? null
                                ),
                                quantity: component.quantity,
                                unitLabel: component.unitLabel ?? null,
                            })),
                        }
                        : undefined,
            },
            select: { id: true },
        });

        await writeMarketAuditLog({
            guildId: guildConfig.id,
            listingId: listing.id,
            actorUserId: session?.user?.id ?? null,
            action: MARKET_AUDIT_ACTIONS.LISTING_CREATED,
            nextData: { title: data.title, type: data.type, priceKamas: data.priceKamas ?? null },
        });

        revalidatePath(`/dashboard/${guildId}/marche`);
        return { success: true, data: { id: listing.id } };
    } catch (error) {
        logger.error("[createMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}


/**
 * Met à jour une annonce (vendeur uniquement, statuts éditables seulement).
 * Les stats sont **recalculées** intégralement (jamais de `quality` client).
 */
export async function updateMarketListing(
    guildId: string,
    listingId: string,
    input: MarketListingInput
): Promise<ActionResponse> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const existing = await db.marketListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id, deletedAt: null },
            select: { id: true, profileId: true, status: true, title: true, priceKamas: true, type: true },
        });
        if (!existing) return { success: false, error: "Annonce introuvable" };
        if (existing.profileId !== user.profileId) {
            return { success: false, error: "Tu n'es pas le vendeur de cette annonce." };
        }
        if (!["DRAFT", "ACTIVE", "EXPIRED"].includes(existing.status)) {
            return { success: false, error: "Cette annonce ne peut plus être modifiée dans son état actuel." };
        }

        const parsed = marketListingBaseSchema.safeParse(input);
        if (!parsed.success) {
            // Jamais de brut Zod (anglais) vers l'écran : message FR ciblé (10/10/2026).
            return { success: false, error: firstFrenchError(parsed.error).message };
        }
        const data = parsed.data;

        const coherenceError = validateListingCoherence(data);
        if (coherenceError) return { success: false, error: coherenceError };

        // Lot M1 — édition d'une recherche d'achat : pas de changement de
        // nature (une recherche reste une recherche), critères remplacés.
        if (existing.type === "WANTED" || data.type === "WANTED") {
            if (existing.type !== "WANTED" || data.type !== "WANTED") {
                return { success: false, error: "Une recherche d'achat ne peut pas changer de nature." };
            }
            const { resolveWantedCriteria } = await import("@/server/market/wanted");
            const criteria = await resolveWantedCriteria(data.dofusDbItemId, data.criteria ?? []);
            if (!criteria.ok) return { success: false, error: criteria.error };
            const session = await auth();
            await db.$transaction(async (tx) => {
                await tx.marketListing.update({
                    where: { id: existing.id },
                    data: {
                        title: data.title,
                        description: sanitizeMarketText(data.description),
                        priceKamas: data.priceKamas ?? null,
                        negotiable: data.negotiable,
                        dofusDbItemId: data.dofusDbItemId ?? null,
                        itemName: data.itemName ?? null,
                        itemIconUrl: normalizeItemIconUrl(data.itemIconUrl ?? null, data.dofusDbItemId ?? null),
                        itemLevel: data.itemLevel ?? null,
                        itemTypeName: data.itemTypeName ?? null,
                        quantity: data.quantity ?? null,
                        unitLabel: data.unitLabel ?? null,
                        wantedTranscendence: data.wantedTranscendence ?? "ANY",
                        lastActivityAt: new Date(),
                    },
                });
                await tx.marketWantedCriterion.deleteMany({ where: { listingId: existing.id } });
                if (criteria.rows.length > 0) {
                    await tx.marketWantedCriterion.createMany({
                        data: criteria.rows.map((row) => ({ ...row, listingId: existing.id })),
                    });
                }
            });

            await writeMarketAuditLog({
                guildId: guildConfig.id,
                listingId: existing.id,
                actorUserId: session?.user?.id ?? null,
                action: MARKET_AUDIT_ACTIONS.LISTING_UPDATED,
                nextData: { title: data.title, type: "WANTED", priceKamas: data.priceKamas ?? null },
            });

            revalidatePath(`/dashboard/${guildId}/marche`);
            return { success: true };
        }

        const resolvedStats = await resolveServerStats(data.dofusDbItemId, data.stats);
        // S8.11 — mêmes gardes de forge qu'en création (le serveur reste seul juge).
        const forgeError = await guardForgeDeclaration(data, resolvedStats.rows);
        if (forgeError) return { success: false, error: forgeError };
        // BUG-11/T10 — même garde de famille qu'en création.
        const familyError = await guardItemFamilyPolicy(data, resolvedStats.rows.length);
        if (familyError) return { success: false, error: familyError };

        // 🧺 Lot multiple — jets **par objet** (correctif 10/10/2026) : garde famille
        // par objet + résolution serveur des jets (plages catalogue, qualité
        // recalculée), comme l'unitaire. `data.stats` reste vide pour un lot.
        const isBundleEdit = data.type === "BUNDLE";
        const { guardBundleItemStats } = await import("@/server/market/bundle");
        const { bundleComponentKey } = await import("@/lib/market/bundle");
        let bundleResolved: { rows: Omit<Prisma.MarketListingStatCreateManyInput, "listingId">[]; hash: string | null }[] = [];
        let bundleExisting: { id: string; name: string; status: string; discordChannelId: string | null; discordMessageId: string | null }[] = [];
        if (isBundleEdit || existing.type === "BUNDLE") {
            bundleExisting = await db.marketListingComponent.findMany({
                where: { listingId: existing.id },
                select: { id: true, name: true, status: true, discordChannelId: true, discordMessageId: true },
            });
        }
        if (isBundleEdit) {
            for (const item of data.items) {
                const refusal = await guardBundleItemStats(item);
                if (refusal) return { success: false, error: refusal };
            }
            bundleResolved = await Promise.all(
                data.items.map((item) =>
                    resolveServerStats(
                        item.dofusDbItemId ?? null,
                        (item.stats ?? []).map((stat) => ({
                            effectId: stat.effectId,
                            characteristic: stat.characteristic ?? null,
                            label: stat.label,
                            naturalMin: stat.naturalMin ?? null,
                            naturalMax: stat.naturalMax ?? null,
                            actualValue: stat.actualValue,
                            origin: stat.origin ?? "NATIVE",
                        }))
                    )
                )
            );
            // Refus de retirer un objet réservé/vendu (perte de réservation sinon).
            const incomingKeys = new Set(data.items.map((item) => bundleComponentKey(item.name)));
            const blocked = bundleExisting.find(
                (row) => !incomingKeys.has(bundleComponentKey(row.name)) && row.status !== "AVAILABLE"
            );
            if (blocked) {
                return {
                    success: false,
                    error: `« ${blocked.name} » est ${blocked.status === "SOLD" ? "vendu" : "réservé"} : impossible de le retirer du lot.`,
                };
            }
        } else if (existing.type === "BUNDLE") {
            // Sortie de nature BUNDLE → simple : on refuse si un objet est engagé.
            const engaged = bundleExisting.find((row) => row.status !== "AVAILABLE");
            if (engaged) {
                return {
                    success: false,
                    error: `« ${engaged.name} » est ${engaged.status === "SOLD" ? "vendu" : "réservé"} : impossible de convertir ce lot.`,
                };
            }
        }

        await db.$transaction(async (tx) => {
            await tx.marketListing.update({
                where: { id: existing.id },
                data: {
                    type: data.type,
                    title: data.title,
                    description: sanitizeMarketText(data.description),
                    forgedBy: sanitizeMarketText(data.forgedBy),
                    priceKamas: data.priceKamas ?? null,
                    negotiable: data.negotiable,
                    acceptsTrade: data.acceptsTrade,
                    dofusDbItemId: data.dofusDbItemId ?? null,
                    itemName: data.itemName ?? null,
                    itemIconUrl: normalizeItemIconUrl(data.itemIconUrl ?? null, data.dofusDbItemId ?? null),
                    itemLevel: data.itemLevel ?? null,
                    itemTypeName: data.itemTypeName ?? null,
                    quantity: data.quantity ?? null,
                    unitLabel: data.unitLabel ?? null,
                    minQuantity: data.minQuantity ?? null,
                    statsHash: resolvedStats.hash,
                    lastActivityAt: new Date(),
                    // S8.10 — forge réelle déclarée (6 colonnes nullables).
                    ...toForgeData(data),
                    ...toDracoruneData(data, resolvedStats.rows),
                },
            });

            await tx.marketListingStat.deleteMany({ where: { listingId: existing.id } });
            if (resolvedStats.rows.length > 0) {
                await tx.marketListingStat.createMany({
                    data: resolvedStats.rows.map((stat) => ({
                        ...stat,
                        listingId: existing.id,
                    })),
                });
            }

            /**
             * 🧺 Lot multiple — **l'édition conserve l'état** (correctif 10/10/2026) :
             * un objet qui existe toujours (même nom) garde son statut, ses
             * horodatages et ses traces Discord ; seuls les objets retirés
             * (toujours `AVAILABLE`, vérifié avant la transaction) sont supprimés
             * et les nouveaux sont créés. Sans cela, modifier le prix d'un objet
             * effaçait les réservations des autres et orphelinait leurs messages.
             */
            if (data.type === "BUNDLE") {
                const byKey = new Map(bundleExisting.map((row) => [bundleComponentKey(row.name), row]));
                const incomingKeys = new Set(data.items.map((item) => bundleComponentKey(item.name)));
                for (const stale of bundleExisting) {
                    if (!incomingKeys.has(bundleComponentKey(stale.name))) {
                        await tx.marketListingComponent.delete({ where: { id: stale.id } });
                    }
                }
                for (let index = 0; index < data.items.length; index++) {
                    const item = data.items[index];
                    const resolved = bundleResolved[index] ?? { rows: [], hash: null };
                    const kept = byKey.get(bundleComponentKey(item.name));
                    const rowData = {
                        position: index,
                        dofusDbItemId: item.dofusDbItemId ?? null,
                        name: item.name,
                        iconUrl: normalizeItemIconUrl(item.iconUrl ?? null, item.dofusDbItemId ?? null),
                        quantity: item.quantity,
                        unitLabel: item.unitLabel ?? null,
                        priceKamas: item.priceKamas,
                        statsHash: resolved.hash,
                        dracoruneType: item.dracoruneType && isDracoruneType(item.dracoruneType) ? item.dracoruneType : null,
                        dracoruneLabel: item.dracoruneType && isDracoruneType(item.dracoruneType)
                            ? dracoruneLabel(item.dracoruneType)
                            : null,
                        dracoruneFrom: null,
                        dracoruneTo: item.dracoruneTo ?? null,
                    };
                    if (kept) {
                        await tx.marketListingComponent.update({ where: { id: kept.id }, data: rowData });
                        await tx.marketListingComponentStat.deleteMany({ where: { componentId: kept.id } });
                        if (resolved.rows.length > 0) {
                            await tx.marketListingComponentStat.createMany({
                                data: resolved.rows.map((stat) => ({ ...stat, componentId: kept.id })),
                            });
                        }
                    } else {
                        const created = await tx.marketListingComponent.create({
                            data: { ...rowData, listingId: existing.id, status: "AVAILABLE" },
                            select: { id: true },
                        });
                        if (resolved.rows.length > 0) {
                            await tx.marketListingComponentStat.createMany({
                                data: resolved.rows.map((stat) => ({ ...stat, componentId: created.id })),
                            });
                        }
                    }
                }
            } else {
                await tx.marketListingComponent.deleteMany({ where: { listingId: existing.id } });
                /**
                 * Lots de ressources classiques — les objets viennent de `components[]`.
                 */
                const componentRows = data.components.map((component, index) => ({
                    position: index,
                    dofusDbItemId: component.dofusDbItemId ?? null,
                    name: component.name,
                    iconUrl: normalizeItemIconUrl(component.iconUrl ?? null, component.dofusDbItemId ?? null),
                    quantity: component.quantity,
                    unitLabel: component.unitLabel ?? null,
                    priceKamas: null,
                }));
                if (componentRows.length > 0) {
                    await tx.marketListingComponent.createMany({
                        data: componentRows.map((row) => ({ ...row, listingId: existing.id })),
                    });
                }
            }
        });

        const session = await auth();
        await writeMarketAuditLog({
            guildId: guildConfig.id,
            listingId: existing.id,
            actorUserId: session?.user?.id ?? null,
            action: MARKET_AUDIT_ACTIONS.LISTING_UPDATED,
            previousData: { title: existing.title, priceKamas: existing.priceKamas },
            nextData: { title: data.title, priceKamas: data.priceKamas ?? null },
        });

        // S7.12 — l'annonce peut **déjà être publiée** : l'embed Discord doit
        // refléter le nouveau titre / prix / jet / **objet**. Même invariant qu'en
        // S3 : la resynchronisation n'est **jamais bloquante**.
        //
        // Retour user du 15/09/2026 — on passe par `regenerateMarketImage` (et non
        // `syncListingMessage` seul) : c'est ce qui **invalide la carte** (clé
        // objet + jet + horodatage). Sans cela, changer l'objet laissait
        // l'ancienne image PNG dans l'embed (cache par URL côté Discord).
        if (existing.status === "ACTIVE" || existing.status === "RESERVED") {
            /**
             * 1) **Invalider la carte** : la clé porte l'objet, le jet et
             *    l'horodatage — sans quoi Discord (cache par URL) réafficherait
             *    l'ancienne image après un changement d'équipement (retour user).
             * 2) **Resynchroniser l'embed** par le **même** point d'entrée que le
             *    reste du module (`syncListingMessage`) : aucune duplication, et
             *    le service reste celui observé par les tests et les crons.
             */
            try {
                await db.marketDiscordMessage.updateMany({
                    where: { listingId: existing.id },
                    data: {
                        generatedImageStorageKey: `og:${data.dofusDbItemId ?? 0}:${resolvedStats.hash ?? "0"}:${Date.now()}`,
                    },
                });
            } catch (err) {
                // Jamais bloquant : la traçabilité Discord ne fait pas échouer
                // l'édition (l'annonce est déjà écrite, l'embed sera resynchronisé).
                logger.warn("[market] invalidation de la carte impossible après édition", {
                    listingId: existing.id,
                    err: String(err),
                });
            }
            void syncListingMessage(existing.id).catch((err) => {
                logger.warn("[market] resynchro Discord différée après édition", {
                    listingId: existing.id,
                    err: String(err),
                });
            });
        }

        revalidatePath(`/dashboard/${guildId}/marche`);
        revalidatePath(`/dashboard/${guildId}/marche/${existing.id}`);
        return { success: true };
    } catch (error) {
        logger.error("[updateMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}


// ---------------------------------------------------------------------------
// CYCLE DE VIE (S1.15, S1.16, S1.30, S1.31)
// ---------------------------------------------------------------------------

/**
 * Publie une annonce `DRAFT` → `ACTIVE`.
 * `expiresAt = publishedAt + marketMaxLifetimeDays` (D18, S1.30).
 */
export async function publishMarketListing(
    guildId: string,
    listingId: string,
    pingRoleIds?: string[]
): Promise<ActionResponse> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;

        const existing = await db.marketListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id, deletedAt: null },
            select: { id: true, profileId: true, status: true, type: true },
        });
        if (!existing) return { success: false, error: "Annonce introuvable" };
        if (existing.profileId !== user.profileId) {
            return { success: false, error: "Tu n'es pas le vendeur de cette annonce." };
        }
        if (existing.status !== "DRAFT") {
            return { success: false, error: "Seul un brouillon peut être publié." };
        }

        // Lot M1 — quota WANTED séparé (même règle qu'à la création).
        const isWantedPublish = existing.type === "WANTED";
        const activeCount = await db.marketListing.count({
            where: {
                guildId: guildConfig.id,
                profileId: user.profileId,
                deletedAt: null,
                ...(isWantedPublish ? { type: "WANTED" } : {}),
                status: { in: ["ACTIVE", "RESERVED"] },
            },
        });
        const wantedPublishQuota = (guildConfig as { marketMaxWantedPerMember?: number | null }).marketMaxWantedPerMember ?? 5;
        const publishQuota = isWantedPublish ? wantedPublishQuota : guildConfig.marketMaxActivePerMember;
        if (activeCount >= publishQuota) {
            return {
                success: false,
                error: isWantedPublish
                    ? `Tu as atteint ton plafond de ${publishQuota} recherches actives.`
                    : `Tu as atteint ton plafond de ${publishQuota} annonces actives.`,
            };
        }

        const now = new Date();
        const expiresAt = new Date(now.getTime() + guildConfig.marketMaxLifetimeDays * 24 * 60 * 60 * 1000);

        await db.marketListing.update({
            where: { id: existing.id },
            data: {
                status: "ACTIVE",
                publishedAt: now,
                expiresAt,
                reminderStage: 0,
                lastReminderAt: null,
                lastActivityAt: now,
                withdrawnAt: null,
            },
        });

        const session = await auth();
        await writeMarketAuditLog({
            guildId: guildConfig.id,
            listingId: existing.id,
            actorUserId: session?.user?.id ?? null,
            action: MARKET_AUDIT_ACTIONS.LISTING_PUBLISHED,
            previousData: { status: "DRAFT" },
            nextData: { status: "ACTIVE", expiresAt },
        });

        revalidatePath(`/dashboard/${guildId}/marche`);
        // S3.5 — publication Discord asynchrone : la réponse n'attend jamais Discord.
        void publishListingToDiscord(existing.id, pingRoleIds).catch((err) =>
            logger.warn("[market] publication Discord différée", { listingId: existing.id, err: String(err) })
        );
        return { success: true };
    } catch (error) {
        logger.error("[publishMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/** Retrait par le vendeur (statut `WITHDRAWN`, motif facultatif). */
export async function withdrawMarketListing(
    guildId: string,
    listingId: string,
    reason?: string | null
): Promise<ActionResponse> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;

        const existing = await db.marketListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id, deletedAt: null },
            select: { id: true, profileId: true, status: true },
        });
        if (!existing) return { success: false, error: "Annonce introuvable" };
        if (existing.profileId !== user.profileId) {
            return { success: false, error: "Tu n'es pas le vendeur de cette annonce." };
        }
        if (!isMarketTransitionAllowed(existing.status, "WITHDRAWN")) {
            return { success: false, error: "Transition refusée depuis l'état actuel." };
        }

        const now = new Date();
        await db.marketListing.update({
            where: { id: existing.id },
            data: {
                status: "WITHDRAWN",
                withdrawnAt: now,
                moderationNote: sanitizeMarketText(reason),
                lastActivityAt: now,
            },
        });

        const session = await auth();
        await writeMarketAuditLog({
            guildId: guildConfig.id,
            listingId: existing.id,
            actorUserId: session?.user?.id ?? null,
            action: MARKET_AUDIT_ACTIONS.LISTING_WITHDRAWN,
            previousData: { status: existing.status },
            nextData: { status: "WITHDRAWN" },
            reason: reason ?? null,
        });

        revalidatePath(`/dashboard/${guildId}/marche`);
        // S3.9 — réécriture de l'embed (état WITHDRAWN) : jamais bloquante.
        void syncListingMessage(existing.id).catch((err) =>
            logger.warn("[market] synchronisation Discord différée", { listingId: existing.id, err: String(err) })
        );
        return { success: true };
    } catch (error) {
        logger.error("[withdrawMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}


// ---------------------------------------------------------------------------
// CLÔTURE DE VENTE (S4.9 — §11.5)
// ---------------------------------------------------------------------------

/**
 * Confirme la vente d'une annonce `RESERVED` (§11.5) : **le vendeur seul**,
 * après confirmation explicite que l'échange a eu lieu en jeu.
 *
 * Effets (une transaction, gardes de statut dans le `WHERE` §11.3) : annonce
 * `SOLD`, réservation `COMPLETED`, offres restantes `EXPIRED`, journal
 * `LISTING_SOLD`, embed réécrit, acheteur notifié `MARKET_SOLD` (§11.9). Toute
 * la règle vit dans `completeMarketSaleCore()` (§13.4).
 */
export async function markMarketListingSold(
    guildId: string,
    listingId: string,
    confirmed: boolean
): Promise<ActionResponse<{ expiredOffers: number }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;

        const parsed = z.string().min(1).max(64).safeParse(listingId);
        if (!parsed.success) return { success: false, error: "Annonce introuvable" };

        const session = await auth();
        const outcome = await completeMarketSaleCore({
            guildConfigId: guildConfig.id,
            listingId: parsed.data,
            sellerUserId: session?.user?.id ?? user.id ?? "",
            confirmed,
        });
        if (!outcome.ok) return { success: false, error: outcome.error };

        revalidatePath(`/dashboard/${guildId}/marche`);
        return { success: true, data: { expiredOffers: outcome.expiredOffers } };
    } catch (error) {
        logger.error("[markMarketListingSold] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}


/**
 * Renouvelle une annonce `EXPIRED` → `ACTIVE` (remise à J+0).
 * Q10=C : **une seule** prolongation autorisée (plafond absolu 40 j).
 */
export async function renewMarketListing(
    guildId: string,
    listingId: string
): Promise<ActionResponse> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;

        const existing = await db.marketListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id, deletedAt: null },
            select: { id: true, profileId: true, status: true, renewCount: true },
        });
        if (!existing) return { success: false, error: "Annonce introuvable" };
        if (existing.profileId !== user.profileId) {
            return { success: false, error: "Tu n'es pas le vendeur de cette annonce." };
        }
        if (existing.status !== "EXPIRED") {
            return { success: false, error: "Seule une annonce expirée peut être renouvelée." };
        }
        if (existing.renewCount >= 1) {
            return { success: false, error: "Cette annonce a déjà été renouvelée une fois (maximum atteint)." };
        }

        const now = new Date();
        const expiresAt = new Date(now.getTime() + guildConfig.marketMaxLifetimeDays * 24 * 60 * 60 * 1000);

        await db.marketListing.update({
            where: { id: existing.id },
            data: {
                status: "ACTIVE",
                publishedAt: now,
                expiresAt,
                renewCount: existing.renewCount + 1,
                reminderStage: 0,
                lastReminderAt: null,
                lastActivityAt: now,
            },
        });

        const session = await auth();
        await writeMarketAuditLog({
            guildId: guildConfig.id,
            listingId: existing.id,
            actorUserId: session?.user?.id ?? null,
            action: MARKET_AUDIT_ACTIONS.LISTING_RENEWED,
            previousData: { status: "EXPIRED" },
            nextData: { status: "ACTIVE", expiresAt },
        });

        revalidatePath(`/dashboard/${guildId}/marche`);
        void syncListingMessage(existing.id).catch((err) =>
            logger.warn("[market] synchronisation Discord différée", { listingId: existing.id, err: String(err) })
        );
        return { success: true };
    } catch (error) {
        logger.error("[renewMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/** Soft-delete par le vendeur (traçabilité conservée, S1.31). */
export async function deleteMarketListing(
    guildId: string,
    listingId: string
): Promise<ActionResponse> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;

        const existing = await db.marketListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id, deletedAt: null },
            select: { id: true, profileId: true, status: true },
        });
        if (!existing) return { success: false, error: "Annonce introuvable" };
        if (existing.profileId !== user.profileId) {
            return { success: false, error: "Tu n'es pas le vendeur de cette annonce." };
        }

        const now = new Date();
        await db.marketListing.update({
            where: { id: existing.id },
            data: {
                status: "WITHDRAWN",
                deletedAt: now,
                deletedReason: MARKET_DELETE_REASONS.SELLER,
                withdrawnAt: now,
                lastActivityAt: now,
            },
        });

        // Annuler immédiatement toute réservation active ou offre en attente pour éviter les notifications fantômes
        await db.marketReservation.updateMany({
            where: { listingId: existing.id, status: "ACTIVE" },
            data: { status: "CANCELLED_BY_SELLER" },
        });
        await db.marketOffer.updateMany({
            where: { listingId: existing.id, status: "PENDING" },
            data: { status: "CANCELLED", respondedAt: now },
        });

        const session = await auth();
        await writeMarketAuditLog({
            guildId: guildConfig.id,
            listingId: existing.id,
            actorUserId: session?.user?.id ?? null,
            action: MARKET_AUDIT_ACTIONS.LISTING_DELETED,
            previousData: { status: existing.status },
            nextData: { deletedAt: now, deletedReason: MARKET_DELETE_REASONS.SELLER },
        });

        revalidatePath(`/dashboard/${guildId}/marche`);
        /**
         * S5.1 — une annonce **supprimée** quitte le salon : on appelle le
         * nettoyage Discord (`deleteListingDiscordMessage`) et non une simple
         * resynchronisation.
         *
         * Constat beta (18/09/2026) : « la suppression d'une vente ne supprime
         * pas le post du forum » — cette action passait par `syncListingMessage`
         * qui, l'annonce portant `deletedAt`, court-circuite en `skipped` : le
         * message (ou le fil de forum) restait en place **définitivement** (le
         * cron J+20 ne scanne que les annonces ACTIVE/RESERVED expirées).
         */
        void deleteListingDiscordMessage(existing.id).catch((err) =>
            logger.warn("[market] nettoyage Discord différé", { listingId: existing.id, err: String(err) })
        );
        return { success: true };
    } catch (error) {
        logger.error("[deleteMarketListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/** Journal d'audit d'une annonce (modération / transparence). */
export async function getMarketAuditTrail(
    guildId: string,
    listingId: string
): Promise<ActionResponse<Prisma.MarketAuditLogGetPayload<object>[]>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;
        if (!user.canManageMarket) return { success: false, error: "Accès refusé" };

        const logs = await db.marketAuditLog.findMany({
            where: { guildId: guildConfig.id, listingId },
            orderBy: { createdAt: "desc" },
            take: 100,
        });
        return { success: true, data: logs };
    } catch (error) {
        logger.error("[getMarketAuditTrail] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}


// ---------------------------------------------------------------------------
// S2.18 / S3.14 — Aide à l'UI (prix moyen guilde, contexte de publication)
// ---------------------------------------------------------------------------

export type MarketPriceStats = {
    average: number | null;
    min: number | null;
    max: number | null;
    count: number;
};

/**
 * S2.18 — « Prix moyen guilde » d'un objet : moyenne des prix des annonces de
 * **la guilde du contexte** pour le même `dofusDbItemId`. Aucun appel externe.
 */
export async function getMarketPriceStats(
    guildId: string,
    dofusDbItemId: number
): Promise<ActionResponse<MarketPriceStats>> {
    const empty: MarketPriceStats = { average: null, min: null, max: null, count: 0 };
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        if (!Number.isInteger(dofusDbItemId) || dofusDbItemId <= 0) {
            return { success: true, data: empty };
        }

        const rows = await db.marketListing.findMany({
            where: {
                guildId: ctx.guildConfig.id,
                dofusDbItemId,
                deletedAt: null,
                status: { in: ["ACTIVE", "RESERVED", "SOLD"] },
                priceKamas: { not: null },
            },
            select: { priceKamas: true },
        });
        const prices = rows
            .map((row) => row.priceKamas)
            .filter((value): value is number => typeof value === "number" && value > 0);
        if (prices.length === 0) return { success: true, data: empty };

        const total = prices.reduce((sum, value) => sum + value, 0);
        return {
            success: true,
            data: {
                average: Math.round(total / prices.length),
                min: Math.min(...prices),
                max: Math.max(...prices),
                count: prices.length,
            },
        };
    } catch (error) {
        logger.error("[getMarketPriceStats] failed", { err: error });
        return { success: false, error: "Erreur interne", data: empty };
    }
}

export type MarketPublishContext = {
    channelConfigured: boolean;
    channelKind: string | null;
    allowedPingRoleIds: string[];
    notifyRoleId: string | null;
};

/**
 * S3.14 — Contexte de publication Discord pour l'assistant de création
 * (salon configuré OU non, mode texte/forum, rôles « pinguables » autorisés).
 * Lecture seule, aucune donnée sensible.
 */
export async function getMarketPublishContext(
    guildId: string
): Promise<ActionResponse<MarketPublishContext>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { guildConfig } = ctx;

        const allowedPingRoleIds = Array.isArray(guildConfig.marketAllowedPingRoleIds)
            ? (guildConfig.marketAllowedPingRoleIds as string[]).filter(
                  // T6 / D-E — id `@everyone` (= id de guilde) ignoré au ping,
                  // même s'il a été enregistré avant le correctif (fail-closed).
                  (roleId) => roleId !== guildId
              )
            : [];

        return {
            success: true,
            data: {
                channelConfigured: !!guildConfig.marketNotifyChannelId,
                channelKind: guildConfig.marketChannelKind,
                allowedPingRoleIds,
                notifyRoleId: guildConfig.marketNotifyRoleId,
            },
        };
    } catch (error) {
        logger.error("[getMarketPublishContext] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/**
 * 🧺 **§A2 — estimation de l'audience notifiée** (« 👥 X membres seront
 * notifiés ») : compteur **dédupliqué** (union des rôles cochés), **jamais** une
 * liste de membres (§13.7 — le créateur n'a pas à voir qui sera ping).
 *
 * Garde-fous :
 *   · lecture seule, même gating que le reste du module (`resolveMarketContext`) ;
 *   · les rôles transmis sont **intersectés** avec `marketAllowedPingRoleIds` :
 *     un rôle non autorisé ne peut pas servir à compter (fail-closed) ;
 *   · comptage borné à **une page Discord** (1000 membres) et annoncé
 *     `approximate: true` quand la page est pleine — jamais de boucle non bornée ;
 *   · Discord injoignable ⇒ `available: false` + compteur 0 : l'UI masque
 *     simplement la ligne d'estimation, la publication reste possible.
 */
export async function estimateMarketPingAudience(
    guildId: string,
    roleIds: string[]
): Promise<
    ActionResponse<{
        count: number;
        approximate: boolean;
        available: boolean;
        roleCount: number;
        /** Détail par rôle coché (compteur **par rôle**, non dédupliqué). */
        perRole: Record<string, number>;
    }>
> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { guildConfig } = ctx;

        const parsed = z.array(z.string().min(1).max(32)).max(25).safeParse(roleIds);
        if (!parsed.success) return { success: false, error: "Rôles invalides" };

        const allowed = Array.isArray(guildConfig.marketAllowedPingRoleIds)
            ? (guildConfig.marketAllowedPingRoleIds as string[]).filter((roleId) => roleId !== guildId)
            : [];
        const selected = parsed.data.filter((roleId) => allowed.includes(roleId));

        if (selected.length === 0) {
            return {
                success: true,
                data: { count: 0, approximate: false, available: true, roleCount: 0, perRole: {} },
            };
        }

        try {
            /**
             * ⚠️ Compteur d'**humains** : un bot qui porte le rôle ne doit pas
             * gonfler l'estimation (il ne « reçoit » pas la notification).
             * Le cast est nécessaire : `user.bot` existe côté API Discord mais
             * n'est pas modélisé dans le type de `listGuildMembers`.
             */
            const members = (await listGuildMembers(guildId, 1000)).filter(
                (member) => !(member.user as { bot?: boolean } | undefined)?.bot
            );
            const wanted = new Set(selected);
            // Déduplication par **membre** : un membre portant deux rôles cochés
            // ne compte qu'une fois (le ping le mentionnerait une seule fois).
            const matched = members.filter((member) => (member.roles ?? []).some((roleId) => wanted.has(roleId)));

            const perRole: Record<string, number> = {};
            for (const roleId of selected) {
                perRole[roleId] = members.filter((member) => (member.roles ?? []).includes(roleId)).length;
            }

            return {
                success: true,
                data: {
                    count: matched.length,
                    approximate: members.length >= 1000,
                    available: true,
                    roleCount: selected.length,
                    perRole,
                },
            };
        } catch (error) {
            logger.warn("[estimateMarketPingAudience] Discord injoignable", { guildId, err: String(error) });
            return {
                success: true,
                data: { count: 0, approximate: false, available: false, roleCount: selected.length, perRole: {} },
            };
        }
    } catch (error) {
        logger.error("[estimateMarketPingAudience] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// S8.3 — Référentiel de FORGE RÉELLE (D40/D41) : lecture data-driven
// ---------------------------------------------------------------------------

/** Réponse de `getSmithmagicReferential()` — sérialisable vers le client. */
export type SmithmagicReferential = {
    /** Runes de Transcendance résolues (`typeId 211`), triées palier puis libellé. */
    runes: TranscendenceRune[];
    /** Les **12** potions de forgemagie (`typeId 26`), siphonnées ou non. */
    potions: ElementPotion[];
    /** Compteur de runes par palier (bandeau de l'éditeur de jet). */
    runeCounts: Record<SmithmagicPalier, number>;
    /** `true` si la base n'a pas répondu : la forge est simplement masquée. */
    degraded: boolean;
};

/**
 * Correction 13/09 — **référentiel d'effets** exposé à l'écran de déclaration.
 *
 * Pourquoi une action dédiée : la carte et l'éditeur doivent afficher les
 * lignes d'un objet **fidèlement** (libellé exact de l'`effectId`, et **signe**
 * des malus). Les tables codées en dur (`CHAR_NAMES`) se sont révélées fausses
 * sur 35 entrées (mesuré : `162` = « Esquive PA » et non « Dommages Critiques »,
 * `210`↔`213`, `422`↔`430`) ⇒ la **source de vérité** est la table siphonnée
 * `GameEffect`, servie par ce référentiel compact.
 *
 * 🔐 Gating identique au reste du module (`resolveMarketContext` : session +
 * membre + `canViewMarket`) · 🪶 **fail-soft** : référentiel vide (`loaded:
 * false`) ⇒ le client retombe sur la table codée, sans jamais casser l'écran.
 */
export type MarketStatReferential = {
    /** `effectId` ou `characteristicId` → libellé FR officiel (siphonné). */
    labels: Record<number, string>;
    /** `effectId` → libellé FR (table `GameEffect`, gabarits exclus). */
    effectLabels: Record<number, string>;
    /** `effectId` dont la ligne s'AFFICHE négative (malus : Esquive PA, Fuite…). */
    negativeEffectIds: number[];
    /** `effectId` exprimé en pourcentage (résistances…). */
    percentEffectIds: number[];
    /** `true` si la base a répondu (sinon repli codé en dur). */
    loaded: boolean;
};

export async function getMarketStatReferential(
    guildId: string
): Promise<ActionResponse<MarketStatReferential>> {
    const empty: MarketStatReferential = {
        labels: {},
        effectLabels: {},
        negativeEffectIds: [],
        percentEffectIds: [],
        loaded: false,
    };
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };

        const referential = await loadMarketReferential();
        return {
            success: true,
            data: {
                labels: referential.labels,
                effectLabels: referential.effectLabels,
                negativeEffectIds: referential.negativeEffectIds,
                percentEffectIds: referential.percentEffectIds,
                loaded: referential.loaded,
            },
        };
    } catch (error) {
        logger.warn("[getMarketStatReferential] référentiel indisponible (fail-soft)", {
            err: error,
        });
        return { success: true, data: empty };
    }
}

/** Durée du cache mémoire court du référentiel (donnée de jeu quasi figée). */
const SMITHMAGIC_REFERENTIAL_TTL_MS = 5 * 60 * 1000;

/** Cache mémoire — **non** par guilde : le référentiel de jeu est global. */
let smithmagicReferentialCache: { at: number; data: SmithmagicReferential } | null = null;

/**
 * S8.3 (D41) — **référentiel de forge réelle** : runes de Transcendance
 * (`typeId 211`) + potions de forgemagie (`typeId 26`) lus dans `GameItem`,
 * donc `GameItem` issu du siphon DofusDB déjà en place (**aucun nouvel appel
 * réseau**, D41).
 *
 * 🔐 Gating **fail-closed** : `resolveMarketContext()` exige session + membre +
 * `canViewMarket` (et l'appartenance à la guilde) ; sans ça → `success: false`.
 * 🗃️ Cache mémoire **court** (5 min), volontairement **global** (le référentiel
 * ne dépend pas de la guilde) : le **contrôle d'accès est refait à chaque appel**,
 * seul le résultat de la requête est mutualisé.
 * 🪶 **Fail-soft** : une erreur de lecture journalise un `warn` et renvoie un
 * référentiel **vide** (`degraded: true`) au lieu de casser la page Marché.
 */
export async function getSmithmagicReferential(
    guildId: string
): Promise<ActionResponse<SmithmagicReferential>> {
    const empty: SmithmagicReferential = {
        runes: [],
        potions: [],
        runeCounts: { Ta: 0, PaTa: 0, RaTa: 0 },
        degraded: true,
    };
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };

        const cached = smithmagicReferentialCache;
        if (cached && Date.now() - cached.at < SMITHMAGIC_REFERENTIAL_TTL_MS) {
            return { success: true, data: cached.data };
        }

        const rows = await db.gameItem.findMany({
            where: {
                typeId: {
                    in: [SMITHMAGIC_TRANSCENDENCE_TYPE_ID, SMITHMAGIC_ELEMENT_POTION_TYPE_ID],
                },
            },
            select: {
                ankamaId: true,
                name: true,
                level: true,
                typeId: true,
                nativeEffects: true,
                effects: true,
            },
        });

        const runeRows = rows.filter((row) => row.typeId === SMITHMAGIC_TRANSCENDENCE_TYPE_ID);
        const potionRows = rows.filter((row) => row.typeId === SMITHMAGIC_ELEMENT_POTION_TYPE_ID);

        const runes = parseTranscendenceRunes(runeRows);
        const runeCounts: Record<SmithmagicPalier, number> = { Ta: 0, PaTa: 0, RaTa: 0 };
        for (const rune of runes) runeCounts[rune.palier] += 1;

        const data: SmithmagicReferential = {
            runes,
            potions: resolveElementPotions(potionRows),
            runeCounts,
            degraded: false,
        };
        smithmagicReferentialCache = { at: Date.now(), data };
        return { success: true, data };
    } catch (error) {
        // Fail-soft : la forge est un bonus d'affichage, jamais un point de rupture.
        logger.warn("[getSmithmagicReferential] référentiel indisponible (fail-soft)", {
            err: error,
        });
        smithmagicReferentialCache = null;
        return { success: true, data: empty };
    }
}

/**
 * S3.8 — État de synchronisation Discord d'une annonce (bandeau « à
 * resynchroniser »). Accessible au **vendeur** et aux **modérateurs**.
 */
export async function getMarketListingDiscordState(
    guildId: string,
    listingId: string
): Promise<ActionResponse<{ syncStatus: string | null; lastError: string | null; published: boolean }>> {
    try {
        const ctx = await resolveMarketContext(guildId);
        if ("error" in ctx) return { success: false, error: ctx.error };
        const { user, guildConfig } = ctx;

        const listing = await db.marketListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id },
            select: {
                profileId: true,
                discordMessage: { select: { syncStatus: true, lastError: true, discordMessageId: true } },
            },
        });
        if (!listing) return { success: false, error: "Annonce introuvable" };
        const isOwner = listing.profileId === user.profileId;
        if (!isOwner && !user.canManageMarket) return { success: false, error: "Accès refusé" };

        return {
            success: true,
            data: {
                syncStatus: listing.discordMessage?.syncStatus ?? null,
                lastError: listing.discordMessage?.lastError ?? null,
                published: !!listing.discordMessage?.discordMessageId,
            },
        };
    } catch (error) {
        logger.error("[getMarketListingDiscordState] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

