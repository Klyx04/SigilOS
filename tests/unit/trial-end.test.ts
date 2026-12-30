import { readFileSync } from "node:fs";
/**
 * 🎓 Fin d'essai (demande user du 25/10/2026) : **aucune** validation automatique —
 * on ne fait que **signaler** l'échéance passée, une fois par membre et par échéance.
 * L'essai validé reste validé (même si sa date est ancienne), et sans échéance il n'y a
 * rien à signaler.
 */

import { describe, expect, it } from "vitest";

import {
    buildStaffMentionsPing,
    buildTrialEndNotice,
    buildTrialEndingSoonNotice,
    buildTrialExtendedNotice,
    isTrialEnded,
    isTrialEndingSoon,
    isTrialExtension,
    resolveStaffMentions,
    TRIAL_END_LOCK_TTL_SECONDS,
    TRIAL_END_NOTICE_TTL_SECONDS,
    TRIAL_ENDING_SOON_DAYS,
    trialEndLockKey,
    trialEndNoticeKey,
    trialEndingSoonNoticeKey,
} from "@/lib/trial-end";

const now = new Date("2026-10-25T12:00:00.000Z");

describe("un essai est-il arrivé à échéance ?", () => {
    it("vrai quand la date est passée et l'essai non validé", () => {
        expect(isTrialEnded({ validated: false, endsAt: "2026-10-20T00:00:00.000Z", now })).toBe(true);
        expect(isTrialEnded({ validated: false, endsAt: "2026-10-25T12:00:00.000Z", now })).toBe(true);
    });

    it("faux tant que l'échéance est future", () => {
        expect(isTrialEnded({ validated: false, endsAt: "2026-10-30T00:00:00.000Z", now })).toBe(false);
    });

    it("faux si l'essai est déjà validé (on ne relance jamais un membre validé)", () => {
        expect(isTrialEnded({ validated: true, endsAt: "2026-01-01T00:00:00.000Z", now })).toBe(false);
    });

    it("faux sans échéance ou avec une date illisible", () => {
        expect(isTrialEnded({ validated: false, endsAt: null, now })).toBe(false);
        expect(isTrialEnded({ validated: false, endsAt: "pas-une-date", now })).toBe(false);
    });
});

describe("clé d'idempotence de l'embed", () => {
    it("dépend du membre ET de l'échéance (repogrammer réautorise un embed)", () => {
        const first = trialEndNoticeKey("g1", "m1", "2026-10-20T00:00:00.000Z");
        const second = trialEndNoticeKey("g1", "m1", "2026-11-20T00:00:00.000Z");
        expect(first).toBe("trial-end:g1:m1:2026-10-20");
        expect(second).not.toBe(first);
    });

    it("reste stable pour la même échéance (relances du cron = pas de doublon)", () => {
        expect(trialEndNoticeKey("g1", "m1", new Date("2026-10-20T18:30:00.000Z"))).toBe(
            trialEndNoticeKey("g1", "m1", "2026-10-20T02:00:00.000Z")
        );
    });
});
describe("notification fin d'essai — format staff uniquement", () => {
    it("n'envoie aucun message de ping personnel : seul le ping staff passe dans le contenu", () => {
        const actionsSource = readFileSync("src/server/actions/trial-end-actions.ts", "utf8");
        expect(actionsSource).not.toContain("ton essai est arrivé à échéance");
        expect(actionsSource).toContain("...staffPing,");
        expect(actionsSource).toContain("embeds: [{");
    });

    it("les mentions staff sont envoyées dans le contenu du message (vraie notification), jamais dans l'embed", () => {
        // Discord ne notifie que les mentions du `content` (Allowed Mentions Object :
        // « message content, or the content of components »). Une mention `<@&id>` dans
        // l'embed s'affiche mais ne ping personne.
        const ping = buildStaffMentionsPing({ r1: ["staff:member_mgmt"], r2: ["other"] });
        expect(ping).toEqual({
            content: "<@&r1>",
            allowed_mentions: { parse: [], roles: ["r1"] },
        });
        expect(buildStaffMentionsPing(null)).toEqual({});
        expect(buildStaffMentionsPing({})).toEqual({});
    });

    it("la prolongation passe par le même ping contenu + allowed_mentions", () => {
        const lifecycleSource = readFileSync("src/server/actions/member-lifecycle-actions.ts", "utf8");
        expect(lifecycleSource).toContain("...staffPing,");
        expect(lifecycleSource).toContain("buildStaffMentionsPing(guild.rolesMapping)");
    });
});

describe("contenu de l'embed — le staff voit si le membre est sur le dashboard", () => {
    const base = {
        displayName: "Nami-Kho",
        endsAtLabel: "16/11/2026",
        scope: "Registre staff",
    };

    it("affiche 🟢 quand le membre a un profil dashboard", () => {
        const notice = buildTrialEndNotice({ ...base, hasDashboardProfile: true });
        expect(notice.description).toContain("**Dashboard :** 🟢 Présent sur le dashboard");
    });

    it("affiche 🔴 quand le membre n'a pas de compte dashboard", () => {
        const notice = buildTrialEndNotice({ ...base, hasDashboardProfile: false });
        expect(notice.description).toContain("**Dashboard :** 🔴 Pas de compte dashboard");
    });

    it("garde les faits utiles : membre, échéance, source, aucune validation auto — sans mention dans l'embed", () => {
        const notice = buildTrialEndNotice({
            ...base,
            hasDashboardProfile: true,
        });
        expect(notice.title).toBe("⏳ Fin d'essai");
        expect(notice.description).toContain("**Membre :** Nami-Kho");
        expect(notice.description).toContain("**Échéance :** 16/11/2026");
        expect(notice.description).toContain("**Source :** Registre staff");
        expect(notice.description).not.toContain("<@&");
        expect(notice.description).toContain("L'essai n'est **pas** validé automatiquement");
        expect(notice.color).toBe(0xf59e0b);
    });

    it("n'invente pas de ping quand aucun rôle staff n'est configuré", () => {
        const notice = buildTrialEndNotice({ ...base, hasDashboardProfile: false });
        expect(notice.description).not.toContain("<@&");
        expect(buildStaffMentionsPing({})).toEqual({});
    });
});

