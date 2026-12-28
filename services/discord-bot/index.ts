/**
 * SigilOS Discord Gateway Bot
 * 
 * Handles Discord guild and member lifecycle events via WebSocket Gateway.
 * Automatically syncs guild whitelist and member profiles with the database.
 * 
 * Events handled:
 * - GUILD_CREATE: Bot added to server → Auto-whitelist in AllowedGuild
 * - GUILD_DELETE: Bot removed → Soft-delete GuildConfig + archive profiles
 * - GUILD_MEMBER_REMOVE: Member left/kicked → Archive UserProfile (12 mois, BANNED si ban)
 * - GUILD_BAN_ADD: Ban manuel ou bot tiers → ACTIVE/ARCHIVED vers BANNED
 */

import { 
    Client, 
    GatewayIntentBits, 
    Events, 
    EmbedBuilder, 
    ActionRowBuilder, 
    ButtonBuilder, 
    ButtonStyle,
    PermissionFlagsBits,
    ChannelType,
    Partials,
    AuditLogEvent,
    Guild
} from 'discord.js';

import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
// 🏷️ Miroir du formatage de l'app (image du bot sans `src/`) — parité verrouillée par un test.
import { renameTicketChannelName } from './ticket-name.mjs';
// 🔒 Règle de plafond de guildes — **une seule source** (`src/lib/guild-limit.ts`), copiée dans le
// paquet au build (`npm run sync:shared`). L'image du bot ne contient pas `src/`.
import { isGuildLimitReachedOnJoin, resolveGuildLimit } from './shared/guild-limit.js';
import { isEligibleForVoiceTracking, splitVoiceSecondsForFlush, voiceSessionKey } from './shared/voice-tracking.js';

// SECURITY FIX (F-23): Use the canonical DATABASE_URL env var like the rest of the
// app (docker-compose provides it). The previous code reassembled the connection
// string from fragments using a 'post'+'gresql://' trick that only served to hide
// the real password from secret scanners — a bad practice that masks genuine leaks.
const datasourceUrl = process.env.DATABASE_URL;
if (!datasourceUrl) {
    console.error('[Discord Bot] ❌ Missing DATABASE_URL environment variable');
    process.exit(1);
}

// 🛡️ Fail-fast : valide que l'URL est bien formée dès le démarrage.
// Sans cela, le bot tourne "à l'aveugle" et échoue en silence à CHAQUE écriture BDD
// (ex: DATABASE_URL reconstruite cassée dans docker-compose → "Invalid URL").
// Voir prompt-next-chantier-ladder-discord.md (cause racine du bug Ladder Discord).
try {
    const parsed = new URL(datasourceUrl);
    if (!parsed.hostname || !parsed.pathname || parsed.pathname === '/') {
        throw new Error(`URL mal formée (hostname ou base manquants)`);
    }
} catch (e) {
    console.error(`[Discord Bot] ❌ DATABASE_URL invalide → crash volontaire (fail-fast). Détail :`, e instanceof Error ? e.message : e);
    console.error(`[Discord Bot]    Vérifiez la valeur dans l'environnement du conteneur.`);
    process.exit(1);
}

// Prisma 7.x avec driverAdapters requiert un adapter explicite (datasources et datasourceUrl sont bannis)
// ⚠️ AUD-06 (audit 13/11/2026) : ce client est BRUT (sans l'extension de
// chiffrement de `src/lib/prisma.ts`). Ne jamais écrire ici `Account.access_token`,
// `refresh_token`, `id_token` ni `UserProfile.metamobApiKey` : les données
// seraient stockées EN CLAIR. Le bot ne doit écrire que des compteurs/statuts.
const adapter = new PrismaPg({ connectionString: datasourceUrl });
const db = new PrismaClient({ adapter });

/**
 * #223 — Nom de salon sûr pour les logs (obfuscation Gateway) :
 * ne jamais afficher `___hidden___`. Un salon obfusqué = « Salon masqué ».
 */
function safeChannelLabel(name: string | null | undefined): string {
    return !name || name === "___hidden___" ? "Salon masqué" : name;
}

type GuildExecutor = { id: string; tag: string; isBot: boolean };

/**
 * Exécutant réel d'une action Discord (staff, membre lui-même, bot tiers).
 * Lit le journal d'audit du serveur. THROW en cas d'erreur technique (permission
 * « Voir le journal d'audit » manquante, réseau) pour que l'appelant distingue
 * « vérifié, personne » (null) de « vérification impossible » (throw).
 * Fenêtre courte (10 min) : l'event vient de se produire, sinon on ne conclut pas.
 */
async function findGuildExecutor(
    guild: Guild,
    type: AuditLogEvent,
    targetId: string,
    maxAgeMs = 10 * 60 * 1000
): Promise<GuildExecutor | null> {
    const logs = await guild.fetchAuditLogs({ type, limit: 5 });
    const entry = logs.entries.find((e) => {
        const t = e.target as unknown as { id?: string } | null;
        return t?.id === targetId;
    });
    if (!entry?.executor) return null;
    if (Date.now() - entry.createdTimestamp > maxAgeMs) return null;
    const ex = entry.executor;
    return { id: ex.id, tag: (ex as { tag?: string | null }).tag ?? ex.username ?? "Membre Discord", isBot: !!ex.bot };
}

/** Champs `metadata` d'audit pour tracer l'exécutant (même forme que les syncs). */
function executorMeta(ex: GuildExecutor | null, targetId: string) {
    if (!ex) return {};
    const meta: { executorId: string; executorTag: string; executorIsBot?: boolean; executorIsSelf?: boolean } = {
        executorId: ex.id,
        executorTag: ex.tag,
    };
    if (ex.isBot) meta.executorIsBot = true;
    if (ex.id === targetId) meta.executorIsSelf = true;
    return meta;
}

// #223 P2 — Intents privilégiés (doc stabilité long terme) :
//  - GuildMembers : synchro des membres (GuildMemberAdd/Remove/Update) + roster.
//  - MessageContent : RETIRÉ (13/11/2026) — le Ladder ne classe plus sur les
//    caractères ; le nombre de messages ne nécessite PAS le contenu. Le bot ne
//    lit donc plus le texte des messages (minimisation RGPD).
//  - GuildMessageTyping : retiré (F-24, least privilege — pas besoin de lire
//    les frappes clavier).
const client = new Client({
        intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMessageReactions,
        // SECURITY FIX (F-24): GuildMessageTyping removed — least privilege.
        // The bot must not need the right to read every keystroke/typing event.
        // #1 validé : GuildModeration (non-privilégié) requis pour GuildBanAdd/Remove
        // (ban manuel ou via bot tiers, y compris après un départ).
    ],
    // Partials.GuildMember : indispensable pour que GuildMemberRemove fire
    // même pour les membres qui n'étaient pas dans le cache (bot redémarré).
    partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember],
});

// ========================
// Event: Bot Ready
// ========================
client.once(Events.ClientReady, (readyClient) => {
    console.log(`[Discord Bot] ✅ Logged in as ${readyClient.user.tag}`);
    console.log(`[Discord Bot] 🌐 Serving ${readyClient.guilds.cache.size} guilds`);

    // Scan all channels to populate voiceSessions and streamSessions for currently connected users
    const now = Date.now();
    let prePopulatedCount = 0;
    let prePopulatedStreamCount = 0;
    readyClient.guilds.cache.forEach(guild => {
        guild.channels.cache.forEach(channel => {
            if (channel.isVoiceBased()) {
                channel.members.forEach(member => {
                    const eligible = isEligibleForVoiceTracking({
                        isBot: member.user.bot,
                        channelId: channel.id,
                        afkChannelId: guild.afkChannelId,
                        selfDeaf: Boolean(member.voice.selfDeaf),
                        serverDeaf: Boolean(member.voice.serverDeaf),
                    });
                    if (eligible) {
                        const key = voiceSessionKey(guild.id, member.id);
                        voiceSessions.set(key, now);
                        prePopulatedCount++;

                        if (member.voice.streaming) {
                            streamSessions.set(key, now);
                            prePopulatedStreamCount++;
                        }
                    }
                });
            }
        });
    });
    if (prePopulatedCount > 0) {
        console.log(`[Discord Bot] 🎙️ Pre-populated voice session for ${prePopulatedCount} members active in voice channels (${prePopulatedStreamCount} streaming)`);
    }

    // #223 — Observabilité obfuscation des salons (toggle portail / 16/11/2026) :
    // compte les salons masqués (name "___hidden___" ou flag CHANNEL_OBFUSCATED 1<<17) par guilde.
    readyClient.guilds.cache.forEach(guild => {
        const obfuscatedCount = guild.channels.cache.filter(ch =>
            ch.name === "___hidden___" || (((ch as { flags?: { bitfield?: number } }).flags?.bitfield ?? 0) & (1 << 17)) !== 0
        ).size;
        if (obfuscatedCount > 0) {
            console.log(`[Discord Bot] 🔒 ${obfuscatedCount} salon(s) obfusqué(s) masqué(s) sur ${guild.name} (${guild.id})`);
        }
    });
});

// ========================
// LG-4 — Plafond de guildes du propriétaire, à l'invitation
// ========================

/**
 * État du plafond pour le **propriétaire** de la guilde qui vient d'inviter le bot.
 *
 * `GuildCreate` arrive **sans session utilisateur** : c'est le seul endroit d'où le bot peut savoir
 * que le portail refusera le déploiement (chantier « limite-guildes », `docs/ROADMAP.md`). Trois états,
 * jamais deux : une lecture en échec ne doit **pas** promettre l'activation (fail-closed).
 */
type OwnerLimitState =
    | { status: 'within' | 'over'; limit: number }
    | { status: 'unknown' };

/** « la limite de 2 guildes » — jamais un chiffre inventé quand la lecture a échoué. */
function limitLabel(state: OwnerLimitState): string {
    if (state.status === 'unknown') return 'la limite de guildes';
    return `la limite de ${state.limit} guilde${state.limit > 1 ? 's' : ''}`;
}

