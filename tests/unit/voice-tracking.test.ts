import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    isEligibleForVoiceTracking,
    splitVoiceSecondsForFlush,
    voiceSessionKey,
} from "@/lib/voice-tracking";

const read = (path: string) => readFileSync(path, "utf8");

describe("voice-tracking — règles pures", () => {
    it("isole les sessions par guilde et utilisateur (pas de collision inter-serveurs)", () => {
        expect(voiceSessionKey("guild-1", "user-a")).toBe("guild-1:user-a");
        expect(voiceSessionKey("guild-2", "user-a")).not.toBe(voiceSessionKey("guild-1", "user-a"));
    });

    it("exclut les bots, salons vides, salon AFK et membres sourds (self/server)", () => {
        expect(
            isEligibleForVoiceTracking({
                isBot: false,
                channelId: "ch-1",
                afkChannelId: "ch-afk",
                selfDeaf: false,
                serverDeaf: false,
            }),
        ).toBe(true);
        expect(
            isEligibleForVoiceTracking({
                isBot: true,
                channelId: "ch-1",
                afkChannelId: "ch-afk",
                selfDeaf: false,
                serverDeaf: false,
            }),
        ).toBe(false);
        expect(
            isEligibleForVoiceTracking({
                isBot: false,
                channelId: "ch-afk",
                afkChannelId: "ch-afk",
                selfDeaf: false,
                serverDeaf: false,
            }),
        ).toBe(false);
        expect(
            isEligibleForVoiceTracking({
                isBot: false,
                channelId: "ch-1",
                afkChannelId: "ch-afk",
                selfDeaf: true,
                serverDeaf: false,
            }),
        ).toBe(false);
        expect(
            isEligibleForVoiceTracking({
                isBot: false,
                channelId: "ch-1",
                afkChannelId: "ch-afk",
                selfDeaf: false,
                serverDeaf: true,
            }),
        ).toBe(false);
        expect(
            isEligibleForVoiceTracking({
                isBot: false,
                channelId: null,
                afkChannelId: "ch-afk",
                selfDeaf: false,
                serverDeaf: false,
            }),
        ).toBe(false);
    });

    it("découpe les durées vocales pour un flush périodique sans perdre les secondes restantes", () => {
        // 5 min 42 s en mode heartbeat → 5 min créditées, 42 s conservées dans la session
        const beat = splitVoiceSecondsForFlush(100_000, 100_000 + 342_000, false);
        expect(beat).toEqual({
            seconds: 300,
            minutes: 5,
            nextStartMs: 100_000 + 300_000,
        });
        // 2 min 40 s en mode final (sortie / switch / arrêt) → 160 s et 3 min créditées
        const final = splitVoiceSecondsForFlush(100_000, 100_000 + 160_000, true);
        expect(final).toEqual({
            seconds: 160,
            minutes: 3,
            nextStartMs: 100_000 + 160_000,
        });
        // Durée négative ou incohérente → 0
        expect(splitVoiceSecondsForFlush(200_000, 100_000, true)).toEqual({
            seconds: 0,
            minutes: 0,
            nextStartMs: 200_000,
        });
        // Plafond anti-dérive (12 h max par tranche)
        const capped = splitVoiceSecondsForFlush(0, 20 * 3600 * 1000, true);
        expect(capped.seconds).toBe(12 * 3600);
        expect(capped.minutes).toBe(12 * 60);
    });

    it("le bot vocal flushe régulièrement, à l'arrêt, au switch de salon et met à jour lastVoiceAt", () => {
        const bot = read("services/discord-bot/index.ts");
        expect(bot).toContain("voiceSessionKey");
        expect(bot).toContain("isEligibleForVoiceTracking");
        expect(bot).toContain("flushActiveVoiceSessions");
        // Heartbeat périodique + SIGTERM + SIGINT flushent les sessions actives
        expect(bot.match(/flushActiveVoiceSessions\(/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    });

    it("l'onglet Activité Discord affiche « Première activité mesurée », la date de début de mesure et l'écart pré-inscription", () => {
        const ui = read("src/components/admin/members/member-discord-activity.tsx");
        expect(ui).toContain("Première activité mesurée");
        expect(ui).not.toContain('label="Première vue"');
        expect(ui).toContain("Mesuré depuis le");
        expect(ui).toContain("avant l&apos;inscription");
    });
});