describe("alerte J-3 — l'échéance approche", () => {
    it("vraie dans la fenêtre, fausse au-delà, passée ou validée", () => {
        expect(isTrialEndingSoon({ validated: false, endsAt: "2026-10-27T00:00:00.000Z", now })).toBe(true);
        expect(isTrialEndingSoon({ validated: false, endsAt: "2026-10-29T00:00:00.000Z", now })).toBe(false);
        expect(isTrialEndingSoon({ validated: false, endsAt: "2026-10-20T00:00:00.000Z", now })).toBe(false);
        expect(isTrialEndingSoon({ validated: true, endsAt: "2026-10-27T00:00:00.000Z", now })).toBe(false);
        expect(isTrialEndingSoon({ validated: false, endsAt: null, now })).toBe(false);
        expect(TRIAL_ENDING_SOON_DAYS).toBe(3);
    });

    it("clé d'idempotence distincte de la fin d'essai, même jour", () => {
        expect(trialEndingSoonNoticeKey("g1", "m1", "2026-10-27T00:00:00.000Z")).toBe(
            "trial-soon:g1:m1:2026-10-27"
        );
        expect(trialEndingSoonNoticeKey("g1", "m1", "2026-10-27T18:00:00.000Z")).toBe(
            trialEndingSoonNoticeKey("g1", "m1", "2026-10-27T02:00:00.000Z")
        );
    });

    it("l'embed dit l'échéance et le nombre de jours, le ping staff reste dans le contenu", () => {
        const notice = buildTrialEndingSoonNotice({
            displayName: "Nami-Kho",
            endsAtLabel: "27/10/2026",
            hasDashboardProfile: true,
            scope: "Profil dashboard",
            daysRemaining: 2,
        });
        expect(notice.title).toContain("Essai");
        expect(notice.description).toContain("**Échéance :** 27/10/2026 (dans 2 j)");
        expect(notice.description).not.toContain("<@&");
    });
});

describe("prolongation — message staff", () => {
    it("seulement quand une échéance existait et que la nouvelle est plus tardive", () => {
        expect(isTrialExtension({
            previousEndsAt: "2026-11-20T00:00:00.000Z",
            nextEndsAt: "2026-11-27T00:00:00.000Z",
            validated: false,
        })).toBe(true);
        expect(isTrialExtension({
            previousEndsAt: "2026-11-20T00:00:00.000Z",
            nextEndsAt: "2026-11-20T00:00:00.000Z",
            validated: false,
        })).toBe(false);
        expect(isTrialExtension({
            previousEndsAt: null,
            nextEndsAt: "2026-11-27T00:00:00.000Z",
            validated: false,
        })).toBe(false);
        expect(isTrialExtension({
            previousEndsAt: "2026-11-20T00:00:00.000Z",
            nextEndsAt: "2026-11-27T00:00:00.000Z",
            validated: true,
        })).toBe(false);
    });

    it("l'embed dit l'ancienne et la nouvelle échéance", () => {
        const notice = buildTrialExtendedNotice({
            displayName: "Nami-Kho",
            previousEndsAtLabel: "20/11/2026",
            endsAtLabel: "27/11/2026",
            hasDashboardProfile: false,
        });
        expect(notice.title).toBe("🔄 Essai prolongé");
        expect(notice.description).toContain("**Ancienne échéance :** 20/11/2026");
        expect(notice.description).toContain("**Nouvelle échéance :** 27/11/2026");
        expect(notice.description).not.toContain("<@&");
    });

    it("ne ping que les rôles staff « Gérer les membres »", () => {
        expect(resolveStaffMentions(null)).toBe("");
        expect(resolveStaffMentions({})).toBe("");
        expect(resolveStaffMentions({ r1: ["staff:member_mgmt"], r2: ["other"] })).toBe("<@&r1>");
    });
});

describe("envoi — le verrou court protège l'échéance sans la bloquer", () => {
    it("la clé de verrou est dérivée de la clé d'idempotence", () => {
        expect(trialEndLockKey("trial-end:g1:m1:2026-11-16")).toBe("trial-end:g1:m1:2026-11-16:lock");
    });

    it("le verrou expire bien avant l'idempotence durable", () => {
        expect(TRIAL_END_LOCK_TTL_SECONDS).toBeLessThan(TRIAL_END_NOTICE_TTL_SECONDS);
        expect(TRIAL_END_NOTICE_TTL_SECONDS).toBe(90 * 24 * 60 * 60);
    });

    it("la clé durable n'est écrite qu'après l'envoi (jamais avant)", () => {
        const actionsSource = readFileSync("src/server/actions/trial-end-actions.ts", "utf8");
        const sendIndex = actionsSource.indexOf("await postServiceMessage(");
        const durableWriteIndex = actionsSource.indexOf(
            'redis.set(noticeKey, "1", "EX", TRIAL_END_NOTICE_TTL_SECONDS)'
        );
        expect(sendIndex).toBeGreaterThan(-1);
        expect(durableWriteIndex).toBeGreaterThan(sendIndex);
    });
});