async function readOwnerLimitState(guild: Guild): Promise<OwnerLimitState> {
    try {
        const platformConfig = await (db as any).platformConfig.findUnique({
            where: { id: 'singleton' },
            select: { maxGuildsPerUser: true },
        });
        const limit = resolveGuildLimit(platformConfig?.maxGuildsPerUser);

        // God exempté (décision du 31/10/2026) : la liste vit dans l'environnement, comme côté site.
        const godIds = (process.env.SUPER_ADMIN_IDS ?? '')
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean);
        const isGod = godIds.includes(guild.ownerId);
        // Sortie anticipée : un God n'est pas compté du tout (aucune requête de comptage).
        if (isGod) return { status: 'within', limit };

        // `GuildConfig.ownerId` porte soit un snowflake Discord (onboarding), soit un UUID interne
        // (succession — voir `maybeSuccessionOnLeave`) : on résout les deux formes, sinon un
        // propriétaire ayant reçu la guilde serait compté pour zéro.
        const account = await db.account.findFirst({
            where: { provider: 'discord', providerAccountId: guild.ownerId },
            select: { userId: true },
        });
        const ownerIds = [guild.ownerId, account?.userId].filter((id): id is string => Boolean(id));

        const [current, owned, profiles] = await Promise.all([
            db.guildConfig.findUnique({ where: { discordGuildId: guild.id }, select: { id: true } }),
            db.guildConfig.findMany({ where: { ownerId: { in: ownerIds } }, select: { id: true } }),
            account?.userId
                ? db.userProfile.findMany({
                      where: { userId: account.userId, status: 'ACTIVE' },
                      select: { guildId: true },
                  })
                : Promise.resolve([] as { guildId: string }[]),
        ]);

        const over = isGuildLimitReachedOnJoin({
            // Même espace d'identifiants que `currentGuildId` : des UUID internes, jamais des snowflakes.
            ownerGuildIds: [...owned.map((row) => row.id), ...profiles.map((row) => row.guildId)],
            currentGuildId: current?.id ?? null,
            limit,
            isGod,
        });

        return { status: over ? 'over' : 'within', limit };
    } catch (error) {
        // Jamais de snowflake ni de nom de serveur dans le log.
        console.error(
            '[Discord Bot] Plafond de guildes illisible — annonce neutre (fail-closed) :',
            error instanceof Error ? error.message : error,
        );
        return { status: 'unknown' };
    }
}

// ========================
// Event: Guild Create (Bot Added)
// ========================
client.on(Events.GuildCreate, async (guild) => {
    console.log(`[Discord Bot] ➕ Guild added: ${guild.name} (${guild.id})`);

    // 🔒 LG-4 — l'annonce doit dire la même vérité que le portail : un propriétaire au plafond ne
    // pourra pas déployer (garde G2), donc on ne promet jamais « actif immédiatement » à tort.
    const limitState = await readOwnerLimitState(guild);
    const overLimit = limitState.status === 'over';
    const limitKnown = limitState.status !== 'unknown';

    try {
        // Check if already whitelisted
        const existing = await db.allowedGuild.findUnique({
            where: { discordGuildId: guild.id },
        });

        if (!existing) {
            // Modèle A (acquisition ouverte) : le bot rejoint = guilde déployable
            // immédiatement, sans validation humaine. Le kill-switch God
            // (PlatformConfig.autoOnboardingEnabled=false) repose sur le portail
            // (la guilde n'apparaît pas en pending) — ce handler reste permissif
            // par construction, la gate étant côté portail + onboardGuild.
            // Le staff garde ban / gel / expulsion a posteriori (+ notif ci-dessous).
            const platformCfg = await (db as any).platformConfig.findUnique({
                where: { id: "singleton" },
                select: { autoOnboardingEnabled: true },
            }).catch(() => null);
            const autoOnboardingOn = platformCfg?.autoOnboardingEnabled !== false;
            await db.allowedGuild.create({
                data: {
                    discordGuildId: guild.id,
                    name: guild.name,
                    tier: 'BETA',
                    isActive: autoOnboardingOn,
                    addedBy: 'SYSTEM_GATEWAY',
                    notes: autoOnboardingOn
                        ? `Auto-déployable via Gateway bot on ${new Date().toISOString()}.`
                        : `Auto-detected via Gateway bot on ${new Date().toISOString()} (auto-onboarding OFF — activation God requise).`,
                },
            });

            console.log(`[Discord Bot] ✅ Auto-whitelisted: ${guild.name} (active=${autoOnboardingOn})`);

            // 🔔 NOTIFY GOD — Nouveau serveur détecté (info ; action seulement si abus)
            try {
                // Trois vérités possibles, dans cet ordre : propriétaire au plafond, auto-actif, à valider.
                const godTitle = overLimit
                    ? "🟠 Nouveau serveur — propriétaire au plafond"
                    : autoOnboardingOn
                        ? "🟢 Nouveau serveur (auto-actif)"
                        : "🚨 Nouveau serveur non-whitelisté";
                const godMessage = overLimit
                    ? `Le bot a été invité sur **"${guild.name}"** (\`${guild.id}\`) — **pas encore déployable** : son propriétaire a atteint ${limitLabel(limitState)}. Il doit en quitter une depuis le portail.`
                    : autoOnboardingOn
                        ? `Le bot a été invité sur **"${guild.name}"** (\`${guild.id}\`) — actif immédiatement (modèle ouvert). Ban/gel possibles depuis le GOD Dashboard en cas d'abus.`
                        : `Le bot a été invité sur **"${guild.name}"** (\`${guild.id}\`) qui n'est pas dans la whitelist.\nAction requise : approuver ou rejeter depuis le GOD Dashboard.`;
                const godOperation = overLimit
                    ? 'GUILD_CREATE_OWNER_AT_LIMIT'
                    : autoOnboardingOn
                        ? 'GUILD_CREATE_AUTO'
                        : 'GUILD_CREATE_UNWHITELISTED';

                // 1. Create DB notification
                await (db as any).godNotification.create({
                    data: {
                        title: godTitle,
                        message: godMessage,
                        type: "SYSTEM",
                        success: autoOnboardingOn,
                        metadata: {
                            discordGuildId: guild.id,
                            guildName: guild.name,
                            addedBy: 'SYSTEM_GATEWAY',
                            operation: godOperation
                        },
                    },
                });

                // 2. Try to send Discord alert to GOD channel
                // ⚠️ L'embed DOIT dire la même vérité que la ligne ci-dessus : en
                // mode auto, la guilde est active immédiatement — un embed rouge
                // « non-whitelisté, action requise » faisait croire au staff et aux
                // admins qu'une approbation était en attente (audit 24/09/2026).
                const platformConfig = await (db as any).platformConfig.findUnique({ where: { id: "singleton" } });
                const godChannelId = platformConfig?.godNotifyChannelId;
                if (godChannelId) {
                    const channel = await client.channels.fetch(godChannelId).catch(() => null);
                    if (channel && channel.isTextBased() && 'send' in channel) {
                        // ⚠️ L'embed DOIT dire la même vérité que la notification en base : trois états,
                        // jamais « actif immédiatement » quand le propriétaire est au plafond.
                        const godEmbed = overLimit ? {
                            title: '🟠 Nouveau serveur — propriétaire au plafond',
                            description: `Le bot a été invité sur **"${guild.name}"** (\`${guild.id}\`)\n\n⏳ **Pas encore déployable** : le propriétaire du serveur a atteint ${limitLabel(limitState)}. Il doit en quitter une depuis le portail, puis déployer ce serveur.\n\nAucune action staff n'est requise.`,
                            color: 0xf59e0b,
                            fields: [
                                { name: 'Serveur', value: guild.name, inline: true },
                                { name: 'ID', value: guild.id, inline: true },
                            ],
                            timestamp: new Date().toISOString(),
                            footer: { text: 'SigilOS Gateway Bot • Vie de la plateforme' },
                        } : autoOnboardingOn ? {
                            title: '🟢 Nouveau serveur (auto-actif)',
                            description: `Le bot a été invité sur **"${guild.name}"** (\`${guild.id}\`)\n\n✅ Ce serveur est **actif immédiatement** — aucune approbation requise. Modération a posteriori (ban / gel / expulsion) depuis le GOD Dashboard si abus.`,
                            color: 0x22c55e,
                            fields: [
                                { name: 'Serveur', value: guild.name, inline: true },
                                { name: 'ID', value: guild.id, inline: true },
                            ],
                            timestamp: new Date().toISOString(),
                            footer: { text: 'SigilOS Gateway Bot • Vie de la plateforme' },
                        } : {
                            title: '🚨 Nouveau serveur non-whitelisté',
                            description: `Le bot a été invité sur **"${guild.name}"** (\`${guild.id}\`)\n\n⚠️ Ce serveur n'est **pas dans la whitelist** et l'auto-onboarding est **fermé**. Rendez-vous sur le GOD Dashboard pour approuver ou rejeter.`,
                            color: 0xef4444,
                            fields: [
                                { name: 'Serveur', value: guild.name, inline: true },
                                { name: 'ID', value: guild.id, inline: true },
                            ],
                            timestamp: new Date().toISOString(),
                            footer: { text: 'SigilOS Gateway Bot • Sécurité' },
                        };

                        await channel.send({ embeds: [godEmbed] }).catch((e: unknown) => console.error('[GodNotify] Failed to send Discord alert:', e));
                    }
                }
            } catch (godErr) {
                console.error('[GodNotify] Failed to notify GOD:', godErr);
            }
        } else {
            console.log(`[Discord Bot] Guild ${guild.name} already whitelisted — sending welcome embed anyway`);
        }

        // Log audit
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guild.id },
            select: { id: true },
        });

        if (guildConfig) {
            await db.auditLog.create({
                data: {
                    guildId: guildConfig.id,
                    actorUserId: 'SYSTEM',
                    actorName: 'Bot SigilOS',
                    action: 'WEBHOOK_GUILD_CREATE',
                    targetType: 'GUILD',
                    targetId: guildConfig.id,
                    oldValue: {},
                    newValue: { whitelisted: true, tier: 'BETA' },
                    metadata: { discordGuildId: guild.id, guildName: guild.name },
                },
            });
        }

        console.log(`[Discord Bot] ✅ Auto-whitelisted: ${guild.name}`);

        // ========================
        // WELCOME ONBOARDING EMBED
        // ========================
        try {
            // 1. Fetch ALL channels first — cache is empty on guildCreate (bot just joined)
            await guild.channels.fetch();

            // 2. Find the best channel (System channel or first chatty channel)
            const targetChannel = guild.systemChannel || guild.channels.cache.find(c => 
                c.type === ChannelType.GuildText && 
                guild.members.me?.permissionsIn(c).has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])
            );

            if (targetChannel && targetChannel.isTextBased()) {
                // Verify we can actually send messages by checking bot member permissions
                const botMember = guild.members.me;
                const canSend = targetChannel.isTextBased() && botMember?.permissionsIn(targetChannel.id).has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]);

                if (!canSend) {
                    console.log(`[Discord Bot] Cannot send welcome embed to ${safeChannelLabel(targetChannel.name)} in ${guild.name} — missing permissions`);
                    return;
                }
                const baseUrl = (process.env.SIGILOS_BASE_URL || "https://beta.sigilos.fr").replace(/\/$/, "");
                // 🔒 LG-4 — le message public ne promet l'activation que si le propriétaire a une place.
                // Lecture impossible (`unknown`) ⇒ on n'affirme rien et on renvoie au portail.
                const welcomeDescription = overLimit
                    ? "Le bot est installé. Une condition reste à remplir avant le déploiement."
                    : limitKnown
                        ? "Le bot est installé. L'admin du serveur peut activer la guilde en 1 minute."
                        : "Le bot est installé. Vérifiez sur le portail que ce serveur peut être déployé.";
                const deployStepValue = overLimit
                    ? `Ce serveur ne peut pas encore être déployé : le propriétaire du serveur a atteint ${limitLabel(limitState)} sur SigilOS. Il doit en quitter une depuis **[le dashboard](${baseUrl}/dashboard)**, puis déployer ce serveur.`
                    : limitKnown
                        ? 'Sur le portail, votre serveur apparaît dans **« Déploiement »** : cliquez sur **"Déployer"** (ou laissez l\'activation automatique faire son office).\nCela crée votre guilde dans SigilOS et déverrouille le panneau d\'administration.'
                        : `Ouvrez **[le dashboard](${baseUrl}/dashboard)** : l'état du déploiement n'a pas pu être vérifié automatiquement. Si le serveur apparaît dans **« Déploiement »**, cliquez sur **"Déployer"**.`;
                const welcomeEmbed = new EmbedBuilder()
                    .setTitle('🏰 SigilOS est arrivé sur votre serveur')
                    .setDescription(welcomeDescription)
                    .setColor(0x10b981)
                    .addFields(
                        {
                            name: 'Étape 1 — Se connecter',
                            value: `Rendez-vous sur **[le dashboard](${baseUrl}/dashboard)** et connectez-vous avec votre compte Discord (le compte administrateur du serveur).`,
                            inline: false,
                        },
                        {
                            name: 'Étape 2 — Déployer',
                            value: deployStepValue,
                            inline: false,
                        },
                        {
                            name: 'Étape 3 — Configurer les accès',
                            value: 'Depuis le panneau **Supervision** de votre guilde, associez vos rôles Discord aux permissions SigilOS (qui peut valider des missions, accéder au ladder, etc.).',
                            inline: false,
                        }
                    )
                    .setFooter({ text: 'SigilOS · Beta — Si problème, contactez le staff via le dashboard.' })
                    .setTimestamp();

                const row = new ActionRowBuilder<ButtonBuilder>()
                    .addComponents(
                        new ButtonBuilder()
                            .setLabel('Ouvrir le Dashboard')
                            .setURL(`${baseUrl}/dashboard`)
                            .setStyle(ButtonStyle.Link)
                    );

                await targetChannel.send({ embeds: [welcomeEmbed], components: [row as any] });
                console.log(`[Discord Bot] ✉️ Welcome message sent to ${safeChannelLabel(targetChannel.name)} in ${guild.name}`);
            }
        } catch (msgErr) {
            console.error(`[Discord Bot] Failed to send welcome message:`, msgErr);
        }
    } catch (error) {
        console.error(`[Discord Bot] Error handling GUILD_CREATE:`, error);
    }
});

