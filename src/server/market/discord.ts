/**
 * Module « Marché » — service de publication Discord (S3.2 → S3.9).
 *
 * ⚠️ Fichier **serveur uniquement** (Prisma + Discord). Il est appelé par les
 * server actions de cycle de vie de l'annonce, **toujours de façon non
 * bloquante** (S3.5) : la création/la transition d'annonce répond immédiatement,
 * la publication se fait en arrière-plan, et un échec Discord **ne perd jamais
 * l'annonce** (S3.6 : `syncStatus = FAILED` + `lastError`, rejouable en God S3.8).
 *
 * Une seule annonce = **un seul** message (jamais de repost, §13.7) : chaque
 * transition réécrit l'embed existant (`updateChannelMessage`).
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getAppBaseUrl } from "@/lib/utils";
import { redis } from "@/lib/redis";
import { isDiscordMessageGoneError } from "@/lib/discord-api-errors";
import {
    createForumPost,
    deleteChannel,
    deleteChannelMessage,
    fetchChannel,
    postChannelMessage,
    sendChannelMessage,
    updateChannelMessage,
    updateForumThreadTags,
} from "@/server/discord";
import {
    absoluteDiscordAssetUrl,
    buildForumPostName,
    buildMarketDiscordPayload,
    pickMarketEmbedImage,
    type MarketDiscordPayload,
    type MarketDiscordPayloadInput,
    type MarketDiscordStatus,
} from "@/lib/market/discord-payload";
import { iconVersionOf, normalizeItemIconUrl, withItemImageVersion } from "@/lib/market/item-image";
import { describeWantedCriterion, describeWantedTranscendence } from "@/server/market/wanted";
// Constat beta — une ligne de jet `0 → 0` (« Échangeable : ») n'est pas un jet :
// elle ne fait pas basculer l'embed en « carte ». Même règle que le serveur.
import { isStatBearingStatRow } from "@/lib/market/effects";
import { buildMarketDashboardUrl } from "@/lib/market/discord-interactions";
import { isDiscordSnowflake, isOutboxMessageId } from "@/lib/discord-ids";
import { getDofusServerImage } from "@/lib/dofus-assets";
import { resolveMarketForumTags } from "@/lib/market/forum-tags";
import { countPendingMarketOffers } from "@/server/market/counters";

export type MarketDiscordResult = {
    ok: boolean;
    /** `true` = aucun salon configuré : annonce publiée sans Discord (S3.7). */
    skipped?: boolean;
    messageId?: string | null;
    error?: string;
};

const MARKET_CHANNEL_KIND_FORUM = "FORUM";

/**
 * Clés Redis où **le worker d'outbox ré-ancre le VRAI ID** de message posté,
 * quand `DISCORD_OUTBOX_ENABLED=true` : `sendChannelMessage` retourne alors
 * `outbox:<jobId>` (une écriture **en file**, pas encore un ID Discord).
 * Voir `storeMessageIdKey` dans `src/server/discord.ts` et
 * `executeDiscordWrite` (`src/server/outbox`).
 */
function listingMessageKey(listingId: string): string {
    return `market:msg:${listingId}`;
}
function componentMessageKey(componentId: string): string {
    return `market:cmsg:${componentId}`;
}

/**
 * Résout l'ID **réel** d'un message stocké en base.
 *
 * Constat beta (18/09/2026) — avec l'outbox active, `sendChannelMessage` renvoie
 * `outbox:<jobId>` ; le module le stockait tel quel dans
 * `MarketDiscordMessage.discordMessageId` / `MarketListingComponent.discordMessageId`.
 * Conséquences : les éditions (`PATCH /channels/{salon}/messages/outbox:…`)
 * échouaient indéfiniment et surtout **la suppression ne supprimait rien**
 * (« Suppression Discord refusée ») ⇒ un post de forum restait orphelin à vie.
 *
 * Ici : un ID `outbox:` est résolu depuis Redis (ré-ancre du worker, clé
 * `storeMessageIdKey` passée à l'enqueue : `market:msg:<listingId>` ou
 * `market:cmsg:<componentId>`) ; tant que l'écriture n'est pas passée, on
 * renvoie `null` (l'appelant republie ou nettoie la trace au lieu d'écrire dans
 * le vide).
 */
async function resolveMarketMessageId(
    stored: string | null | undefined,
    storeKey: string
): Promise<string | null> {
    if (!stored) return null;
    if (isDiscordSnowflake(stored)) return stored;
    if (!isOutboxMessageId(stored)) return null;
    const resolved = await redis.get(storeKey).catch(() => null);
    return isDiscordSnowflake(resolved) ? resolved : null;
}

/**
 * Supprime un message du Marché — et, en salon **forum**, le fil associé.
 * Le message d'ouverture d'un post forum n'emporte pas toujours le fil avec lui
 * (et un fil vide reste visible dans le forum) : on ferme donc explicitement le
 * fil (best-effort : `404` = déjà parti, jamais une erreur bloquante).
 */
async function deleteMarketMessage(
    channelId: string,
    messageId: string,
    forumMode: boolean
): Promise<boolean> {
    const deleted = await deleteChannelMessage(channelId, messageId);
    if (forumMode && channelId !== messageId) {
        await deleteChannel(channelId).catch(() => false);
    }
    return deleted;
}

/**
 * Détecte (et mémorise) le type de salon (`TEXT` / `FORUM`) si inconnu.
 * Best-effort : une fois détecté, on ne rappelle plus Discord (§9.3).
 */
async function ensureChannelKind(
    guildConfigId: string,
    channelId: string | null,
    current: string | null
): Promise<string | null> {
    if (current || !channelId) return current;
    try {
        const channel = await fetchChannel(channelId);
        if (!channel) return null;
        const kind = channel.type === 15 ? MARKET_CHANNEL_KIND_FORUM : "TEXT";
        await db.guildConfig.update({ where: { id: guildConfigId }, data: { marketChannelKind: kind } });
        return kind;
    } catch {
        return null;
    }
}

