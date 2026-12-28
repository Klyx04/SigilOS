/**
 * Suivi vocal Discord — règles pures partagées entre le bot et l'app.
 * Source unique (copiée dans `services/discord-bot/shared/` au build via `sync:shared`).
 */

/** Durée maximale créditée sur une seule tranche (garde-fou anti-dérive d'horloge). */
export const MAX_VOICE_FLUSH_SECONDS = 12 * 3600;

/** Clé de session isolée par guilde et utilisateur (évite les collisions multi-serveurs). */
export function voiceSessionKey(guildId: string, userId: string): string {
    return `${guildId}:${userId}`;
}

export type VoiceEligibilityInput = {
    isBot: boolean;
    channelId: string | null | undefined;
    afkChannelId: string | null | undefined;
    selfDeaf: boolean;
    serverDeaf: boolean;
};

/**
 * Un membre est éligible au comptage vocal s'il est humain, connecté dans un salon
 * non-AFK et non sourd (ni casque coupé lui-même, ni assourdi par le serveur).
 */
export function isEligibleForVoiceTracking(input: VoiceEligibilityInput): boolean {
    if (input.isBot) return false;
    if (!input.channelId) return false;
    if (input.afkChannelId && input.channelId === input.afkChannelId) return false;
    if (input.selfDeaf || input.serverDeaf) return false;
    return true;
}

export type VoiceFlushSlice = {
    /** Secondes exactes à créditer dans `DiscordMemberActivity`. */
    seconds: number;
    /** Minutes à créditer dans `UserProfile` (toujours alignées sur `seconds`). */
    minutes: number;
    /** Nouveau point de départ de la session en cours. */
    nextStartMs: number;
};

/**
 * Découpe la durée écoulée entre `startedAtMs` et `nowMs`.
 * - `finalize = false` (heartbeat périodique) : ne vide que les **minutes pleines** et
 *   conserve le reste `< 60 s` dans `nextStartMs` pour ne rien perdre ni arrondir à double.
 * - `finalize = true` (départ, changement de salon, sourd, AFK, arrêt du bot) : vide tout.
 */
export function splitVoiceSecondsForFlush(
    startedAtMs: number,
    nowMs: number,
    finalize: boolean,
): VoiceFlushSlice {
    if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs) || nowMs <= startedAtMs) {
        return { seconds: 0, minutes: 0, nextStartMs: startedAtMs };
    }
    const rawSeconds = Math.floor((nowMs - startedAtMs) / 1000);
    const boundedSeconds = Math.min(rawSeconds, MAX_VOICE_FLUSH_SECONDS);
    if (boundedSeconds <= 0) {
        return { seconds: 0, minutes: 0, nextStartMs: startedAtMs };
    }
    if (!finalize) {
        const wholeMinutes = Math.floor(boundedSeconds / 60);
        if (wholeMinutes <= 0) {
            return { seconds: 0, minutes: 0, nextStartMs: startedAtMs };
        }
        const flushedSeconds = wholeMinutes * 60;
        return {
            seconds: flushedSeconds,
            minutes: wholeMinutes,
            nextStartMs: startedAtMs + flushedSeconds * 1000,
        };
    }
    return {
        seconds: boundedSeconds,
        minutes: Math.round(boundedSeconds / 60),
        nextStartMs: startedAtMs + boundedSeconds * 1000,
    };
}