/**
 * Succession du propriétaire SigilOS au départ Discord (leave/kick, pas seulement
 * purge/archive/ban — voir handleGuildOwnerSuccession côté web).
 * Priorité 1 : owner Discord live avec profil ACTIF. Priorité 2 : membre ACTIF
 * le plus ancien (hors partant). Écrit TOUJOURS un UUID interne (normalise les
 * ownerId snowflakes hérités de l'onboarding). Échec silencieux (log) : le filet
 * P2 (cron orphelin) + le God prennent le relais. Jamais d'auto-élévation
 * hors de ces deux règles.
 */
async function maybeSuccessionOnLeave(
    guildInternalId: string,
    guildName: string,
    discordGuildId: string,
    leaverDiscordId: string,
    leaverUserId: string | null,
    liveDiscordOwnerId: string | null,
): Promise<void> {
    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { id: guildInternalId },
            select: { id: true, ownerId: true, lifecycleNotifyChannelId: true, systemNotifyChannelId: true },
        });
        if (!guildConfig?.ownerId) return;
        const storedOwner = guildConfig.ownerId as string;
        const leaverIsOwner =
            storedOwner === leaverUserId || (leaverDiscordId && storedOwner === leaverDiscordId);
        if (!leaverIsOwner) {
            // Normalisation paresseuse : snowflake résolvable → UUID interne.
            if (/^\d{17,20}$/.test(storedOwner)) {
                const ownerAccount = await db.account.findFirst({
                    where: { provider: 'discord', providerAccountId: storedOwner },
                    select: { userId: true },
                });
                if (ownerAccount?.userId) {
                    const ownerProfile = await db.userProfile.findFirst({
                        where: { userId: ownerAccount.userId, guildId: guildInternalId, status: 'ACTIVE' },
                        select: { id: true },
                    });
                    if (ownerProfile) {
                        await db.guildConfig.update({
                            where: { id: guildInternalId },
                            data: { ownerId: ownerAccount.userId },
                        });
                    }
                }
            }
            return;
        }

        let newOwnerUserId: string | null = null;
        let newOwnerName = 'Membre';
        let successionReason = 'AUTOMATIC_SUCCESSION';

        // Priorité 1 : owner Discord live avec profil ACTIF
        if (liveDiscordOwnerId && liveDiscordOwnerId !== leaverDiscordId) {
            const discordOwnerAccount = await db.account.findFirst({
                where: { provider: 'discord', providerAccountId: liveDiscordOwnerId },
                select: { userId: true },
            });
            if (discordOwnerAccount?.userId) {
                const discordOwnerProfile = await db.userProfile.findFirst({
                    where: { userId: discordOwnerAccount.userId, guildId: guildInternalId, status: 'ACTIVE' },
                    select: { userId: true, pseudoDofus: true, discordNickname: true },
                });
                if (discordOwnerProfile) {
                    newOwnerUserId = discordOwnerProfile.userId;
                    newOwnerName = discordOwnerProfile.pseudoDofus || discordOwnerProfile.discordNickname || 'Discord Owner';
                    successionReason = 'DISCORD_SERVER_OWNER_INHERITANCE';
                }
            }
        }

        // Priorité 2 : membre ACTIF le plus ancien (hors partant)
        if (!newOwnerUserId) {
            const senior = await db.userProfile.findFirst({
                where: {
                    guildId: guildInternalId,
                    status: 'ACTIVE',
                    userId: { not: leaverUserId || undefined },
                },
                orderBy: { createdAt: 'asc' },
                select: { userId: true, pseudoDofus: true, discordNickname: true },
            });
            if (senior) {
                newOwnerUserId = senior.userId;
                newOwnerName = senior.pseudoDofus || senior.discordNickname || 'Senior Member';
                successionReason = 'SENIOR_MEMBER_SUCCESSION';
            }
        }

        if (!newOwnerUserId) {
            console.log(`[GuildSuccession] ⚠️ Aucun successeur pour ${guildName} — filet orphelin (cron/P2).`);
            return;
        }

        await db.guildConfig.update({
            where: { id: guildInternalId },
            data: { ownerId: newOwnerUserId },
        });
        await (db as any).auditLog.create({
            data: {
                guildId: guildInternalId,
                actorUserId: 'SYSTEM',
                actorName: 'Succession Automatique (départ Discord)',
                action: 'GUILD_CONFIG_UPDATED',
                targetType: 'GUILD',
                targetId: guildInternalId,
                metadata: { actionDetail: 'AUTOMATIC_OWNERSHIP_SUCCESSION', reason: successionReason, previousOwnerId: storedOwner, newOwnerId: newOwnerUserId, newOwnerName },
            },
        }).catch((e: unknown) => console.error('[GuildSuccession] audit failed:', e));
        await (db as any).godNotification.create({
            data: {
                title: '🛡️ Succession Automatique Effectuée',
                message: `Guilde: **${guildName}**\nNouveau propriétaire: **${newOwnerName}**\nMotif: **${successionReason}** (départ Discord de l'ancien owner)`,
                type: 'SYSTEM',
                success: true,
                metadata: { guildId: guildInternalId, newOwnerUserId, successionReason },
            },
        }).catch((e: unknown) => console.error('[GuildSuccession] god notif failed:', e));

        const staffChannelId = guildConfig.lifecycleNotifyChannelId || guildConfig.systemNotifyChannelId;
        if (staffChannelId) {
            const channel = await client.channels.fetch(staffChannelId).catch(() => null);
            if (channel && channel.isTextBased() && 'send' in channel) {
                await channel.send({
                    embeds: [{
                        title: '🛡️ Succession Automatique de Propriété',
                        description: `L'ancien propriétaire a quitté Discord : la propriété de **${guildName}** a été transmise à **${newOwnerName}**.\n\n📋 Motif : ${successionReason === 'DISCORD_SERVER_OWNER_INHERITANCE' ? "Propriétaire légitime du serveur Discord" : "Membre actif le plus ancien"}`,
                        color: 0x3b82f6,
                        timestamp: new Date().toISOString(),
                        footer: { text: 'SigilOS • Fail-Safe Protection' },
                    }],
                }).catch((e: unknown) => console.error('[GuildSuccession] staff alert failed:', e));
            }
        }
        console.log(`[GuildSuccession] ✅ ${guildName} → ${newOwnerName} (${successionReason})`);
    } catch (e) {
        console.error('[GuildSuccession] succession on leave failed:', e);
    }
}