/** Charge tout ce qu'il faut pour construire le payload (isolation par listing). */
async function loadListingForDiscord(listingId: string) {
    const listing = await db.marketListing.findUnique({
        where: { id: listingId },
        include: {
            guild: {
                select: {
                    id: true,
                    discordGuildId: true,
                    name: true,
                    dofusServerName: true,
                    marketNotifyChannelId: true,
                    marketNotifyRoleId: true,
                    marketChannelKind: true,
                    marketAllowedPingRoleIds: true,
                    // D20 / S3.13 — mapping type|statut → id de tag de forum.
                    marketForumTags: true,
                },
            },
            profile: {
                select: { pseudoDofus: true, user: { select: { name: true } } },
            },
            stats: true,
            components: { orderBy: { position: "asc" } },
            // Lot M1 — critères d'une recherche d'achat (rendu embed).
            wantedCriteria: { orderBy: { minValue: "desc" } },
            discordMessage: true,
        },
    });
    if (!listing) return null;

    // Détection paresseuse du type de salon (texte vs forum) pour le rendu.
    listing.guild.marketChannelKind = await ensureChannelKind(
        listing.guild.id,
        listing.guild.marketNotifyChannelId,
        listing.guild.marketChannelKind
    );

    // S4.7 — le compteur public vient d'**une seule** source (§13.7) : jamais un
    // montant ni un pseudo, et jamais d'échec bloquant.
    const offersCount = await countPendingMarketOffers(listingId);

    // **D49** (14/09/2026, décision user) — la ligne « Réservé par … » de l'embed.
    // Lue **uniquement** sur une annonce `RESERVED` : les autres états ne paient
    // donc **aucune** requête supplémentaire (même exigence que la fiche, S7.8).
    const reservationBuyer =
        listing.status === "RESERVED"
            ? await loadReservationBuyerForDiscord(listing.id, listing.guild.id)
            : null;

    return { listing, offersCount, reservationBuyer };
}

/**
 * **D49** (14/09/2026, décision user) — **qui a réservé, et jusqu'à quand**.
 *
 * L'acte de réservation est **public** (il bloque l'annonce pour tous les
 * membres) : l'embed nomme donc le réservataire, exactement comme le bandeau de
 * la fiche (`buildReservationView`, S7.8). Deux gardes :
 *  - le profil est relu **dans la guilde de l'annonce** (`guildId` interne) ⇒ un
 *    profil d'une autre guilde ne peut pas fuiter (§16.2) ;
 *  - repli **neutre** « Un membre de la guilde » si le profil a disparu (BUG-6 :
 *    profil absent ≠ donnée fausse), et **jamais** d'id Discord, **jamais** de
 *    mention. Les montants d'offres, eux, restent strictement privés.
 */
async function loadReservationBuyerForDiscord(
    listingId: string,
    guildConfigId: string
): Promise<{ label: string; expiresAt: Date } | null> {
    try {
        const reservation = await db.marketReservation.findFirst({
            where: { listingId, status: "ACTIVE" },
            orderBy: { createdAt: "desc" },
            select: { buyerProfileId: true, expiresAt: true },
        });
        if (!reservation) return null;

        const buyer = await db.userProfile.findFirst({
            where: { id: reservation.buyerProfileId, guildId: guildConfigId },
            select: { pseudoDofus: true, user: { select: { name: true } } },
        });

        return {
            label: buyer?.pseudoDofus || buyer?.user?.name || "Un membre de la guilde",
            expiresAt: reservation.expiresAt,
        };
    } catch (error) {
        // Best-effort : le **nom du réservataire** est une information
        // d'affichage. Un échec de cette lecture ne doit **jamais** empêcher la
        // publication/l'actualisation de l'embed (S3.6 : un incident Discord ne
        // perd jamais l'annonce) ⇒ repli `null` = aucune ligne « Réservé par … ».
        logger.warn("[market] réservataire illisible pour l'embed", { listingId, err: error });
        return null;
    }
}

/**
 * Correction 13/09 — **URL absolue obligatoire** pour Discord.
 *
 * Constat user : la publication en salon **forum** échouait avec
 * `400 Invalid Form Body / thumbnail.url : Not a well formed URL` (code 50035)
 * parce que `listing.itemIconUrl` est un chemin **local**
 * (`/api/assets-dofus/items/14091`). Discord n'accepte que `http(s)://`.
 * Le helper **pur** `absoluteDiscordAssetUrl()` (testé) fait le travail ; une
 * icône inexploitable est **omise** (mieux vaut un post sans vignette qu'un
 * échec de publication — la resynchro n'est jamais bloquante, §S3).
 */
function absoluteItemIconUrl(url: string | null | undefined): string | null {
    return absoluteDiscordAssetUrl(url, getAppBaseUrl());
}

/**
 * Constat beta (BUG-4) — la **miniature** de l'embed était vide hors salon
 * forum, et un lot n'a pas d'icône d'objet. On résout donc l'icône dans cet
 * ordre : objet → **1ᵉʳ composant du lot**, avec la **même normalisation** que le
 * reste du module (proxy auto-siphon) pour ne jamais publier un chemin local
 * `/uploads/…` (Discord renverrait 404, voire `400 Not a well formed URL`).
 */
function resolveDiscordThumbnail(
    listing: NonNullable<Awaited<ReturnType<typeof loadListingForDiscord>>>["listing"]
): string | null {
    // 10/10/2026 — miniature versionnée (`?v=updatedAt` de l'annonce) : après un resiphon
    // ou une édition, Discord refetch au lieu de garder son cache (toutes les guildes).
    const version = iconVersionOf(listing.updatedAt);
    const fromItem = normalizeItemIconUrl(listing.itemIconUrl, listing.dofusDbItemId);
    if (fromItem) return absoluteItemIconUrl(withItemImageVersion(fromItem, version));

    const first = listing.components[0];
    if (!first) return null;
    return absoluteItemIconUrl(
        withItemImageVersion(normalizeItemIconUrl(first.iconUrl, first.dofusDbItemId), version)
    );
}

/**
 * Constat beta (14/09/2026) — **image de l'embed selon la réalité de l'annonce**.
 *
 * Un **jet déclaré** ⇒ carte PNG `/api/og/market/[id]` (tooltip Dofus : effets,
 * couleurs, prix) ; sinon (lot, cosmétique, vente brute) ⇒ **l'image de l'objet
 * en grand** (celle de la miniature), posée comme image de l'embed : plus de
 * carte inutile, plus de cadre vide pour un lot sans `ankamaId` d'annonce.
 *
 * ⚠️ Une ligne de **métadonnées** (`0 → 0`, « Échangeable : ») ne compte pas
 * comme un jet (`isStatBearingStatRow`) : elle ne déclenche jamais la carte.
 */
function resolveDiscordImageUrl(
    listing: NonNullable<Awaited<ReturnType<typeof loadListingForDiscord>>>["listing"]
): string | null {
    const hasDeclaredJet = listing.stats.some(isStatBearingStatRow);
    return pickMarketEmbedImage({
        cardImageUrl: buildMarketImageUrl(listing.id, listing.statsHash),
        itemImageUrl: resolveDiscordThumbnail(listing),
        hasDeclaredJet,
    });
}

