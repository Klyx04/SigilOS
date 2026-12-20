/**
 * Legacy SupportTicket — création du ticket (module serveur ordinaire, **pas** une
 * server action).
 *
 * Pourquoi ce fichier existe : `createSupportTicket` vivait dans un fichier `"use server"`
 * (`ticket-actions.ts`), donc exposé comme action publique appelable directement avec des
 * identifiants forgés, sans passer par la vérification de signature Discord. Ici, seul
 * `src/app/api/discord/interactions/route.ts` (route vérifiée Ed25519) l'importe.
 */

import { z } from "zod";
import { db } from "@/lib/prisma";
import { rateLimit } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";
import { revalidatePath } from "next/cache";
import {
    createPrivateThread,
    addUserToThread,
    sendChannelMessage,
    buildSafeRoleMention,
} from "@/server/discord";
import { getAppBaseUrl } from "@/lib/utils";
import { loadGodTicketRuntime } from "@/server/god-ticket-config";
import {
    buildSupportThreadName,
    categoryColorToInt,
    resolveGodTicketCategory,
    toLegacyTicketCategory,
} from "@/lib/tickets/god-config";

const TicketCategorySchema = z.enum(["ACCESS_REQUEST", "BUG_REPORT", "FEATURE_REQUEST", "OTHER"]);

const CreateTicketSchema = z.object({
    channelId: z.string().min(15),
    discordGuildId: z.string().min(15),
    /** Catégorie God (clé stable). Le runtime la revalide : active ou refus. */
    categoryKey: z.string().trim().regex(/^[a-z0-9-]{2,40}$/),
    /** Type historique facultatif : déduit de la catégorie quand absent. */
    category: TicketCategorySchema.optional(),
    subject: z.string().min(2).max(100),
    description: z.string().min(10).max(2000),
    creatorDiscordId: z.string().min(15),
    creatorDiscordName: z.string().min(2),
    // Target metadata for ACCESS_REQUEST
    targetGuildId: z.string().optional(),
    targetGuildName: z.string().optional(),
    targetGuildMemberCount: z.number().int().min(1).max(500).optional(),
});