// ========================
// Event: Guild Update — transfert de propriété Discord
// ========================
/**
 * Le propriétaire d'un serveur Discord peut changer (transfert). Aucun autre chemin ne le
 * répercute : `GUILD_CREATE` ne repasse pas, et la succession (`maybeSuccessionOnLeave`) ne couvre
 * que le **départ** du propriétaire. Conséquence mesurée le 01/11/2026 : `GuildConfig.ownerId`
 * restait l'ancien propriétaire (ou `null`), et le plafond de guildes ne comptait plus la guilde
 * pour son vrai propriétaire.
 *
 * ⚠️ `GuildUpdate` est émis à **chaque** changement (nom, icône…) : on sort **sans requête** si le
 * propriétaire n'a pas bougé.
 */
client.on(Events.GuildUpdate, async (oldGuild, newGuild) => {
    if (oldGuild.ownerId === newGuild.ownerId) return;

    try {
        const config = await db.guildConfig.findUnique({
            where: { discordGuildId: newGuild.id },
            select: { id: true },
        });
        if (!config) return;

        await db.guildConfig.update({
            where: { id: config.id },
            data: { ownerId: newGuild.ownerId },
        });

        await db.auditLog.create({
            data: {
                guildId: config.id,
                actorUserId: 'SYSTEM',
                actorName: 'Bot SigilOS',
                action: 'GUILD_OWNER_CHANGED',
                targetType: 'GUILD',
                targetId: config.id,
                oldValue: { ownerId: oldGuild.ownerId },
                newValue: { ownerId: newGuild.ownerId },
                metadata: { discordGuildId: newGuild.id },
            },
        });

        console.log(`[Discord Bot] 👑 Propriétaire mis à jour pour ${newGuild.name}`);
    } catch (error) {
        // Jamais de snowflake dans le log : le nom du serveur suffit au diagnostic.
        console.error(`[Discord Bot] Échec de la mise à jour du propriétaire:`, error);
    }
});

// ========================
// Event: Guild Delete (Bot Removed)
// ========================
client.on(Events.GuildDelete, async (guild) => {
    console.log(`[Discord Bot] ➖ Guild removed: ${guild.name} (${guild.id})`);

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guild.id },
            select: { id: true, name: true },
        });

        if (!guildConfig) {
            console.log(`[Discord Bot] Guild ${guild.id} not in database, ignoring`);
            return;
        }

        // Soft-delete guild
        const scheduledDeletion = new Date();
        scheduledDeletion.setDate(scheduledDeletion.getDate() + 30); // 30 days grace

        await db.guildConfig.update({
            where: { id: guildConfig.id },
            data: {
                isActive: false,
                deletedAt: new Date(),
                deletionReason: 'BOT_REMOVED',
                scheduledDeletion,
            },
        });

        // Archive all profiles
        await db.userProfile.updateMany({
            where: { guildId: guildConfig.id },
            data: {
                status: 'ARCHIVED',
                archivedAt: new Date(),
                archiveReason: 'GUILD_DELETED',
                scheduledDeletion,
            },
        });

        // Log audit
        await db.auditLog.create({
            data: {
                guildId: guildConfig.id,
                actorUserId: 'SYSTEM',
                actorName: 'Bot SigilOS',
                action: 'WEBHOOK_GUILD_DELETE',
                targetType: 'GUILD',
                targetId: guildConfig.id,
                oldValue: { isActive: true },
                newValue: { isActive: false, deletionReason: 'BOT_REMOVED' },
                metadata: { discordGuildId: guild.id },
            },
        });

        console.log(`[Discord Bot] 🗑️ Soft-deleted guild: ${guildConfig.name}`);
    } catch (error) {
        console.error(`[Discord Bot] Error handling GUILD_DELETE:`, error);
    }
});

// ========================
// Event: Member Add (Reactivation)
// ========================
client.on(Events.GuildMemberAdd, async (member) => {
    const serverNickname = member.nickname || member.displayName || member.user.displayName || member.user.username;
    console.log(`[Discord Bot] 👤 Member joined: ${serverNickname} (${member.user.tag}) in ${member.guild.name}`);

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: member.guild.id },
            select: { id: true },
        });

        if (!guildConfig) return;

        // Lot 7 — l'activité de TOUS les membres existe, inscrit ou non ; elle démarre ici
        // et un retour efface le départ (`leftDiscordAt = null`).
        await trackMemberActivity(member.user.id, member.guild.id, {
            joined: true,
            displayName: serverNickname,
        });

        // Find user account
        const account = await db.account.findFirst({
            where: {
                provider: 'discord',
                providerAccountId: member.user.id,
            },
            select: { userId: true },
        });

        if (!account) return;

        // Find profile
        const profile = await db.userProfile.findUnique({
            where: {
                userId_guildId: {
                    userId: account.userId,
                    guildId: guildConfig.id,
                }
            }
        });

        // ONLY reactivate if ARCHIVED. Never touch BANNED.
        if (profile && profile.status === 'ARCHIVED') {
            await db.userProfile.update({
                where: { id: profile.id },
                data: {
                    status: 'ACTIVE',
                    archivedAt: null,
                    archiveReason: null,
                    scheduledDeletion: null, // Cancel any pending hard delete
                    discordNickname: member.nickname || member.user.username,
                },
            });

            // Log audit
            await db.auditLog.create({
                data: {
                    guildId: guildConfig.id,
                    actorUserId: 'SYSTEM',
                    actorName: 'Bot SigilOS',
                    action: 'WEBHOOK_MEMBER_ADD',
                    targetType: 'PROFILE',
                    targetId: member.user.id,
                    oldValue: { status: 'ARCHIVED' },
                    newValue: { status: 'ACTIVE' },
                    metadata: {
                        discordUserId: member.user.id,
                        username: member.user.tag,
                        serverNickname,
                        changeDetail: 'Arrivée sur le serveur Discord',
                        reason: 'Nouveau membre / Réintégration',
                    },
                },
            });

            console.log(`[Discord Bot] ✅ Reactivated profile for ${serverNickname} (${member.user.tag})`);
        }
    } catch (error) {
        console.error(`[Discord Bot] Error handling GUILD_MEMBER_ADD:`, error);
    }
});