/** Construit le payload pur à partir de l'annonce chargée. */
function buildPayload(
    loaded: NonNullable<Awaited<ReturnType<typeof loadListingForDiscord>>>,
    imageUrl: string | null
): { payload: MarketDiscordPayloadInput; forumMode: boolean; channelId: string | null; roleId: string | null } {
    const { listing, offersCount, reservationBuyer } = loaded;
    const forumMode = listing.guild.marketChannelKind === MARKET_CHANNEL_KIND_FORUM;
    // Lot M1 — libellés de critères + souhait de forge d'une recherche.
    const isWantedPayload = (listing as { type?: string }).type === "WANTED";
    const wantedCriteria = isWantedPayload
        ? ((listing as { wantedCriteria?: { label: string; minValue: number; tag: string }[] }).wantedCriteria ?? []).map(
              (c) => describeWantedCriterion({
                  ...c,
                  tag: c.tag === "EXO" ? "EXO" : c.tag === "OVER" ? "OVER" : "NATIVE",
              })
          )
        : [];

    // Vignette du serveur de la guilde pour le footer Discord (URL absolue
    // exigée par Discord ; `null` si serveur inconnu → logo par défaut).
    const serverImagePath = getDofusServerImage(listing.guild.dofusServerName ?? null);
    const serverImageUrl = serverImagePath ? `${getAppBaseUrl()}${serverImagePath}` : null;

    const exoLabels = listing.stats
        .filter((stat) => stat.origin === "EXO")
        .map((stat) => stat.label);

    const payload: MarketDiscordPayloadInput = {
        listingId: listing.id,
        title: listing.title,
        status: listing.status as MarketDiscordStatus,
        listingType: (listing as { type?: string }).type ?? undefined,
        wantedCriteria,
        wantedTranscendenceLabel: isWantedPayload
            ? describeWantedTranscendence((listing as { wantedTranscendence?: string | null }).wantedTranscendence)
            : null,
        wantedQuantity: isWantedPayload ? listing.quantity : null,
        sellerName: listing.profile?.pseudoDofus || listing.profile?.user?.name || "Membre",
        serverName: listing.guild.dofusServerName ?? null,
        serverImageUrl,
        itemName: listing.itemName,
        itemLevel: listing.itemLevel,
        itemTypeName: listing.itemTypeName,
        priceKamas: listing.priceKamas,
        unitLabel: listing.unitLabel,
        negotiable: listing.negotiable,
        offersCount,
        exoLabels,
        components: listing.components.map((c) => ({ name: c.name, quantity: c.quantity })),
        // BUG-5 (spec §2.4) — le jet n'est PLUS publié en texte : il est embarqué
        // dans la carte image. `discord.ts` ne transmet donc plus `stats`.
        // S8.17 — **statut de forge déclaré** (D40/D41) : Transcendé, élément de
        // frappe (+ palier de potion), arme de chasse. La **présence** de la rune
        // vaut « Transcendé » (aucun booléen redondant en base).
        transcended: listing.transcendenceRuneId !== null,
        transcendenceLabel: listing.transcendenceLabel,
        dracoruneType: listing.dracoruneType,
        dracoruneLabel: listing.dracoruneLabel,
        dracoruneTo: listing.dracoruneTo,
        strikeElement: listing.strikeElement,
        elementPotionTier: listing.elementPotionTier,
        huntingWeapon: listing.huntingWeapon,
        // D43 — « Troc accepté » / « Kamas uniquement » : l'acheteur Discord doit
        // savoir **avant** d'ouvrir la modale d'offre.
        acceptsTrade: listing.acceptsTrade,
        // **D49** (14/09/2026, décision user) — une annonce **réservée** nomme le
        // réservataire et son échéance (bouton « Réserver au prix » déjà grisé par
        // R3). `null` sur tous les autres états ⇒ la ligne n'est jamais ajoutée.
        reservedByLabel: reservationBuyer?.label ?? null,
        reservedUntil: reservationBuyer?.expiresAt.toISOString() ?? null,
        imageUrl,
        // Correction 13/09 — Discord exige une URL **absolue** (400 sinon).
        // BUG-4 — miniature **toujours** fournie (objet, sinon 1ᵉʳ composant du
        // lot) : l'embed affiche l'icône en haut à droite dès la publication.
        itemIconUrl: resolveDiscordThumbnail(listing),
        dashboardUrl: buildMarketDashboardUrl(getAppBaseUrl(), listing.guild.discordGuildId, listing.id),
        forumMode,
    };

    return { payload, forumMode, channelId: listing.guild.marketNotifyChannelId, roleId: listing.guild.marketNotifyRoleId };
}

/** URL absolue de la carte PNG (cache invalidé par `statsHash`, §12.7). */
export function buildMarketImageUrl(listingId: string, statsHash: string | null): string {
    const version = statsHash ?? "0";
    return `${getAppBaseUrl()}/api/og/market/${listingId}?v=${version}`;
}

/**
 * Correctif 10/10/2026 — carte PNG **d'un objet de lot** : chaque équipement
 * d'un lot a sa miniature de stats (comme l'unitaire), invalidée par le
 * `statsHash` de **cet objet** et régénérée à chaque édition de son jet.
 */