export async function createSupportTicket(input: z.infer<typeof CreateTicketSchema>) {
    const parsed = CreateTicketSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Données invalides" };

    const data = parsed.data;

    // Anti-spam : 3 créations / minute par auteur Discord (le flux Discord légitime
    // n'atteint jamais ce plafond ; aucun auth requis — appelé depuis la route
    // Discord vérifiée par signature Ed25519).
    try {
        const rl = await rateLimit(`ticket:create:${data.creatorDiscordId}`, 3, 60_000);
        if (!rl.success) return { success: false, error: "Trop de tickets — réessaie dans une minute." };
    } catch {
        return { success: false, error: "Service momentanément indisponible." };
    }

    try {
        // 0. Configuration God — serveur, salon et catégories sont revalidés à chaque création.
        let runtime;
        try {
            runtime = await loadGodTicketRuntime();
        } catch (configError) {
            logger.error("[Tickets] Configuration God indisponible", { error: configError });
            return { success: false, error: "Support momentanément indisponible." };
        }

        const category = resolveGodTicketCategory(data.categoryKey, runtime.categories);
        if (!category) {
            return { success: false, error: "Cette catégorie n'est plus disponible — rouvre le panneau." };
        }
        const legacyCategory = data.category ?? toLegacyTicketCategory(category);
        const supportGuildId = runtime.config.supportGuildId ?? data.discordGuildId;
        const supportChannelId = runtime.config.supportChannelId ?? data.channelId;
        const categoryLabel = `${category.emoji} ${category.label}`;

        // 1. Double check for duplicate (except CLOSED) — par catégorie God.
        const existingTicket = await db.supportTicket.findFirst({
            where: {
                creatorDiscordId: data.creatorDiscordId,
                categoryKey: category.key,
                status: { not: "CLOSED" },
            },
        });

        if (existingTicket) {
            return {
                success: false,
                error: `⛔ ACCÈS REFUSÉ : Vous avez déjà un ticket ouvert dans la catégorie "${categoryLabel}". \n\n💡 Un seul ticket par catégorie est autorisé simultanément pour éviter le spam. Veuillez fermer le ticket #${existingTicket.ticketNumber} avant d'en ouvrir un nouveau.`,
            };
        }

        // 2. CREATE IN DATABASE (FAST)
        const ticket = await db.supportTicket.create({
            data: {
                discordGuildId: supportGuildId,
                category: legacyCategory,
                categoryKey: category.key,
                subject: data.subject,
                description: data.description,
                creatorDiscordId: data.creatorDiscordId,
                creatorDiscordName: data.creatorDiscordName,
                targetGuildId: data.targetGuildId,
                targetGuildName: data.targetGuildName,
                targetGuildMemberCount: data.targetGuildMemberCount,
            },
        });

        // 3. BACKGROUND DISCORD OPERATIONS
        // We do NOT await thread creation to respond to Discord interaction within 3s
        (async () => {
            try {
                const threadName = buildSupportThreadName(runtime.config.namingPattern, {
                    num: ticket.ticketNumber,
                    author: data.creatorDiscordName,
                });
                const thread = await createPrivateThread(supportChannelId, threadName);

                if (thread) {
                    await db.supportTicket.update({
                        where: { id: ticket.id },
                        data: { discordThreadId: thread.id },
                    });

                    await addUserToThread(thread.id, data.creatorDiscordId);

                    // Force add all super-admins to the private thread so they can see and answer it
                    const { getSuperAdminIds } = await import("@/server/actions/super-admin-actions");
                    const admins = await getSuperAdminIds();
                    for (const adminId of admins) {
                        try {
                            if (adminId !== data.creatorDiscordId) {
                                await addUserToThread(thread.id, adminId);
                            }
                        } catch (e) {}
                    }

                    const embedColor = categoryColorToInt(category.color);
                    const mentions = [`<@${data.creatorDiscordId}>`];
                    for (const roleId of runtime.config.notifyRoleIds) {
                        try {
                            const mention = await buildSafeRoleMention(thread.id, roleId);
                            if (mention) mentions.push(mention);
                        } catch { /* mention best-effort */ }
                    }

                    await sendChannelMessage(thread.id, mentions.join(" "), {
                        embedTitle: `${categoryLabel} — Ticket #${ticket.ticketNumber}`,
                        embedColor,
                        embedDescription: [
                            `**Auteur :** <@${data.creatorDiscordId}>`,
                            `**Catégorie :** ${categoryLabel}`,
                            `**Sujet :** ${data.subject}`,
                            "",
                            "**Description :**",
                            data.description,
                            "",
                            "─────────────────────────────",
                            "Un membre de l'équipe SigilOS va prendre en charge votre demande.",
                        ].join("\n"),
                        embedFooter: `SigilOS Support · Ticket #${ticket.ticketNumber}`,
                        components: [
                            {
                                type: 1,
                                components: [
                                    {
                                        type: 2, style: 4, label: "Fermer le ticket",
                                        emoji: { name: "🔒" },
                                        custom_id: `ticket:close:${ticket.id}`,
                                    },
                                ],
                            },
                        ],
                    });

                    // [NEW] GLOBAL GOD DASHBOARD NOTIFICATION
                    try {
                        const { notifyGod } = await import("@/server/god-notifications");
                        await notifyGod({
                            title: `Nouveau Ticket #${ticket.ticketNumber}`,
                            message: `[${categoryLabel}] ${data.subject} par ${data.creatorDiscordName}`,
                            type: "TICKET",
                            success: true,
                            metadata: {
                                ticketId: ticket.id,
                                category: category.key,
                                legacyCategory,
                                creatorId: data.creatorDiscordId,
                                guildId: supportGuildId
                            }
                        });
                    } catch (notifErr) {
                        logger.error("[Tickets] Dashboard notification failed", { error: notifErr });
                    }

                    // [NEW] GLOBAL GOD NOTIFICATION (Discord Ping)
                    const platformConfig = await db.platformConfig.findUnique({ where: { id: "singleton" } });
                    if ((platformConfig as any)?.godNotifyChannelId) {
                        const ping = await buildSafeRoleMention((platformConfig as any).godNotifyChannelId, (platformConfig as any).godNotifyRoleId);
                        await sendChannelMessage((platformConfig as any).godNotifyChannelId, ping, {
                            embedTitle: `🎫 Nouveau Ticket #${ticket.ticketNumber}`,
                            embedColor,
                            embedUrl: `${getAppBaseUrl()}/god`, // Link to God dashboard
                            embedDescription: [
                                `**Auteur :** ${data.creatorDiscordName} (<@${data.creatorDiscordId}>)`,
                                `**Catégorie :** ${categoryLabel}`,
                                `**Sujet :** ${data.subject}`,
                                "",
                                `[Voir le fil de discussion](https://discord.com/channels/${supportGuildId}/${thread.id})`,
                            ].join("\n"),
                            embedFooter: "SigilOS Administration",
                        });
                    }
                }
            } catch (e) {
                logger.error("[Tickets] Async Discord setup failed", { error: e });
            }
        })();

        revalidatePath("/god");
        return { success: true, ticketNumber: ticket.ticketNumber };
    } catch (error) {
        logger.error("[Tickets] Create error", { error });
        return { success: false, error: "Erreur serveur lors de la création." };
    }
}