// ========================
// Event: Member Remove
// ========================
client.on(Events.GuildMemberRemove, async (member) => {
    const serverNickname = member.nickname || member.displayName || member.user.displayName || member.user.username;
    console.log(`[Discord Bot] 👤 Member left: ${serverNickname} (${member.user.tag}) from ${member.guild.name}`);

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: member.guild.id },
            select: { id: true },
        });

        if (!guildConfig) return;

        // Lot 7 — le départ est posé pour **tous** les membres (même sans profil) :
        // c'est le point de départ de la purge à 365 jours.
        await trackMemberActivity(member.user.id, member.guild.id, {
            left: true,
            displayName: serverNickname,
        });

        // Fiche registre staff (membre jamais entré sur le dashboard) : elle ne doit pas
        // rester fantôme (alertes d'essai / roster) après un départ Discord — y compris
        // pour un membre sans compte SigilOS ou banni Discord (returns plus bas).
        await db.memberRegistryEntry.deleteMany({
            where: { guildId: guildConfig.id, discordId: member.user.id },
        }).catch(() => null);
        await db.memberRegistryComment.deleteMany({
            where: { guildId: guildConfig.id, discordId: member.user.id },
        }).catch(() => null);

        // Find user account (peut être absent : owner snowflake sans profil SigilOS)
        const account = await db.account.findFirst({
            where: {
                provider: 'discord',
                providerAccountId: member.user.id,
            },
            select: { userId: true },
        });

        // P0 — succession AVANT tout return : même sans profil, le partant peut
        // être l'owner stocké (snowflake d'onboarding). Vérification cheap.
        const liveOwner = await member.guild.fetchOwner().then(o => o.id).catch(() => member.guild.ownerId ?? null);
        const ownerCheck = await db.guildConfig.findUnique({
            where: { id: guildConfig.id },
            select: { ownerId: true },
        });
        if (ownerCheck?.ownerId && (ownerCheck.ownerId === member.user.id || (account && ownerCheck.ownerId === account.userId))) {
            await maybeSuccessionOnLeave(
                guildConfig.id,
                member.guild.name,
                member.guild.id,
                member.user.id,
                account?.userId ?? null,
                liveOwner,
            );
        }

        if (!account) return;

        // #1 validé : un ban direct émet aussi GuildMemberRemove → ne pas le
        // classer LEFT. Check best-effort de la ban-list (échec = on reste en LEFT,
        // GuildBanAdd + sync corrigeront en BANNED).
        let isBan = false;
        try {
            await member.guild.bans.fetch(member.user.id);
            isBan = true;
        } catch {
            isBan = false;
        }

        if (isBan) {
            const twelveMonths = new Date();
            twelveMonths.setFullYear(twelveMonths.getFullYear() + 1);
            await db.userProfile.updateMany({
                where: {
                    userId: account.userId,
                    guildId: guildConfig.id,
                    status: { in: ['ACTIVE', 'ARCHIVED'] },
                },
                data: {
                    status: 'BANNED',
                    archivedAt: new Date(),
                    archiveReason: 'BANNED',
                    scheduledDeletion: null,
                },
            });
            await db.guildMemberBan.upsert({
                where: { guildId_discordId: { guildId: guildConfig.id, discordId: member.user.id } },
                create: {
                    guildId: guildConfig.id,
                    discordId: member.user.id,
                    reason: 'Banni sur le serveur Discord',
                    bannedBy: 'SYSTEM',
                    bannedByName: 'Bot SigilOS',
                    memberName: serverNickname,
                },
                update: { reason: 'Banni sur le serveur Discord', liftedAt: null, liftedBy: null, liftedByName: null, memberName: serverNickname },
            }).catch(() => null);
            await db.auditLog.create({
                data: {
                    guildId: guildConfig.id,
                    actorUserId: 'SYSTEM',
                    actorName: 'Bot SigilOS',
                    action: 'WEBHOOK_MEMBER_REMOVE',
                    targetType: 'PROFILE',
                    targetId: member.user.id,
                    oldValue: {},
                    newValue: { status: 'BANNED', archiveReason: 'BANNED' },
                    metadata: { discordUserId: member.user.id, username: member.user.tag, serverNickname, changeDetail: 'Ban Discord détecté au départ', reason: 'Banni sur Discord' },
                },
            }).catch(() => null);
            console.log(`[Discord Bot] ✅ Banned profile for ${serverNickname} (${member.user.tag})`);
            return;
        }

        // Archive profile (#6 validé : 12 mois, aligné sur le sync — plus 30 jours)
        // ⚠️ La **fermeture du contenu publié** (posts DJ, runs Songes, événements du
        // calendrier) n'est pas faite ici : cette image n'a pas accès à `src/`. Elle est
        // assurée par la passe `closeOrphanContentForGuild`, branchée sur la synchro
        // (`/api/cron/sync-members`, ≤ 1 h) — lot B du 30/10/2026.
        const twelveMonthsFromNow = new Date();
        twelveMonthsFromNow.setFullYear(twelveMonthsFromNow.getFullYear() + 1);

        const result = await db.userProfile.updateMany({
            where: {
                userId: account.userId,
                guildId: guildConfig.id,
                status: 'ACTIVE',
            },
            data: {
                status: 'ARCHIVED',
                archivedAt: new Date(),
                archiveReason: 'LEFT',
                scheduledDeletion: twelveMonthsFromNow,
            },
        });

        if (result.count > 0) {
            // Exécutant réel : exclusion par un staff/bot, ou départ volontaire.
            // « lui-même » uniquement si le journal a bien été lu (checked).
            let kickEx: GuildExecutor | null = null;
            let kickAuditChecked = false;
            try {
                kickEx = await findGuildExecutor(member.guild, AuditLogEvent.MemberKick, member.user.id);
                kickAuditChecked = true;
            } catch {
                kickAuditChecked = false;
            }
            // Log audit
            await db.auditLog.create({
                data: {
                    guildId: guildConfig.id,
                    actorUserId: 'SYSTEM',
                    actorName: 'Bot SigilOS',
                    action: 'WEBHOOK_MEMBER_REMOVE',
                    targetType: 'PROFILE',
                    targetId: member.user.id,
                    oldValue: { status: 'ACTIVE' },
                    newValue: { status: 'ARCHIVED', archiveReason: 'LEFT' },
                    metadata: {
                        discordUserId: member.user.id,
                        username: member.user.tag,
                        serverNickname,
                        changeDetail: kickEx ? 'Retiré du serveur' : 'Départ du serveur Discord',
                        reason: kickEx ? 'Exclu du serveur' : 'A quitté le serveur',
                        ...(kickEx
                            ? executorMeta(kickEx, member.user.id)
                            : kickAuditChecked
                              ? { executorId: member.user.id, executorIsSelf: true as const }
                              : {}),
                    },
                },
            });

            // 🔔 Lifecycle notification — embed dans le canal configuré par l'admin
            try {
                const guildFull = await db.guildConfig.findUnique({
                    where: { id: guildConfig.id },
                    select: { lifecycleNotifyChannelId: true, name: true }
                });

                if (guildFull?.lifecycleNotifyChannelId) {
                    const channel = await client.channels.fetch(guildFull.lifecycleNotifyChannelId).catch(() => null);
                    if (channel && channel.isTextBased() && 'send' in channel) {
                        const displayName = serverNickname;
                        await channel.send({
                            embeds: [{
                                title: '📤 Membre Parti (Discord)',
                                description: `Le membre **${displayName}** a quitté le serveur Discord.`,
                                color: 0xf59e0b, // Amber
                                fields: [
                                    { name: 'Nom Discord', value: `@${member.nickname || member.user.displayName || member.user.username}`, inline: true },
                                    { name: 'Nouveau Statut', value: '**Archivé**', inline: true },
                                    { name: 'Action effectuée par', value: '🤖 SigilOS (automatique)', inline: false },
                                    { name: 'Rétention des données', value: 'Profil archivé 12 mois', inline: false },
                                    { name: 'Guilde', value: guildFull.name || member.guild.name, inline: false },
                                ],
                                thumbnail: { url: member.user.displayAvatarURL({ size: 128 }) },
                                footer: { text: `SigilOS · Lifecycle · ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}` },
                                timestamp: new Date().toISOString(),
                            }]
                        });
                    }
                }
            } catch (notifErr) {
                console.error('[Discord Bot] Failed to send lifecycle notification:', notifErr);
            }

            console.log(`[Discord Bot] ✅ Archived profile for ${serverNickname} (${member.user.tag})`);
        }
    } catch (error) {
        console.error(`[Discord Bot] Error handling GUILD_MEMBER_REMOVE:`, error);
    }
});

// ========================
// Event: Guild Ban Add (#1 validé — ban manuel ou via bot tiers,
// y compris APRÈS un départ : promotion ACTIVE/ARCHIVED → BANNED)
// ========================
client.on(Events.GuildBanAdd, async (ban) => {
    const bannedUser = ban.user;
    console.log(`[Discord Bot] 🔨 Ban: ${bannedUser.tag} (${bannedUser.id}) from ${ban.guild.name}`);

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: ban.guild.id },
            select: { id: true },
        });
        if (!guildConfig) return;

        const account = await db.account.findFirst({
            where: { provider: 'discord', providerAccountId: bannedUser.id },
            select: { userId: true },
        });
        if (!account) return;

        const result = await db.userProfile.updateMany({
            where: {
                userId: account.userId,
                guildId: guildConfig.id,
                status: { in: ['ACTIVE', 'ARCHIVED'] },
            },
            data: {
                status: 'BANNED',
                archivedAt: new Date(),
                archiveReason: 'BANNED',
                scheduledDeletion: null,
            },
        });

        if (result.count > 0) {
            // Exécutant réel du ban (staff, ou bot tiers).
            const banEx = await findGuildExecutor(ban.guild, AuditLogEvent.MemberBanAdd, bannedUser.id).catch(() => null);
            await db.guildMemberBan.upsert({
                where: { guildId_discordId: { guildId: guildConfig.id, discordId: bannedUser.id } },
                create: {
                    guildId: guildConfig.id,
                    discordId: bannedUser.id,
                    reason: ban.reason ?? 'Banni sur le serveur Discord',
                    bannedBy: 'SYSTEM',
                    bannedByName: 'Bot SigilOS',
                    memberName: (bannedUser as { username?: string }).username ?? null,
                },
                update: { reason: ban.reason ?? 'Banni sur le serveur Discord', liftedAt: null, liftedBy: null, liftedByName: null },
            }).catch(() => null);

            await db.auditLog.create({
                data: {
                    guildId: guildConfig.id,
                    actorUserId: 'SYSTEM',
                    actorName: 'Bot SigilOS',
                    action: 'WEBHOOK_MEMBER_REMOVE',
                    targetType: 'PROFILE',
                    targetId: bannedUser.id,
                    oldValue: {},
                    newValue: { status: 'BANNED', archiveReason: 'BANNED' },
                    metadata: {
                        discordUserId: bannedUser.id,
                        username: bannedUser.tag,
                        changeDetail: 'Banni sur le serveur Discord',
                        reason: ban.reason ?? 'Banni sur Discord',
                        ...executorMeta(banEx, bannedUser.id),
                    },
                },
            }).catch(() => null);

            console.log(`[Discord Bot] ✅ Banned profile for ${bannedUser.tag} (GuildBanAdd)`);
        }
    } catch (error) {
        console.error(`[Discord Bot] Error handling GUILD_BAN_ADD:`, error);
    }
});

// ========================
// Event: Guild Ban Remove (déban Discord → ACTIVE direct, sans étape staff.
// Si le mec est déjà de retour sur le serveur : ACTIVE immédiat.
// Sinon (cas normal : unban ne ré-invite pas) : ARCHIVED/LEFT auto-réactivable,
// donc dès qu'il rejoint via invite, GuildMemberAdd le passe ACTIVE sans staff)
// ========================
client.on(Events.GuildBanRemove, async (ban) => {
    const unbannedUser = ban.user;
    console.log(`[Discord Bot] 🔓 Unban: ${unbannedUser.tag} (${unbannedUser.id}) from ${ban.guild.name}`);

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: ban.guild.id },
            select: { id: true },
        });
        if (!guildConfig) return;

        const account = await db.account.findFirst({
            where: { provider: 'discord', providerAccountId: unbannedUser.id },
            select: { userId: true },
        });
        if (!account) return;

        // De retour sur le serveur ? (edge : unban + réinvite ultra rapide)
        const isBack = await ban.guild.members.fetch(unbannedUser.id).then(() => true).catch(() => false);

        const result = isBack
            ? await db.userProfile.updateMany({
                where: { userId: account.userId, guildId: guildConfig.id, status: 'BANNED' },
                data: { status: 'ACTIVE', archivedAt: null, archiveReason: null, scheduledDeletion: null },
            })
            : await db.userProfile.updateMany({
                where: { userId: account.userId, guildId: guildConfig.id, status: 'BANNED' },
                data: (() => {
                    const twelveMonths = new Date();
                    twelveMonths.setFullYear(twelveMonths.getFullYear() + 1);
                    return { status: 'ARCHIVED', archivedAt: new Date(), archiveReason: 'LEFT', scheduledDeletion: twelveMonths };
                })(),
            });

        if (result.count > 0) {
            // Exécutant réel du déban (staff, ou bot tiers).
            const unbanEx = await findGuildExecutor(ban.guild, AuditLogEvent.MemberBanRemove, unbannedUser.id).catch(() => null);
            await db.guildMemberBan.updateMany({
                where: { guildId: guildConfig.id, discordId: unbannedUser.id, liftedAt: null },
                data: { liftedAt: new Date(), liftedBy: 'SYSTEM', liftedByName: 'Bot SigilOS' },
            }).catch(() => null);

            await db.auditLog.create({
                data: {
                    guildId: guildConfig.id,
                    actorUserId: 'SYSTEM',
                    actorName: 'Bot SigilOS',
                    action: 'WEBHOOK_MEMBER_REMOVE',
                    targetType: 'PROFILE',
                    targetId: unbannedUser.id,
                    oldValue: { status: 'BANNED' },
                    newValue: isBack ? { status: 'ACTIVE' } : { status: 'ARCHIVED', archiveReason: 'LEFT' },
                    metadata: { discordUserId: unbannedUser.id, username: unbannedUser.tag, changeDetail: isBack ? 'De retour sur le serveur après son déban' : 'Débanni sur Discord — réactivé dès son retour sur le serveur', reason: 'Débanni sur Discord', ...executorMeta(unbanEx, unbannedUser.id) },
                },
            }).catch(() => null);

            console.log(`[Discord Bot] ✅ Unbanned profile for ${unbannedUser.tag} (→ ${isBack ? 'ACTIVE' : 'ARCHIVED auto'})`);
        }
    } catch (error) {
        console.error(`[Discord Bot] Error handling GUILD_BAN_REMOVE:`, error);
    }
});