export function buildMarketComponentImageUrl(
    listingId: string,
    componentId: string,
    statsHash: string | null
): string {
    const version = statsHash ?? "0";
    return `${getAppBaseUrl()}/api/og/market/${listingId}?component=${componentId}&v=${version}`;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Trace un échec de synchronisation (S3.6) sans jamais jeter. */
async function markSyncFailed(listingId: string, error: string): Promise<void> {
    try {
        const listing = await db.marketListing.findUnique({
            where: { id: listingId },
            select: { guild: { select: { discordGuildId: true, marketNotifyChannelId: true } } },
        });
        if (!listing?.guild) return;
        const safeError = error.slice(0, 500);
        await db.marketDiscordMessage.upsert({
            where: { listingId },
            create: {
                listingId,
                discordGuildId: listing.guild.discordGuildId,
                discordChannelId: listing.guild.marketNotifyChannelId ?? "",
                discordMessageId: "",
                syncStatus: "FAILED",
                lastError: safeError,
                lastSyncedAt: new Date(),
            },
            update: { syncStatus: "FAILED", lastError: safeError, lastSyncedAt: new Date() },
        });
    } catch (traceError) {
        logger.warn("[market] markSyncFailed failed", { listingId, err: errorMessage(traceError) });
    }
}

/**
 * S3.3 — Publie l'annonce dans le salon configuré (texte **ou** forum).
 * **Jamais bloquant** (S3.5) : renvoie un résultat, ne jette jamais.
 * Salon non configuré → `{ ok: true, skipped: true }` (S3.7).
 */
export async function publishListingToDiscord(
    listingId: string,
    pingRoleIds?: string[]
): Promise<MarketDiscordResult> {
    try {
        const loaded = await loadListingForDiscord(listingId);
        if (!loaded) return { ok: false, error: "Annonce introuvable" };
        const { listing } = loaded;

        // S5.1 — une annonce archivée ou supprimée n'est jamais (re)publiée.
        if (listing.deletedAt) return { ok: true, skipped: true };

        /**
         * 🧺 **Lot multiple (option A)** — la PREMIÈRE publication doit aussi
         * passer par le chemin « un message par objet ».
         *
         * Constat beta (18/09/2026) : publier un lot depuis le dashboard créait
         * **un seul** embed (celui de l'annonce, listant les objets dans
         * « Contenu du lot ») — le routage `BUNDLE` n'existait que dans
         * `syncListingMessage`, donc uniquement sur les transitions ultérieures
         * (réservation, vente, offre…). Le lot n'avait donc jamais ses messages
         * par objet à la publication.
         */
        if (listing.type === "BUNDLE") {
            return syncBundleComponentMessages(listingId, pingRoleIds);
        }

        const channelId = listing.guild.marketNotifyChannelId;
        if (!channelId) {
            logger.info("[market] publication Discord ignorée — salon non configuré", { listingId });
            return { ok: true, skipped: true };
        }

        const imageUrl = resolveDiscordImageUrl(listing);
        const { payload, forumMode, roleId } = buildPayload(loaded, imageUrl);
        const built = buildMarketDiscordPayload(payload);

        // S3.15 — ping **serveur-vérifié** : on ne mentionne QUE des roles
        // explicitement autorisés par la guilde (les ids viennent d'être filtrés
        // par l'appelant) ; sinon on retombe sur le rôle par défaut du module.
        const allowed = Array.isArray(listing.guild.marketAllowedPingRoleIds)
            ? (listing.guild.marketAllowedPingRoleIds as string[])
            : [];
        const selectedPings = (pingRoleIds ?? []).filter((id) => allowed.includes(id)).slice(0, 3);
        const pingTargets = selectedPings.length > 0 ? selectedPings : roleId ? [roleId] : [];
        const mentionContent = pingTargets.map((id) => `<@&${id}>`).join(" ");

        let messageId: string | null = null;
        let effectiveChannelId = channelId;

        if (forumMode) {
            // D20 / S3.13 — tags **existants** du forum (famille + statut) ; mapping
            // vide ⇒ aucun tag, la publication reste normale (§9.4).
            const appliedTags = resolveMarketForumTags(listing.guild.marketForumTags, {
                type: listing.type,
                status: listing.status,
            });

            const post = await createForumPost(channelId, buildForumPostName(payload), mentionContent, {
                embedTitle: built.embedTitle,
                embedColor: built.embedColor,
                embedDescription: built.embedDescription,
                embedFooter: built.embedFooter,
                embedFooterIconUrl: built.embedFooterIconUrl,
                embedThumbnail: built.embedThumbnail,
                fields: built.fields,
                components: built.components,
                appliedTags,
            });
            if (!post) throw new Error("Création du post forum refusée");
            messageId = post.messageId;
            effectiveChannelId = post.id;
        } else {
            messageId = await sendChannelMessage(channelId, "", {
                embedTitle: built.embedTitle,
                embedColor: built.embedColor,
                embedDescription: built.embedDescription,
                embedFooter: built.embedFooter,
                embedFooterIconUrl: built.embedFooterIconUrl,
                embedImage: built.embedImage,
                fields: built.fields,
                components: built.components,
                mentionContent: mentionContent || undefined,
                storeMessageIdKey: `market:msg:${listingId}`,
            });
            if (!messageId) throw new Error("Envoi Discord refusé");
        }

        await db.marketDiscordMessage.upsert({
            where: { listingId },
            create: {
                listingId,
                discordGuildId: listing.guild.discordGuildId,
                discordChannelId: effectiveChannelId,
                discordMessageId: messageId,
                syncStatus: "OK",
                lastError: null,
                lastSyncedAt: new Date(),
            },
            update: {
                discordGuildId: listing.guild.discordGuildId,
                discordChannelId: effectiveChannelId,
                discordMessageId: messageId,
                syncStatus: "OK",
                lastError: null,
                lastSyncedAt: new Date(),
            },
        });

        return { ok: true, messageId };
    } catch (error) {
        const message = errorMessage(error);
        logger.error("[market] publishListingToDiscord failed", { listingId, err: message });
        await markSyncFailed(listingId, message);
        return { ok: false, error: message };
    }
}

/**
 * 🧺 **Option A — un message Discord par objet** d'un lot (décision user du
 * 14/09/2026, plan `PLAN-LOT-MULTIPLE.md`).
 *
 * Pourquoi un chemin dédié : une annonce simple = **un** message, un lot = **un
 * message par objet** (chacun avec son nom, son icône et **son** prix). Les
 * identifiants sont stockés **sur l'objet** (`MarketListingComponent
 * .discordChannelId/.discordMessageId`, migration additive
 * `20261215000000_add_component_discord_message`) : le message de l'annonce
 * elle-même reste dans `MarketDiscordMessage`, donc **rien n'est cassé** côté
 * annonces existantes.
 *
 * Idempotent : un objet déjà publié est **réécrit** (jamais reposté, §13.7), un
 * objet nouveau est **envoyé**. Jamais bloquant, comme le reste du service.
 *
 * ⚠️ **Boutons** : ✅ livrés — chaque message porte SES boutons
 * (`mkt:<action>:<listingId>:<componentId>`, `custom_id` à **4 segments**) : le
 * clic réserve **cet objet** au prix de cet objet (`reserveBundleComponentCore`),
 * jamais le lot entier. Les messages publiés avant cette livraison (sans bouton)
 * sont réécrits à la première synchronisation, donc rattrapés automatiquement.
 */
/**
 * Corps **brut** (embed + boutons) d'un payload Marché.
 *
 * Nécessaire pour publier/patch **dans un fil** : `sendChannelMessage` construit l'embed
 * à partir d'options et **refuse** un salon forum (`400 code 50008`), tandis que
 * `postChannelMessage` / `patchChannelMessage` attendent le corps Discord brut.
 */
function marketPayloadBody(built: MarketDiscordPayload): Record<string, unknown> {
    return {
        embeds: [{
            title: built.embedTitle,
            color: built.embedColor,
            description: built.embedDescription,
            footer: built.embedFooterIconUrl
                ? { text: built.embedFooter, icon_url: built.embedFooterIconUrl }
                : { text: built.embedFooter },
            thumbnail: built.embedThumbnail ? { url: built.embedThumbnail } : undefined,
            image: built.embedImage ? { url: built.embedImage } : undefined,
            fields: built.fields,
        }],
        components: built.components,
    };
}

export async function syncBundleComponentMessages(
    listingId: string,
    pingRoleIds?: string[]
): Promise<MarketDiscordResult> {
    try {
        const loaded = await loadListingForDiscord(listingId);
        if (!loaded) return { ok: false, error: "Annonce introuvable" };
        const { listing } = loaded;

        // S5.1 — annonce archivée : plus jamais publiée ni réécrite.
        if (listing.deletedAt) return { ok: true, skipped: true };
        // S3.7 — aucun salon configuré : annonce publiée sur SigilOS sans Discord.
        if (!listing.guild.marketNotifyChannelId) return { ok: true, skipped: true };

        const components = await db.marketListingComponent.findMany({
            where: { listingId },
            orderBy: { position: "asc" },
            select: {
                id: true,
                name: true,
                quantity: true,
                unitLabel: true,
                priceKamas: true,
                status: true,
                dofusDbItemId: true,
                iconUrl: true,
                statsHash: true,
                dracoruneType: true,
                dracoruneLabel: true,
                dracoruneTo: true,
                discordChannelId: true,
                discordMessageId: true,
                componentStats: {
                    select: { effectId: true, naturalMin: true, naturalMax: true, actualValue: true },
                },
            },
        });

        const builtBase = buildPayload(loaded, null);
        const base = builtBase.payload;
        const { forumMode } = builtBase;
        let lastMessageId: string | null = null;

        /**
         * ⚠️ Le chemin « un message par objet » doit respecter le **type de salon**.
         * Constat beta (18/09/2026) : il envoyait TOUJOURS un message simple
         * (`sendChannelMessage`) ; dans un salon **forum**, Discord refuse
         * (message sans `thread_name`) ⇒ refus **définitif** rejoué 8× par
         * l'outbox avant « écriture abandonnée ».
         *
         * Preuve mesurée (salon `『🛒』𝐓𝐑𝐎𝐂-𝐙𝐎𝐍𝐄`, `type: 15`) :
         * `POST /channels/{id}/messages` → `400 {"code":50008,
         * "message":"Cannot send messages in a non-text channel"}` — deux objets
         * d'un lot refusés à 01:09, alerte God à 01:19.
         *
         * En forum, un lot publie donc **un post par objet**, comme le fait déjà
         * le message d'annonce (`createForumPost`).
         */
        const appliedTags = forumMode
            ? resolveMarketForumTags(listing.guild.marketForumTags, {
                  type: listing.type,
                  status: listing.status,
              })
            : [];

        // S3.15 — ping **serveur-vérifié**, une seule fois (premier objet publié).
        const allowedPings = Array.isArray(listing.guild.marketAllowedPingRoleIds)
            ? (listing.guild.marketAllowedPingRoleIds as string[])
            : [];
        const selectedPings = (pingRoleIds ?? []).filter((id) => allowedPings.includes(id)).slice(0, 3);
        const pingTargets =
            selectedPings.length > 0
                ? selectedPings
                : listing.guild.marketNotifyRoleId
                  ? [listing.guild.marketNotifyRoleId]
                  : [];
        const mentionContent = pingTargets.map((id) => `<@&${id}>`).join(" ");
        let mentionUsed = false;

        /**
         * 🧺 **UN post par annonce, un message par objet** (constat user du 16/10/2026 :
         * « un post multi lot génère un post forum par lot, c'est pénible »).
         *
         * Le post est porté par `MarketDiscordMessage` (`listingId` unique) : créé **une
         * fois**, il est réutilisé à chaque synchronisation, et son message d'ouverture
         * devient le **chapeau du lot** (nom, vendeur, objets, ping). Chaque objet est
         * ensuite publié/réécrit **dans ce fil** (`postChannelMessage` / PATCH).
         */
        let threadId: string | null = null;
        if (forumMode) {
            const storedChannelId = listing.discordMessage?.discordChannelId || null;
            const storedMessageId = listing.discordMessage?.discordMessageId || null;
            const storedChannel = storedChannelId
                ? await fetchChannel(storedChannelId).catch(() => null)
                : null;
            // Un **fil de ce salon forum** : seul cas où on réutilise le post existant
            // (jamais un salon `type 15`, jamais le fil d'un autre salon).
            const isOurThread = !!storedChannel
                && storedChannel.type !== 15
                && storedChannel.parent_id === listing.guild.marketNotifyChannelId;

            const chapeau = buildMarketDiscordPayload(base);
            const chapeauOptions = {
                embedTitle: chapeau.embedTitle,
                embedColor: chapeau.embedColor,
                embedDescription: chapeau.embedDescription,
                embedFooter: chapeau.embedFooter,
                embedFooterIconUrl: chapeau.embedFooterIconUrl,
                embedThumbnail: chapeau.embedThumbnail,
                fields: chapeau.fields,
                components: chapeau.components,
            };

            if (isOurThread && storedChannelId && storedMessageId) {
                // Le post existe : son message d'ouverture **devient** le chapeau (aucun doublon).
                await updateChannelMessage(storedChannelId, storedMessageId, "", chapeauOptions).catch(() => false);
                threadId = storedChannelId;
            } else {
                // Annonce héritée hors forum (salon texte) : le post du lot la remplace.
                if (storedChannelId && storedMessageId) {
                    const legacyId = await resolveMarketMessageId(storedMessageId, listingMessageKey(listingId));
                    await deleteMarketMessage(
                        storedChannelId,
                        legacyId ?? storedMessageId,
                        !!storedChannel?.parent_id
                    ).catch(() => false);
                }
                const post = await createForumPost(
                    listing.guild.marketNotifyChannelId,
                    buildForumPostName(base),
                    mentionContent,
                    { ...chapeauOptions, appliedTags }
                );
                if (!post) throw new Error("Création du post du lot refusée");
                threadId = post.id;
                await db.marketDiscordMessage.upsert({
                    where: { listingId },
                    create: {
                        listingId,
                        discordGuildId: listing.guild.discordGuildId,
                        discordChannelId: post.id,
                        discordMessageId: post.messageId,
                        syncStatus: "OK",
                        lastSyncedAt: new Date(),
                    },
                    update: {
                        discordChannelId: post.id,
                        discordMessageId: post.messageId,
                        syncStatus: "OK",
                        lastError: null,
                        lastSyncedAt: new Date(),
                    },
                });
                // Le ping part avec le post (le worker d'outbox n'est pas concerné ici :
                // `createForumPost` est synchrone et fail-closed).
                mentionUsed = true;
            }
        }

        for (const component of components) {
            /**
             * Correctif 10/10/2026 — **vignette et image PAR OBJET** : chaque
             * message porte l'icône de **son** objet (plus jamais celle du 1er),
             * et un équipement avec jet déclaré porte sa **carte de stats**
             * (comme l'unitaire), régénérée à chaque édition du jet.
             */
            const componentThumbnail =
                absoluteItemIconUrl(
                    withItemImageVersion(
                        normalizeItemIconUrl(component.iconUrl, component.dofusDbItemId),
                        iconVersionOf(listing.updatedAt)
                    )
                ) ??
                base.itemIconUrl ??
                null;
            const componentHasJet = (component.componentStats ?? []).some(isStatBearingStatRow);
            const componentImageUrl = pickMarketEmbedImage({
                cardImageUrl: componentHasJet
                    ? buildMarketComponentImageUrl(listing.id, component.id, component.statsHash)
                    : null,
                itemImageUrl: componentThumbnail,
                hasDeclaredJet: componentHasJet,
            });
            const payload: MarketDiscordPayloadInput = {
                ...base,
                // L'embed de **cet** objet : son nom, son prix, sa quantité,
                // **son** icône et **son** image (carte du jet ou objet en grand).
                itemName: component.name,
                itemLevel: null,
                itemTypeName: null,
                priceKamas: component.priceKamas ?? null,
                unitLabel: component.unitLabel ?? null,
                components: [{ name: component.name, quantity: component.quantity }],
                itemIconUrl: componentThumbnail,
                imageUrl: componentImageUrl,
                // Lot 4b — Dracorune déclarée sur CET objet (colonnes miroir).
                dracoruneType: component.dracoruneType,
                dracoruneLabel: component.dracoruneLabel,
                dracoruneTo: component.dracoruneTo,
                // 🧺 Identifiant porté par les `custom_id` : bouton = cet objet.
                componentId: component.id,
            };
            const built = buildMarketDiscordPayload(payload);

            /**
             * État **de cet objet** : un objet `SOLD` ou `RESERVED` ne doit plus
             * proposer « Réserver au prix » (le bouton reste **visible mais
             * désactivé** — Discord affiche le `disabled`, et un clic sur un vieux
             * message est de toute façon refusé par le moteur atomique).
             */
            const componentStatus: MarketDiscordStatus =
                component.status === "SOLD" || listing.status === "SOLD"
                    ? "SOLD"
                    : component.status === "RESERVED"
                        ? "RESERVED"
                        : listing.status;
            const componentBuilt =
                componentStatus === listing.status
                    ? built
                    : buildMarketDiscordPayload({ ...payload, status: componentStatus });

            const embed = {
                embedTitle: componentBuilt.embedTitle,
                embedColor: componentBuilt.embedColor,
                embedDescription: componentBuilt.embedDescription,
                embedFooter: componentBuilt.embedFooter,
                embedFooterIconUrl: componentBuilt.embedFooterIconUrl,
                embedImage: componentBuilt.embedImage,
                embedThumbnail: componentBuilt.embedThumbnail,
                fields: componentBuilt.fields,
                components: componentBuilt.components,
            };

            /**
             * 🧺 **Migration silencieuse** — un objet publié par l'ANCIEN format vit dans
             * **son propre post forum** (`discordChannelId` ≠ fil du lot). On retire ce post
             * puis on republie l'objet dans le post du lot : sans ça, le nouveau format
             * laisserait N posts orphelins à côté (constat du 16/10/2026).
             */
            if (forumMode && threadId && component.discordMessageId && component.discordChannelId
                && component.discordChannelId !== threadId) {
                const legacyId = await resolveMarketMessageId(
                    component.discordMessageId,
                    componentMessageKey(component.id)
                );
                await deleteMarketMessage(
                    component.discordChannelId,
                    legacyId ?? component.discordMessageId,
                    true
                ).catch(() => false);
                await db.marketListingComponent.update({
                    where: { id: component.id },
                    data: { discordChannelId: null, discordMessageId: null },
                });
                component.discordChannelId = null;
                component.discordMessageId = null;
            }

            if (component.discordMessageId && component.discordChannelId) {
                // ID `outbox:<jobId>` (mode dégradé) : on résout le vrai snowflake
                // avant d'éditer — sinon on PATCH une URL invalide à chaque passe.
                const realId = await resolveMarketMessageId(
                    component.discordMessageId,
                    componentMessageKey(component.id)
                );
                if (realId) {
                    try {
                        await updateChannelMessage(component.discordChannelId, realId, "", embed);
                        if (realId !== component.discordMessageId) {
                            // Trace réparée : les prochaines passes repartent d'un ID valide.
                            await db.marketListingComponent.update({
                                where: { id: component.id },
                                data: { discordMessageId: realId },
                            });
                        }
                        lastMessageId = realId;
                        continue;
                    } catch (editError) {
                        // 🧺 §A5 — message d'objet **supprimé à la main** (404) ou post forum
                        // fermé : on **efface la trace** de l'objet puis on le republie, au lieu
                        // d'échouer à chaque passe (l'ancien comportement laissait une annonce
                        // `FAILED` définitivement irréconciliable). Même règle que §13.6 pour le
                        // message d'annonce, portée ici pour les messages par objet.
                        // Règle pure et **statique** : elle lit le statut HTTP porté par
                        // l'erreur (`DiscordApiError.status`), pas seulement son texte — un
                        // « Salon ou message introuvable » (404) doit être reconnu comme un
                        // message disparu, sinon tout le lot échoue à chaque passe.
                        if (!isDiscordMessageGoneError(editError)) throw editError;

                        await db.marketListingComponent.update({
                            where: { id: component.id },
                            data: { discordChannelId: null, discordMessageId: null },
                        });
                        logger.info("[market] message d'objet disparu — recréation", {
                            listingId,
                            componentId: component.id,
                        });
                    }
                } else if (component.discordMessageId.startsWith("outbox:")) {
                    // Écriture encore en file (ou jamais aboutie) : trace effacée,
                    // l'objet est republié proprement au lieu de rester bloqué.
                    await db.marketListingComponent.update({
                        where: { id: component.id },
                        data: { discordChannelId: null, discordMessageId: null },
                    });
                }
            }

            // S3.15 — le ping part avec le **premier** objet publié (jamais répété).
            const mention = !mentionUsed ? mentionContent : "";
            let messageId: string;
            let messageChannelId = listing.guild.marketNotifyChannelId;

            if (forumMode && threadId) {
                // 🧺 Un message **dans le post du lot** — jamais un post par objet.
                const sent = await postChannelMessage(threadId, marketPayloadBody(componentBuilt));
                if (!sent) throw new Error("Envoi dans le post du lot refusé");
                messageId = sent;
                messageChannelId = threadId;
            } else {
                const sent = await sendChannelMessage(listing.guild.marketNotifyChannelId, "", {
                    ...embed,
                    mentionContent: mention || undefined,
                    storeMessageIdKey: componentMessageKey(component.id),
                });
                if (!sent) {
                    // 🐛 Mesure du 01/11/2026 (`JAVASCRIPT-NEXTJS-25`, 10 occurrences depuis
                    // le 23/10, **même lot**, tous les jours à 00:00 via `market-expire`) :
                    // `sendChannelMessage` ne renvoie `null` que pour un **report** — disjoncteur
                    // du salon ouvert (`isDiscordChannelBlocked`) ou bot non configuré. Un échec
                    // d'envoi, lui, **lève** (cf. `src/server/discord.ts`). Le transformer en
                    // erreur marquait donc le lot `FAILED` à chaque tick pour un simple report :
                    // on saute l'objet, la trace reste vierge et la passe suivante réessaiera.
                    logger.warn("[market] envoi de l'objet du lot différé (salon en pause)", {
                        listingId,
                        componentId: component.id,
                    });
                    continue;
                }
                messageId = typeof sent === "string" ? sent : String(sent);
            }
            if (!mentionUsed && mention) mentionUsed = true;

            await db.marketListingComponent.update({
                where: { id: component.id },
                data: {
                    discordChannelId: messageChannelId,
                    discordMessageId: messageId,
                },
            });
            lastMessageId = messageId;
        }

        return { ok: true, messageId: lastMessageId };
    } catch (error) {
        const message = errorMessage(error);
        logger.error("[market] syncBundleComponentMessages failed", { listingId, err: message });
        await markSyncFailed(listingId, message);
        return { ok: false, error: message };
    }
}

/**
 * S3.4 — Réécrit l'embed existant (statut, compteur d'offres, boutons).
 * Si l'annonce n'a jamais été publiée, on **publie** (création du message).
 */
export async function syncListingMessage(listingId: string): Promise<MarketDiscordResult> {
    try {
        const loaded = await loadListingForDiscord(listingId);
        if (!loaded) return { ok: false, error: "Annonce introuvable" };
        const { listing } = loaded;
        const existing = listing.discordMessage;

        // 🧺 **Lot multiple (option A)** : un message **par objet** — chemin dédié,
        // pris ici pour couvrir d'un coup la publication, l'édition, les
        // réservations et les crons (tous passent par `syncListingMessage`).
        if (listing.type === "BUNDLE") return syncBundleComponentMessages(listingId);

        // S5.1 — annonce archivée ou supprimée : plus jamais publiée ni réécrite.
        // Sans cette garde, une synchronisation lancée en tâche de fond par une
        // autre transition (ex. expiration d'une réservation) ressusciterait le
        // message que le cron vient de retirer du salon.
        if (listing.deletedAt) return { ok: true, skipped: true };

        // Jamais publiée (ou trace d'échec sans message) → on republie.
        if (!existing || !existing.discordMessageId) {
            if (!listing.guild.marketNotifyChannelId) return { ok: true, skipped: true };
            return publishListingToDiscord(listingId);
        }

        /**
         * ID `outbox:<jobId>` (mode dégradé) : `sendChannelMessage` renvoie le job
         * de la file, pas l'ID Discord. On résout le vrai snowflake ré-ancre par
         * le worker avant d'éditer — sinon on PATCH une URL invalide à chaque
         * passe (annonce bloquée en `FAILED` sans jamais pouvoir se réparer).
         */
        const realMessageId = await resolveMarketMessageId(
            existing.discordMessageId,
            listingMessageKey(listingId)
        );
        if (!realMessageId) {
            // Écriture encore en file (ou trace inexploitable) : on republie.
            await db.marketDiscordMessage.update({
                where: { listingId },
                data: { discordMessageId: "", syncStatus: "PENDING" },
            });
            return publishListingToDiscord(listingId);
        }
        if (realMessageId !== existing.discordMessageId) {
            await db.marketDiscordMessage.update({
                where: { listingId },
                data: { discordMessageId: realMessageId },
            });
            existing.discordMessageId = realMessageId;
        }

        const imageUrl = resolveDiscordImageUrl(listing);
        const { payload } = buildPayload(loaded, imageUrl);
        const built = buildMarketDiscordPayload(payload);

        const ok = await updateChannelMessage(existing.discordChannelId, realMessageId, "", {
            embedTitle: built.embedTitle,
            embedColor: built.embedColor,
            embedDescription: built.embedDescription,
            embedFooter: built.embedFooter,
            embedFooterIconUrl: built.embedFooterIconUrl,
            embedImage: built.embedImage,
            embedThumbnail: built.embedThumbnail,
            fields: built.fields,
            components: built.components,
        });
        if (!ok) throw new Error("Édition Discord refusée");

        // D20 / S3.13 — le tag de **statut** suit l'annonce : Discord remplace
        // l'ensemble, donc on renvoie famille + statut (l'ancien statut disparaît).
        // Jamais bloquant : un échec de tag ne remet pas en cause l'embed réécrit.
        if (listing.guild.marketChannelKind === MARKET_CHANNEL_KIND_FORUM) {
            const desiredTags = resolveMarketForumTags(listing.guild.marketForumTags, {
                type: listing.type,
                status: listing.status,
            });
            const tagsOk = await updateForumThreadTags(existing.discordChannelId, desiredTags);
            if (!tagsOk) {
                logger.warn("[market] tags de forum non appliqués (embed à jour)", { listingId });
            }
        }

        await db.marketDiscordMessage.update({
            where: { listingId },
            data: { syncStatus: "OK", lastError: null, lastSyncedAt: new Date() },
        });
        return { ok: true, messageId: existing.discordMessageId };
    } catch (error) {
        const message = errorMessage(error);
        logger.error("[market] syncListingMessage failed", { listingId, err: message });
        await markSyncFailed(listingId, message);
        return { ok: false, error: message };
    }
}

/**
 * S5.1 — Retrait Discord d'une annonce qui quitte le marché (archivage J+20,
 * retrait vendeur ou modo).
 *
 * Une annonce morte ne doit plus traîner dans le salon (§13.7) : on **supprime**
 * le message — ou le post forum, Discord supprimant le fil avec son message
 * d'ouverture — au lieu de resynchroniser un embed « retirée » que plus personne
 * ne peut honorer.
 *
 * ⚠️ Toujours appelée **après** l'écriture en base, donc jamais bloquante : un
 * échec Discord laisse la trace `syncStatus = "FAILED"` + `lastError` (rejouable
 * en God S3.8 / réconciliation S5.4) et n'annule jamais l'archivage. Un succès
 * note `syncStatus = "DELETED"` : la ligne est conservée comme trace d'audit,
 * mais l'annonce n'a plus rien côté Discord.
 */
export async function deleteListingDiscordMessage(listingId: string): Promise<MarketDiscordResult> {
    try {
        const existing = await db.marketDiscordMessage.findUnique({
            where: { listingId },
            select: { discordChannelId: true, discordMessageId: true },
        });

        // Salons **forum** : un post = un fil. Supprimer le message d'ouverture ne
        // suffit pas toujours (et le fil vide reste visible) → on le ferme aussi.
        const guild = await db.marketListing.findUnique({
            where: { id: listingId },
            select: { guild: { select: { marketChannelKind: true } } },
        });
        const forumMode = guild?.guild.marketChannelKind === MARKET_CHANNEL_KIND_FORUM;

        /**
         * 🧺 **Option A — nettoyage des messages par objet** : un lot a publié
         * **un message par objet**. Les laisser en salon ferait survivre des
         * boutons « Réserver » sur une annonce morte (§13.7). On les supprime
         * **avant** de conclure, et leur trace est effacée pour qu'une
         * republication ultérieure envoie de vrais messages neufs.
         * Non bloquant : un échec est journalisé, jamais propagé — le message du
         * lot reste supprimé et la trace `syncStatus = FAILED` porte l'erreur.
         *
         * ⚠️ IDs `outbox:<jobId>` (mode dégradé) : on résout le vrai snowflake,
         * sinon la suppression portait sur une URL inexistante — le post restait
         * orphelin (bug « la suppression ne nettoie pas le forum », 18/09/2026).
         */
        const components = await db.marketListingComponent.findMany({
            where: { listingId, discordMessageId: { not: null } },
            select: { id: true, discordChannelId: true, discordMessageId: true },
        });
        for (const component of components) {
            if (!component.discordChannelId || !component.discordMessageId) continue;

            const realId = component.discordMessageId.startsWith("outbox:")
                ? await resolveMarketMessageId(component.discordMessageId, componentMessageKey(component.id))
                : component.discordMessageId;

            if (!realId) {
                // Jamais posté (écriture abandonnée) : rien à supprimer côté Discord.
                await db.marketListingComponent.update({
                    where: { id: component.id },
                    data: { discordChannelId: null, discordMessageId: null },
                });
                continue;
            }

            const ok = await deleteMarketMessage(component.discordChannelId, realId, forumMode);
            if (!ok) {
                logger.warn("[market] suppression du message d'objet refusée", {
                    listingId,
                    componentId: component.id,
                });
                continue;
            }
            await db.marketListingComponent.update({
                where: { id: component.id },
                data: { discordChannelId: null, discordMessageId: null },
            });
        }

        // Annonce jamais publiée (brouillon, salon non configuré) : rien à retirer.
        if (!existing) return { ok: true, skipped: true };

        const realListingId = existing.discordMessageId.startsWith("outbox:")
            ? await resolveMarketMessageId(existing.discordMessageId, listingMessageKey(listingId))
            : existing.discordMessageId;

        // Trace inexploitable (écriture abandonnée / ID perdu) : on nettoie la
        // base pour qu'une republication crée un message propre, sans échouer.
        if (!realListingId) {
            await db.marketDiscordMessage.update({
                where: { listingId },
                data: {
                    discordChannelId: "",
                    discordMessageId: "",
                    syncStatus: "DELETED",
                    lastError: null,
                    lastSyncedAt: new Date(),
                },
            });
            return { ok: true, skipped: true };
        }

        const deleted = await deleteMarketMessage(existing.discordChannelId, realListingId, forumMode);
        if (!deleted) {
            // Refus attendu (message déjà supprimé à la main, 404, ou bot sans
            // permission 403) : la trace `FAILED` reste rejouable en God, mais ce
            // n'est pas un bug produit à transformer en Issue Sentry.
            const message = "Suppression Discord refusée";
            logger.warn("[market] suppression du message Discord refusée (déjà absent ou permission manquante)", {
                listingId,
            });
            await markSyncFailed(listingId, message);
            return { ok: false, error: message };
        }

        await db.marketDiscordMessage.update({
            where: { listingId },
            // IDs vidés : une restauration (§S4.11) doit **republier** un message
            // neuf, jamais réécrire dans un message supprimé (404 en boucle).
            data: {
                discordChannelId: "",
                discordMessageId: "",
                syncStatus: "DELETED",
                lastError: null,
                lastSyncedAt: new Date(),
            },
        });

        return { ok: true, messageId: realListingId };
    } catch (error) {
        const message = errorMessage(error);
        // Seuls les échecs inattendus (DB, erreur non classée) restent en `error`.
        logger.error("[market] deleteListingDiscordMessage failed", { listingId, err: message });
        await markSyncFailed(listingId, message);
        return { ok: false, error: message };
    }
}

/**
 * S3.8 — Régénère la carte de l'annonce puis resynchronise l'embed.
 * La carte est servie à la volée par `/api/og/market/[id]` : on invalide la clé
 * de cache et on réécrit l'embed pour pointer la nouvelle version.
 *
 * ⚠️ Retour user du 15/09/2026 — « si on change d'objet, l'image de l'embed ne
 * change pas ». Cause : la clé ne portait que `statsHash`, **identique** quand
 * seul l'objet (ou le titre, la forge, la description) changeait, et Discord
 * met en cache par URL ⇒ ancienne carte réaffichée. La clé porte désormais
 * l'**objet**, le **jet** et l'**horodatage de dernière écriture** : toute
 * édition produit une clé neuve, donc une carte neuve.
 */
export async function regenerateMarketImage(listingId: string): Promise<MarketDiscordResult> {
    try {
        const listing = await db.marketListing.findUnique({
            where: { id: listingId },
            select: { statsHash: true, updatedAt: true, dofusDbItemId: true },
        });
        if (!listing) return { ok: false, error: "Annonce introuvable" };

        await db.marketDiscordMessage.updateMany({
            where: { listingId },
            data: {
                generatedImageStorageKey: `og:${listing.dofusDbItemId ?? 0}:${listing.statsHash ?? "0"}:${listing.updatedAt.getTime()}`,
                lastSyncedAt: new Date(),
            },
        });
        return syncListingMessage(listingId);
    } catch (error) {
        const message = errorMessage(error);
        logger.error("[market] regenerateMarketImage failed", { listingId, err: message });
        return { ok: false, error: message };
    }
}