// ========================
// Event: Member Update (Nicknames & Roles)
// ========================
/**
 * 🏷️ **Renommage temps réel** des salons de tickets du membre qui vient de changer de
 * pseudo (surnom serveur **ou** nom d'utilisateur).
 *
 * Ne touche qu'aux tickets **ouverts** ; le nom est recalculé par remplacement du slug
 * de l'ancien pseudo dans le nom **actuel** (`renameTicketChannelName`), donc :
 *  - `ticket-0044-retro-slide` → `ticket-0044-baboba` ;
 *  - `ticket-0044` (motif sans `{user}`) → **inchangé** ;
 *  - un nom retouché à la main sans l'ancien pseudo → **inchangé**.
 *
 * Le cron `sync-members` reste le filet de sécurité (bot hors-ligne au moment du changement).
 */
async function syncTicketChannelNames(oldMember: any, newMember: any) {
    const oldDisplayName = oldMember.nickname || oldMember.displayName || oldMember.user.username;
    const newDisplayName = newMember.nickname || newMember.displayName || newMember.user.username;
    if (!oldDisplayName || !newDisplayName || oldDisplayName === newDisplayName) return;

    const tickets = await db.ticketRecord.findMany({
        where: {
            discordGuildId: newMember.guild.id,
            creatorDiscordId: newMember.id,
            status: 'OPEN',
            discordChannelId: { not: null },
        },
        select: { id: true, ticketNumber: true, discordChannelId: true, creatorDiscordName: true },
    }).catch(() => []);

    for (const ticket of tickets) {
        if (!ticket.discordChannelId) continue;

        let renameFailed = false;
        try {
            const channel: any = newMember.guild.channels.cache.get(ticket.discordChannelId)
                || (await newMember.guild.channels.fetch(ticket.discordChannelId).catch(() => null));
            if (!channel || typeof channel.setName !== 'function') {
                // Salon introuvable ou illisible : on garde l'ancien nom mémorisé pour que
                // le cron `sync-members` retente (ne pas perdre le renommage).
                renameFailed = true;
            } else {
                // Remplacement « sur place » : le pseudo actuel du salon est normalement
                // `oldDisplayName`, mais un événement manqué (bot hors-ligne, changements
                // en rafale) peut laisser un pseudo plus ancien — on retombe alors sur le
                // nom mémorisé en base, qui est la dernière valeur connue du salon.
                let nextName = renameTicketChannelName(channel.name, oldDisplayName, newDisplayName);
                if (!nextName && ticket.creatorDiscordName && ticket.creatorDiscordName !== oldDisplayName) {
                    nextName = renameTicketChannelName(channel.name, ticket.creatorDiscordName, newDisplayName);
                }
                if (nextName) {
                    await channel.setName(nextName, 'SigilOS · pseudo Discord du demandeur mis à jour');
                    console.log(`[Discord Bot] 🏷️ Ticket #${ticket.ticketNumber} renommé → ${nextName}`);
                }
            }
        } catch (error) {
            renameFailed = true;
            console.error(`[Discord Bot] Ticket rename failed for #${ticket.ticketNumber}:`, error);
        }

        // On n'avance le nom mémorisé qu'une fois le salon à jour (ou quand aucun
        // renommage n'était à faire) : un échec Discord reste ainsi rattrapable.
        if (renameFailed) continue;
        if (ticket.creatorDiscordName !== newDisplayName) {
            await db.ticketRecord
                .update({ where: { id: ticket.id }, data: { creatorDiscordName: newDisplayName } })
                .catch(() => null);
        }
    }
}

/**
 * 🏷️ File d'attente **par membre** : deux changements de pseudo rapprochés sont traités
 * l'un après l'autre (chacun relit le nom du salon après le précédent), sinon le second
 * peut calculer sur l'ancien nom et laisser le salon bloqué sur un pseudo intermédiaire.
 */
const ticketRenameChains = new Map<string, Promise<void>>();

function scheduleTicketChannelNameSync(oldMember: any, newMember: any): Promise<void> {
    const key = `${newMember.guild.id}:${newMember.id}`;
    const previous = ticketRenameChains.get(key) ?? Promise.resolve();
    const next = previous
        .then(() => syncTicketChannelNames(oldMember, newMember))
        .catch((error) => console.error('[Discord Bot] Ticket rename chain failed:', error))
        .finally(() => {
            if (ticketRenameChains.get(key) === next) ticketRenameChains.delete(key);
        });
    ticketRenameChains.set(key, next);
    return next;
}


client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    // 🐛 Faux événements (mesure du 31/10/2026, beta 20:36) : quand le membre n'est **pas dans
    // le cache** (bot redémarré, cache partiel), discord.js émet un `oldMember` **partiel** qui
    // ne porte que `@everyone`. Tous les rôles paraissent alors « ajoutés » (`+GARDIENS, +MEMBRES,
    // …`) et `oldMember.nickname` retombe sur le nom d'utilisateur ⇒ un « changement de surnom »
    // vieux de plusieurs semaines réapparaît à l'heure du redémarrage. On ne peut pas diffuser ce
    // qu'on n'a pas vu : on ignore l'événement et on laisse le prochain changement réel l'écrire.
    if ((oldMember as { partial?: boolean }).partial === true) return;

    const oldNick = oldMember.nickname || oldMember.displayName;
    const newNick = newMember.nickname || newMember.displayName;
    const nickChanged = oldMember.nickname !== newMember.nickname;
    // Un changement de **nom d'utilisateur** (sans surnom serveur) ne levait aucun traitement :
    // ni le cache du profil ni le salon du ticket ne suivaient.
    const usernameChanged = oldMember.user.username !== newMember.user.username;

    const addedRoles = newMember.roles.cache.filter(r => !oldMember.roles.cache.has(r.id) && r.id !== newMember.guild.id);
    const removedRoles = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id) && r.id !== newMember.guild.id);
    const rolesChanged = addedRoles.size > 0 || removedRoles.size > 0;

    // Ceinture et bretelles : un « ajout » qui couvre **tous** les rôles alors que l'ancien
    // membre n'en portait aucun est un cache froid, pas une promotion. On n'écrit rien.
    const coldCache = rolesChanged
        && removedRoles.size === 0
        && oldMember.roles.cache.size <= 1
        && addedRoles.size === newMember.roles.cache.size - 1;
    if (coldCache) return;

    if (!nickChanged && !usernameChanged && !rolesChanged) return;

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: newMember.guild.id },
            select: { id: true },
        });

        if (!guildConfig) return;

        // Si le surnom a changé, mettre à jour le cache UserProfile
        if (nickChanged || usernameChanged) {
            console.log(`[Discord Bot] ✏️ Nickname changed: ${newMember.user.tag} (${oldNick} -> ${newNick})`);

            await db.userProfile.updateMany({                where: {
                    user: {
                        accounts: {
                            some: {
                                provider: 'discord',
                                providerAccountId: newMember.user.id
                            }
                        }
                    },
                    guildId: guildConfig.id
                },
                data: { discordNickname: newMember.nickname || newMember.user.username }
            });

            // Log audit
            const nickEx = await findGuildExecutor(newMember.guild, AuditLogEvent.MemberUpdate, newMember.user.id).catch(() => null);
            await db.auditLog.create({
                data: {
                    guildId: guildConfig.id,
                    actorUserId: 'SYSTEM',
                    actorName: 'Bot SigilOS',
                    action: 'WEBHOOK_MEMBER_UPDATE',
                    targetType: 'PROFILE',
                    targetId: newMember.user.id,
                    oldValue: { nickname: oldMember.nickname || null },
                    newValue: { nickname: newMember.nickname || null },
                    metadata: {
                        discordUserId: newMember.user.id,
                        type: 'NICKNAME_CHANGE',
                        username: newMember.user.tag,
                        serverNickname: newNick,
                        oldServerNickname: oldNick,
                        changeDetail: `Surnom serveur : "${oldNick}" ➔ "${newNick}"`,
                        reason: 'Modification de surnom sur le serveur Discord',
                        ...executorMeta(nickEx, newMember.user.id),
                    },
                },
            });

            // 🏷️ **Temps réel** : le salon du ticket suit le pseudo (remplacement « sur place »,
            // donc un nom sans le pseudo ou personnalisé par le staff n'est pas touché).
            await scheduleTicketChannelNameSync(oldMember, newMember);
        }

        // Si les rôles ont changé, logguer la modification de rôles Discord
        if (rolesChanged) {
            const addedNames = addedRoles.map(r => r.name);
            const removedNames = removedRoles.map(r => r.name);
            const parts: string[] = [];
            if (addedNames.length > 0) parts.push(`+${addedNames.join(', +')}`);
            if (removedNames.length > 0) parts.push(`-${removedNames.join(', -')}`);
            const changeDetail = `Rôles Discord : ${parts.join(' | ')}`;

            console.log(`[Discord Bot] 🛡️ Roles changed for ${newNick} (${newMember.user.tag}): ${changeDetail}`);

            // Miroir immédiat du rôle principal dans UserProfile (ladder, profil, kamas,
            // guildaton lisent ces champs en base) : sans ça, un changement de rôle restait
            // figé jusqu'à une resynchro manuelle.
            const topRole = newMember.roles.cache
                .filter((role) => role.id !== newMember.guild.id)
                .sort((a, b) => b.position - a.position)
                .first();
            await db.userProfile.updateMany({
                where: {
                    guildId: guildConfig.id,
                    user: {
                        accounts: {
                            some: {
                                provider: 'discord',
                                providerAccountId: newMember.user.id,
                            },
                        },
                    },
                },
                data: {
                    discordRoleName: topRole?.name ?? null,
                    discordRoleColor: topRole?.color ?? null,
                },
            });

            const rolesEx = await findGuildExecutor(newMember.guild, AuditLogEvent.MemberRoleUpdate, newMember.user.id).catch(() => null);
            await db.auditLog.create({
                data: {
                    guildId: guildConfig.id,
                    actorUserId: 'SYSTEM',
                    actorName: 'Bot SigilOS',
                    action: 'WEBHOOK_MEMBER_UPDATE',
                    targetType: 'PROFILE',
                    targetId: newMember.user.id,
                    oldValue: { roles: oldMember.roles.cache.filter(r => r.id !== newMember.guild.id).map(r => r.name) },
                    newValue: { roles: newMember.roles.cache.filter(r => r.id !== newMember.guild.id).map(r => r.name) },
                    metadata: {
                        discordUserId: newMember.user.id,
                        type: 'ROLES_CHANGE',
                        username: newMember.user.tag,
                        serverNickname: newNick,
                        changeDetail,
                        reason: 'Attribution ou retrait de rôles Discord',
                        ...executorMeta(rolesEx, newMember.user.id),
                    },
                },
            });
        }
    } catch (error) {
        console.error(`[Discord Bot] Error handling GUILD_MEMBER_UPDATE:`, error);
    }
});


// Cache for voice and stream sessions: `${guildId}:${userId}` -> startTime
const voiceSessions = new Map<string, number>();
const streamSessions = new Map<string, number>();

async function flushVoiceSession(
    guildId: string,
    userId: string,
    now: number,
    finalize: boolean,
    reason: string,
) {
    const key = voiceSessionKey(guildId, userId);
    const startTime = voiceSessions.get(key);
    if (!startTime) return;
    const slice = splitVoiceSecondsForFlush(startTime, now, finalize);
    if (finalize) voiceSessions.delete(key);
    else if (slice.seconds > 0) voiceSessions.set(key, slice.nextStartMs);
    if (slice.seconds <= 0) return;

    const activityAt = new Date(now);
    if (slice.minutes > 0) {
        await updateDiscordActivity(userId, guildId, {
            lastDiscordVoiceAt: activityAt,
            discordVoiceTimeWeekly: { increment: slice.minutes },
            discordVoiceTimeMonthly: { increment: slice.minutes },
            discordVoiceTimeTotal: { increment: slice.minutes },
        }, `${reason} (${slice.minutes}m)`);
    }
    await trackMemberActivity(userId, guildId, {
        voiceStarted: true,
        voiceSeconds: slice.seconds,
    });
}

async function flushStreamSession(guildId: string, userId: string, now: number, finalize: boolean) {
    const key = voiceSessionKey(guildId, userId);
    const streamStart = streamSessions.get(key);
    if (!streamStart) return;
    const slice = splitVoiceSecondsForFlush(streamStart, now, finalize);
    if (finalize) streamSessions.delete(key);
    else if (slice.minutes > 0) streamSessions.set(key, slice.nextStartMs);
    if (slice.minutes <= 0) return;

    await updateDiscordActivity(userId, guildId, {
        discordVoiceStreamTimeWeekly: { increment: slice.minutes },
        discordVoiceStreamTimeMonthly: { increment: slice.minutes },
        discordVoiceStreamTimeTotal: { increment: slice.minutes },
    }, `Stream Session (${slice.minutes}m)`);
}

async function flushActiveVoiceSessions(finalize: boolean) {
    const now = Date.now();
    const voiceKeys = [...voiceSessions.keys()];
    for (const key of voiceKeys) {
        const sep = key.indexOf(":");
        if (sep <= 0) continue;
        const guildId = key.slice(0, sep);
        const userId = key.slice(sep + 1);
        await flushVoiceSession(guildId, userId, now, finalize, finalize ? 'Voice Shutdown' : 'Voice Heartbeat');
    }
    const streamKeys = [...streamSessions.keys()];
    for (const key of streamKeys) {
        const sep = key.indexOf(":");
        if (sep <= 0) continue;
        const guildId = key.slice(0, sep);
        const userId = key.slice(sep + 1);
        await flushStreamSession(guildId, userId, now, finalize);
    }
}

// Sauvegarde périodique (5 min) : évite de perdre des heures en cas de redémarrage/crash
// et garde `lastVoiceAt` à jour pendant les longues sessions.
const VOICE_HEARTBEAT_MS = 5 * 60_000;
setInterval(() => {
    void flushActiveVoiceSessions(false).catch((error) => {
        console.error("[Discord Bot] Voice heartbeat flush failed:", error);
    });
}, VOICE_HEARTBEAT_MS).unref();

// ========================
// Lot 7 — activité de TOUS les membres (pas seulement ceux qui ont un profil).
// `UserProfile.discordVoice*/discordMessage*` ne voit que les inscrits au dashboard :
// un membre non inscrit pesait 0 dans le vocal. Cette table (guildId, discordId) est la
// maison commune de l'activité, `leftDiscordAt` compris. Aucun contenu de message.
// ========================
const internalGuildIdCache = new Map<string, string | null>();

async function resolveInternalGuildId(discordGuildId: string): Promise<string | null> {
    if (internalGuildIdCache.has(discordGuildId)) return internalGuildIdCache.get(discordGuildId) ?? null;
    const guild = await db.guildConfig.findUnique({
        where: { discordGuildId },
        select: { id: true },
    }).catch(() => null);
    internalGuildIdCache.set(discordGuildId, guild?.id ?? null);
    return guild?.id ?? null;
}

type MemberActivityPatch = {
    displayName?: string | null;
    message?: boolean;
    /** Durée de vocal écoulée, en **secondes** (jamais négative). */
    voiceSeconds?: number;
    voiceStarted?: boolean;
    joined?: boolean;
    left?: boolean;
};

async function trackMemberActivity(discordId: string, discordGuildId: string, patch: MemberActivityPatch) {
    try {
        const guildId = await resolveInternalGuildId(discordGuildId);
        if (!guildId) return;
        const now = new Date();
        const seconds = patch.voiceSeconds && patch.voiceSeconds > 0 ? Math.round(patch.voiceSeconds) : 0;

        await db.discordMemberActivity.upsert({
            where: { guildId_discordId: { guildId, discordId } },
            create: {
                guildId,
                discordId,
                displayName: patch.displayName ?? null,
                lastMessageAt: patch.message ? now : null,
                lastVoiceAt: patch.voiceStarted ? now : null,
                messagesTotal: patch.message ? 1 : 0,
                voiceSecondsTotal: seconds,
                leftDiscordAt: patch.left ? now : null,
            },
            update: {
                lastSeenAt: now,
                ...(patch.displayName ? { displayName: patch.displayName } : {}),
                ...(patch.message ? { lastMessageAt: now, messagesTotal: { increment: 1 } } : {}),
                ...(patch.voiceStarted ? { lastVoiceAt: now } : {}),
                ...(seconds > 0 ? { voiceSecondsTotal: { increment: seconds } } : {}),
                ...(patch.joined ? { leftDiscordAt: null } : {}),
                ...(patch.left ? { leftDiscordAt: now } : {}),
            },
        });
    } catch (e) {
        // Jamais bloquant pour l'événement Discord : on le dit, on continue.
        console.error("[Discord Bot] Member activity not tracked:", e);
    }
}

// Helper to update DB by Discord ID with better performance and logging
async function updateDiscordActivity(discordId: string, guildId: string | null, data: any, activityType: string) {
    try {
        const guildFilter = guildId ? { guild: { discordGuildId: guildId } } : {};
        
        // I-03: Replace the previous "findMany + loop of updates" with a single
        // updateMany. Reduces N+1 DB round-trips on high-frequency events
        // (messages, reactions, voice state) to a single query.
        const result = await db.userProfile.updateMany({
            where: {
                user: {
                    accounts: {
                        some: {
                            provider: "discord",
                            providerAccountId: discordId
                        }
                    }
                },
                ...guildFilter
            },
            data
        });

        if (result.count > 0) {
            console.log(`[Discord Bot] ${activityType} tracked (${result.count} profile(s))`);
        } else {
            // ⚠️ Aucun profil trouvé : le matching repose sur user.accounts (table Account d'Auth.js).
            // Un membre qui ne s'est JAMAIS connecté au Dashboard n'a aucun compte lié → count=0.
            // On le loggue pour ne plus échouer en silence (diagnostic du Ladder Discord).
            console.warn(`[Discord Bot] ⚠️ ${activityType} NOT tracked — aucun UserProfile correspondant (user.accounts vide ? membre jamais connecté au Dashboard ?)`);
        }
    } catch (e) {
        console.error("[Discord Bot] Error updating activity:", e);
    }
}

// 1. TRACK MESSAGES
client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot || !message.guild) return;

    // AUD-08 (13/11/2026) : plus de lecture du contenu — le Ladder classe sur le
    // nombre de messages. `message.content` n'est plus touché, l'intent
    // MessageContent peut être désactivé côté portail Discord.
    const isReply = message.reference && message.reference.messageId ? 1 : 0;

    const incrementData: any = {
        discordMessageCountWeekly: { increment: 1 },
        discordMessageCountMonthly: { increment: 1 },
        discordMessageCountTotal: { increment: 1 }
    };

    if (isReply) {
        incrementData.discordRepliesWeekly = { increment: 1 };
        incrementData.discordRepliesMonthly = { increment: 1 };
        incrementData.discordRepliesTotal = { increment: 1 };
    }

    await updateDiscordActivity(message.author.id, message.guild.id, {
        lastDiscordMessageAt: new Date(),
        ...incrementData
    }, 'Message');

    // Lot 7 — même fait, **autre étagère** : l'activité existe aussi pour un membre sans
    // profil dashboard (aucun contenu de message n'est stocké, seulement le compteur).
    await trackMemberActivity(message.author.id, message.guild.id, {
        displayName: message.member?.nickname || message.author.globalName || message.author.username,
        message: true,
    });

    // 1bis. DÉTECTION D'ACTIVITÉ SUR LES POSTS DJ/QUÊTES & SONGES
    // Si des membres discutent dans le salon ou thread lié à un post, on actualise
    // updatedAt pour éviter les faux rappels d'inactivité (J+7) du CRON.
    try {
        const channelId = message.channelId;
        const now = new Date();

        // Si le salon est un thread, le channelId peut être le thread ou son parent
        const isThread = message.channel.isThread?.() || false;
        const parentId = isThread ? (message.channel as any).parentId : null;
        const candidateChannelIds = [channelId, parentId].filter(Boolean) as string[];

        // A. Posts Donjon / Quête
        const openDjPosts = await db.djSearchPost.findMany({
            where: {
                discordChannelId: { in: candidateChannelIds },
                status: { in: ["OPEN", "FULL"] }
            },
            select: { id: true, dungeonsJson: true }
        });

        if (openDjPosts.length > 0) {
            for (const p of openDjPosts) {
                const currentJson = (p.dungeonsJson && typeof p.dungeonsJson === "object") ? p.dungeonsJson : {};
                await db.djSearchPost.update({
                    where: { id: p.id },
                    data: {
                        updatedAt: now,
                        lastReminderAt: null,
                        dungeonsJson: {
                            ...(Array.isArray(p.dungeonsJson) ? { _items: p.dungeonsJson } : currentJson),
                            _autoReminderCount: 0 // Réinitialise les rappels si les membres discutent
                        }
                    }
                });
            }
            console.log(`[Discord Bot] 💬 Activité détectée sur ${openDjPosts.length} post(s) DJ/Quête (salon ${channelId}) — updatedAt actualisé.`);
        }

        // B. Runs Songes
        const activeRuns = await db.dreamRun.findMany({
            where: {
                discordChannelId: { in: candidateChannelIds },
                status: { in: ["RECRUITING", "IN_PROGRESS"] }
            },
            select: { id: true }
        });

        if (activeRuns.length > 0) {
            for (const r of activeRuns) {
                await db.dreamRun.update({
                    where: { id: r.id },
                    data: {
                        updatedAt: now,
                        lastReminderAt: null
                    }
                });
                // Nettoyer les rappels passés car il y a eu de l'activité
                await (db as any).dreamRunReminder.deleteMany({
                    where: { runId: r.id }
                }).catch(() => {});
            }
            console.log(`[Discord Bot] 💬 Activité détectée sur ${activeRuns.length} run(s) Songes (salon ${channelId}) — updatedAt actualisé.`);
        }
    } catch (actErr) {
        console.error('[Discord Bot] Erreur détection activité salon post:', actErr);
    }
});

// 2. TRACK VOICE SESSIONS
client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
    const isBot = Boolean(newState.member?.user.bot || oldState.member?.user.bot);
    if (isBot) return;

    const userId = newState.id;
    const guildId = newState.guild.id;
    const afkChannelId = newState.guild.afkChannelId;
    const now = Date.now();
    const key = voiceSessionKey(guildId, userId);

    const wasEligible = isEligibleForVoiceTracking({
        isBot,
        channelId: oldState.channelId,
        afkChannelId,
        selfDeaf: Boolean(oldState.selfDeaf),
        serverDeaf: Boolean(oldState.serverDeaf),
    });
    const isEligible = isEligibleForVoiceTracking({
        isBot,
        channelId: newState.channelId,
        afkChannelId,
        selfDeaf: Boolean(newState.selfDeaf),
        serverDeaf: Boolean(newState.serverDeaf),
    });

    // --- STREAM TIME TRACKING ---
    const wasStreaming = Boolean(oldState.streaming) && wasEligible;
    const isStreaming = Boolean(newState.streaming) && isEligible;

    if (!wasStreaming && isStreaming) {
        streamSessions.set(key, now);
        console.log(`[Discord Bot] 📺 Stream started by ${newState.member?.user.tag}`);
    } else if (wasStreaming && !isStreaming) {
        await flushStreamSession(guildId, userId, now, true);
    }

    // --- VOICE TIME TRACKING ---
    const switchedChannel = oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId;

    if (!wasEligible && isEligible) {
        voiceSessions.set(key, now);
        await updateDiscordActivity(userId, guildId, { lastDiscordVoiceAt: new Date(now) }, 'Voice Start');
        await trackMemberActivity(userId, guildId, {
            displayName: newState.member?.nickname || newState.member?.user.globalName || newState.member?.user.username,
            voiceStarted: true,
        });
    } else if (wasEligible && !isEligible) {
        await flushVoiceSession(guildId, userId, now, true, 'Voice Session');
    } else if (wasEligible && isEligible && switchedChannel) {
        await flushVoiceSession(guildId, userId, now, true, 'Voice Switch');
        voiceSessions.set(key, now);
        await trackMemberActivity(userId, guildId, {
            displayName: newState.member?.nickname || newState.member?.user.globalName || newState.member?.user.username,
            voiceStarted: true,
        });
    }
});

// 3. TRACK REACTIONS
client.on(Events.MessageReactionAdd, async (reaction, user) => {
    if (reaction.message.guild) {
        if (reaction.partial) {
            try {
                await reaction.fetch();
            } catch (error) {
                console.error('[Discord Bot] Failed to fetch partial reaction:', error);
            }
        }

        // 1. Update last reaction date for the sender (profils ET hors-dashboard).
        if (!user.bot) {
            await updateDiscordActivity(user.id, reaction.message.guild.id, { 
                lastDiscordReactionAt: new Date() 
            }, 'Reaction Sent');
            await trackMemberActivity(user.id, reaction.message.guild.id, {
                displayName: (user as { globalName?: string | null }).globalName || user.username,
            });
        }

        // 2. Increment reactions received for the message author
        const author = reaction.message.author;
        if (author && !author.bot && author.id !== user.id) { // Only count if not reacting to own message
            await updateDiscordActivity(author.id, reaction.message.guild.id, {
                discordReactionsReceivedWeekly: { increment: 1 },
                discordReactionsReceivedMonthly: { increment: 1 },
                discordReactionsReceivedTotal: { increment: 1 }
            }, 'Reaction Received');
        }
    }
});

// (F-24) TYPING TRACKING REMOVED — GuildMessageTyping intent revoked (least privilege).

// 5. PERIODIC RESET - Every Tuesday 07:00 (Weekly) & 1st of Month (Monthly)
let lastResetWeek = -1;
let lastResetMonth = -1;

// On startup, if we are already past the reset time for the current week/month,
// set to current to prevent a reset loop on every restart.
const startupNow = new Date();
if (startupNow.getDay() === 2 && startupNow.getHours() >= 7) {
    lastResetWeek = getWeekNumber(startupNow);
}
lastResetMonth = startupNow.getMonth();

setInterval(async () => {
    const now = new Date();
    
    // Weekly Reset (Tuesdays)
    const currentWeek = getWeekNumber(now);
    if (now.getDay() === 2 && now.getHours() >= 7 && lastResetWeek !== currentWeek) {
        lastResetWeek = currentWeek;
        console.log("[Discord Bot] Weekly Reset of Discord stats starting...");
        try {
            // 🔒 Guild isolation (multi-tenant / docs/RULES.md) : on ne reset QUE les guildes
            // du bot (client.guilds.cache), jamais toutes les guildes de la base.
            const guildIds = client.guilds.cache.map(g => g.id);
            // I-10: Scope the reset to this bot's ACTIVE guilds only to avoid a
            // massive UPDATE locking the whole table when profiles grow.
            await db.userProfile.updateMany({
                where: { status: "ACTIVE", guild: { discordGuildId: { in: guildIds } } },
                data: {
                    discordVoiceTimeWeekly: 0,
                    discordMessageCountWeekly: 0,
                    discordReactionsReceivedWeekly: 0,
                    discordVoiceStreamTimeWeekly: 0,
                    discordRepliesWeekly: 0
                }
            });
            console.log(`[Discord Bot] Weekly Reset of Discord stats completed (${client.guilds.cache.size} guildes).`);
        } catch (e) {
            console.error(`[Discord Bot] Failed to reset Weekly Discord stats:`, e);
        }
    }

    // Monthly Reset (1st of Month)
    const currentMonth = now.getMonth();
    if (now.getDate() === 1 && now.getHours() >= 0 && lastResetMonth !== currentMonth) {
        lastResetMonth = currentMonth;
        console.log("[Discord Bot] Monthly Reset of Discord stats starting...");
        try {
            // 🔒 Guild isolation (multi-tenant / docs/RULES.md) : on ne reset QUE les guildes du bot.
            const guildIds = client.guilds.cache.map(g => g.id);
            // I-10: Scope the reset to this bot's ACTIVE guilds only.
            await db.userProfile.updateMany({
                where: { status: "ACTIVE", guild: { discordGuildId: { in: guildIds } } },
                data: {
                    discordVoiceTimeMonthly: 0,
                    discordMessageCountMonthly: 0,
                    discordReactionsReceivedMonthly: 0,
                    discordVoiceStreamTimeMonthly: 0,
                    discordRepliesMonthly: 0
                }
            });
            console.log(`[Discord Bot] Monthly Reset of Discord stats completed (${client.guilds.cache.size} guildes).`);
        } catch (e) {
            console.error(`[Discord Bot] Failed to reset Monthly Discord stats:`, e);
        }
    }
}, 60000);


function getWeekNumber(d: Date) {
    d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

// ========================
// Graceful Shutdown
// ========================
process.on('SIGTERM', async () => {
    console.log('[Discord Bot] SIGTERM received, shutting down gracefully...');
    await flushActiveVoiceSessions(true).catch(() => {});
    client.destroy();
    await db.$disconnect();
    process.exit(0);
});

process.on('SIGINT', async () => {
    console.log('[Discord Bot] SIGINT received, shutting down gracefully...');
    await flushActiveVoiceSessions(true).catch(() => {});
    client.destroy();
    await db.$disconnect();
    process.exit(0);
});

// ========================
// Start Bot
// ========================
const token = process.env.DISCORD_BOT_TOKEN;

if (!token) {
    console.error('[Discord Bot] ❌ DISCORD_BOT_TOKEN not found in environment variables');
    process.exit(1);
}

client.login(token).catch((error) => {
    console.error('[Discord Bot] ❌ Failed to login:', error);
    process.exit(1);
});
