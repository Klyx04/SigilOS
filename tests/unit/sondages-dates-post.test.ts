import { describe, expect, it } from "vitest";
import {
    POST_DATE_POLL_DEFAULT_DURATION_HOURS,
    POST_DATE_POLL_MAX_OPTIONS,
    POST_DATE_POLL_MIN_OPTIONS,
    canVoteOnPostDatePoll,
    computePollWinners,
    computeAppliedPostDates,
    isCalendarParticipantEligible,
    isDjParticipantEligible,
    isPostDatePollActive,
    isPostDatePollRelaunchable,
    resolveAvailablePollTargets,
    buildPollMentionContent,
    normalizeDatePollOptions,
    resolvePostPollExpiry,
} from "@/lib/polls/post-date-poll";
import { DatePollInputSchema } from "@/lib/polls/post-date-poll-input";
import { buildDatePollSubmission, createEmptyDatePollDraft } from "@/components/sondages/date-poll-fields";
import {
    DISCORD_POLL_CREATE_COOLDOWN_MS,
    parseDiscordPollOptionsText,
    validateDiscordPollInput,
} from "@/lib/polls/standalone-discord-poll";
import { isSlashCommandChannelAllowed } from "@/lib/discord/slash-channel-access";
import { readFileSync } from "node:fs";

const NOW = new Date("2026-12-26T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

describe("sondage de dates d'un post — options", () => {
    it("accepte 2 à 6 dates futures, triées chronologiquement", () => {
        const result = normalizeDatePollOptions(
            [
                { startsAt: new Date(NOW.getTime() + 72 * HOUR), label: "  Samedi soir  " },
                { startsAt: new Date(NOW.getTime() + 24 * HOUR) },
            ],
            NOW,
        );
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.options).toHaveLength(2);
        expect(result.options[0].startsAt.toISOString()).toBe("2026-12-27T12:00:00.000Z");
        expect(result.options[0].label).toBeNull();
        expect(result.options[1].label).toBe("Samedi soir");
    });

    it("refuse moins de 2 dates et plus de 6 dates", () => {
        expect(normalizeDatePollOptions([{ startsAt: new Date(NOW.getTime() + HOUR) }], NOW).ok).toBe(false);
        const tooMany = Array.from({ length: POST_DATE_POLL_MAX_OPTIONS + 1 }, (_, i) => ({
            startsAt: new Date(NOW.getTime() + (i + 1) * 24 * HOUR),
        }));
        expect(normalizeDatePollOptions(tooMany, NOW).ok).toBe(false);
        expect(POST_DATE_POLL_MIN_OPTIONS).toBe(2);
    });

    it("refuse une date passée, une date trop proche, un doublon de minute et un horizon > 90 jours", () => {
        const base = new Date(NOW.getTime() + 24 * HOUR);
        expect(
            normalizeDatePollOptions(
                [{ startsAt: new Date(NOW.getTime() - HOUR) }, { startsAt: base }],
                NOW,
            ).ok,
        ).toBe(false);
        expect(
            normalizeDatePollOptions(
                [{ startsAt: new Date(NOW.getTime() + 60_000) }, { startsAt: base }],
                NOW,
            ).ok,
        ).toBe(false);
        expect(
            normalizeDatePollOptions(
                [{ startsAt: base }, { startsAt: new Date(base.getTime() + 20_000) }],
                NOW,
            ).ok,
        ).toBe(false);
        expect(
            normalizeDatePollOptions(
                [{ startsAt: new Date(NOW.getTime() + 91 * 24 * HOUR) }, { startsAt: base }],
                NOW,
            ).ok,
        ).toBe(false);
    });
});

describe("sondage de dates d'un post — expiration", () => {
    it("applique la durée demandée sans jamais dépasser la première date proposée", () => {
        const options = [{ startsAt: new Date(NOW.getTime() + 24 * HOUR) }];
        expect(resolvePostPollExpiry(NOW, 48, options).toISOString()).toBe(options[0].startsAt.toISOString());
        const far = [{ startsAt: new Date(NOW.getTime() + 10 * 24 * HOUR) }];
        expect(resolvePostPollExpiry(NOW, 24, far).toISOString()).toBe(new Date(NOW.getTime() + 24 * HOUR).toISOString());
    });

    it("utilise 48 h par défaut et borne les valeurs absurdes à 30 jours", () => {
        const far = [{ startsAt: new Date(NOW.getTime() + 60 * 24 * HOUR) }];
        expect(resolvePostPollExpiry(NOW, null, far).toISOString()).toBe(
            new Date(NOW.getTime() + POST_DATE_POLL_DEFAULT_DURATION_HOURS * HOUR).toISOString(),
        );
        expect(resolvePostPollExpiry(NOW, 99999, far).toISOString()).toBe(
            new Date(NOW.getTime() + 720 * HOUR).toISOString(),
        );
    });
});

describe("sondage de dates d'un post — éligibilité", () => {
    const poll = { status: "ACTIVE", expiresAt: new Date(NOW.getTime() + HOUR) };

    it("calendrier/raid : REGISTERED et CONFIRMED seulement (RESERVE/DECLINED exclus)", () => {
        expect(isCalendarParticipantEligible("REGISTERED")).toBe(true);
        expect(isCalendarParticipantEligible("CONFIRMED")).toBe(true);
        expect(isCalendarParticipantEligible("RESERVE")).toBe(false);
        expect(isCalendarParticipantEligible("DECLINED")).toBe(false);
    });

    it("DJ : ACCEPTED seulement (PENDING/REJECTED exclus)", () => {
        expect(isDjParticipantEligible("ACCEPTED")).toBe(true);
        expect(isDjParticipantEligible("PENDING")).toBe(false);
        expect(isDjParticipantEligible("REJECTED")).toBe(false);
    });

    it("seul un inscrit (ou le créateur) peut voter, sur un post ouvert et un sondage actif", () => {
        expect(
            canVoteOnPostDatePoll({
                poll,
                now: NOW,
                sourceOpen: true,
                isCreator: false,
                isEligibleParticipant: true,
            }).allowed,
        ).toBe(true);
        expect(
            canVoteOnPostDatePoll({
                poll,
                now: NOW,
                sourceOpen: true,
                isCreator: false,
                isEligibleParticipant: false,
            }).allowed,
        ).toBe(false);
        expect(
            canVoteOnPostDatePoll({
                poll,
                now: NOW,
                sourceOpen: true,
                isCreator: true,
                isEligibleParticipant: false,
            }).allowed,
        ).toBe(true);
        expect(
            canVoteOnPostDatePoll({
                poll: { ...poll, status: "CLOSED" },
                now: NOW,
                sourceOpen: true,
                isCreator: true,
                isEligibleParticipant: true,
            }).allowed,
        ).toBe(false);
        expect(
            canVoteOnPostDatePoll({
                poll: { ...poll, expiresAt: new Date(NOW.getTime() - 1) },
                now: NOW,
                sourceOpen: true,
                isCreator: true,
                isEligibleParticipant: true,
            }).allowed,
        ).toBe(false);
        expect(
            canVoteOnPostDatePoll({
                poll,
                now: NOW,
                sourceOpen: false,
                isCreator: true,
                isEligibleParticipant: true,
            }).allowed,
        ).toBe(false);
    });
});

describe("sondage de dates d'un post — gagnant et application", () => {
    it("retourne toutes les options à égalité du meilleur score, rien sans vote", () => {
        const options = [
            { id: "a", startsAt: new Date(NOW.getTime() + HOUR), votes: 2 },
            { id: "b", startsAt: new Date(NOW.getTime() + 2 * HOUR), votes: 2 },
            { id: "c", startsAt: new Date(NOW.getTime() + 3 * HOUR), votes: 1 },
        ];
        expect(computePollWinners(options).map((o) => o.id)).toEqual(["a", "b"]);
        expect(computePollWinners(options.map((o) => ({ ...o, votes: 0 })))).toEqual([]);
        expect(computePollWinners([])).toEqual([]);
    });

    it("applique la date gagnante en conservant la durée, et refuse une date passée", () => {
        const start = new Date(NOW.getTime() + 24 * HOUR);
        const end = new Date(start.getTime() + 2 * HOUR);
        const winner = new Date(NOW.getTime() + 72 * HOUR);
        const applied = computeAppliedPostDates({ startDate: start, endDate: end, winnerStart: winner, now: NOW });
        expect(applied.ok).toBe(true);
        if (!applied.ok) return;
        expect(applied.startDate.toISOString()).toBe(winner.toISOString());
        expect(applied.endDate?.toISOString()).toBe(new Date(winner.getTime() + 2 * HOUR).toISOString());

        expect(
            computeAppliedPostDates({
                startDate: start,
                endDate: end,
                winnerStart: new Date(NOW.getTime() - HOUR),
                now: NOW,
            }).ok,
        ).toBe(false);
    });
});

describe("relance d'un sondage clos / expiré et mention des inscrits", () => {
    it("un sondage clos, annulé ou expiré n'est plus actif et devient relançable", () => {
        expect(isPostDatePollActive({ status: "ACTIVE", expiresAt: new Date(NOW.getTime() + HOUR) }, NOW)).toBe(true);
        expect(isPostDatePollActive({ status: "ACTIVE", expiresAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(false);
        expect(isPostDatePollActive({ status: "CLOSED", expiresAt: new Date(NOW.getTime() + HOUR) }, NOW)).toBe(false);
        expect(isPostDatePollRelaunchable({ status: "CLOSED", expiresAt: new Date(NOW.getTime() + HOUR) }, NOW)).toBe(true);
        expect(isPostDatePollRelaunchable({ status: "CANCELLED", expiresAt: new Date(NOW.getTime() + HOUR) }, NOW)).toBe(true);
        expect(isPostDatePollRelaunchable({ status: "ACTIVE", expiresAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(true);
        expect(isPostDatePollRelaunchable({ status: "ACTIVE", expiresAt: new Date(NOW.getTime() + HOUR) }, NOW)).toBe(false);
    });

    it("la cible redevient disponible dès que le sondage précédent est clos/expiré (simple ou multi)", () => {
        const closed = { dungeonIndex: 0, status: "CLOSED", expiresAt: new Date(NOW.getTime() + HOUR) };
        const expired = { dungeonIndex: 1, status: "ACTIVE", expiresAt: new Date(NOW.getTime() - 1) };
        const active = { dungeonIndex: 2, status: "ACTIVE", expiresAt: new Date(NOW.getTime() + HOUR) };
        const candidates = [{ dungeonIndex: 0 }, { dungeonIndex: 1 }, { dungeonIndex: 2 }];
        expect(resolveAvailablePollTargets(candidates, [closed, expired, active], NOW).map((t) => t.dungeonIndex)).toEqual([
            0,
            1,
        ]);
        // Post simple : la cible null redevient disponible après clôture.
        expect(resolveAvailablePollTargets([{ dungeonIndex: null }], [closed], NOW)).toHaveLength(1);
        const activeNull = { dungeonIndex: null, status: "ACTIVE", expiresAt: new Date(NOW.getTime() + HOUR) };
        expect(resolveAvailablePollTargets([{ dungeonIndex: null }], [activeNull], NOW)).toHaveLength(0);
    });

    it("le formulaire transporte l'option mentionParticipants (schéma serveur + brouillon)", () => {
        const defaultDraft = createEmptyDatePollDraft();
        expect(defaultDraft.mentionParticipants).toBe(false);
        const built = buildDatePollSubmission({
            ...defaultDraft,
            enabled: true,
            mentionParticipants: true,
            options: [
                { startsAt: new Date(NOW.getTime() + 24 * HOUR).toISOString(), label: "" },
                { startsAt: new Date(NOW.getTime() + 48 * HOUR).toISOString(), label: "Soirée" },
            ],
        });
        expect(built.ok).toBe(true);
        if (!built.ok || !built.value) return;
        expect(built.value.mentionParticipants).toBe(true);
        const parsed = DatePollInputSchema.parse({
            options: built.value.options,
            allowMultipleVotes: built.value.allowMultipleVotes,
            mentionParticipants: built.value.mentionParticipants,
            durationHours: built.value.durationHours,
        });
        expect(parsed.mentionParticipants).toBe(true);
        expect(DatePollInputSchema.parse({ options: built.value.options }).mentionParticipants).toBe(false);
    });

    it("les mentions Discord sont des snowflakes dédupliqués et bornés", () => {
        const ids = Array.from({ length: 90 }, (_, i) => String(100000000000000000n + BigInt(i)));
        const content = buildPollMentionContent([...ids, ids[0], "pas-un-id", null, ""]) ?? "";
        expect(content).toMatch(/^<@\d{17,19}>/);
        expect(content.match(/<@\d+>/g)?.length).toBe(80);
        expect(buildPollMentionContent([])).toBeNull();
        expect(buildPollMentionContent(["abc", null, undefined])).toBeNull();
    });

    it("service : relance autorisée, mentions résolues par type de post et option persistée", () => {
        const service = codeOnly("src/server/polls/post-date-poll-service.ts");
        expect(service).toContain("resolveAvailablePollTargets(");
        expect(service).toContain("mentionParticipants: Boolean(input.mentionParticipants)");
        expect(service).toContain("expiresAt: { lte: now }");
        expect(service).toContain("Un sondage de dates est déjà en cours pour ce post.");
        expect(service).toContain("resolvePollMentionContent");
        expect(service).toContain("eventParticipant.findMany");
        expect(service).toContain("djSearchParticipant.findMany");
        expect(service).toContain("dreamRunMember.findMany");
        expect(service).toContain("buildPollMentionContent");
        expect(service).toContain("mentionContent");
        const actions = codeOnly("src/server/actions/post-date-poll-actions.ts");
        expect(actions).toContain("mentionParticipants: Boolean(row.mentionParticipants)");
        expect(actions).toContain("mentionParticipants: datePoll.mentionParticipants");
    });

    it("UI : champ cochable dans DatePollFields + bouton Relancer sur un sondage non actif", () => {
        const fields = codeOnly("src/components/sondages/date-poll-fields.tsx");
        expect(fields).toContain("Mentionner les inscrits");
        expect(fields).toContain("mentionParticipants");
        expect(fields).toContain("mentionParticipants: checked");
        const section = codeOnly("src/components/sondages/post-date-poll-section.tsx");
        expect(section).toContain("openRelaunch");
        expect(section).toContain("Relancer");
        expect(section).toContain("canRelaunch");
        expect(section).toContain("createMode === \"relaunch\"");
    });

    it("migration additive de l'option mentionParticipants", () => {
        const schema = readFileSync("prisma/schema.prisma", "utf8");
        expect(schema).toMatch(/model PostDatePoll \{[\s\S]*mentionParticipants\s+Boolean\s+@default\(false\)/);
        const migration = readFileSync(
            "prisma/migrations/20270217000000_add_post_date_poll_mention_participants/migration.sql",
            "utf8",
        );
        expect(migration).toContain('ADD COLUMN IF NOT EXISTS "mentionParticipants" BOOLEAN NOT NULL DEFAULT false');
        expect(migration).not.toMatch(/DROP\s+(TABLE|COLUMN)\b/i);
    });
});

describe("sondage libre Discord /sondage — saisie", () => {
    it("parse les options une par ligne, nettoie, déduplique et borne", () => {
        const parsed = parseDiscordPollOptionsText("  Samedi 21h \n\n- Dimanche 20h\nsamedi 21h\nLundi 19h\n");
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;
        expect(parsed.options).toEqual(["Samedi 21h", "Dimanche 20h", "Lundi 19h"]);
        expect(parseDiscordPollOptionsText("Une seule option").ok).toBe(false);
        expect(
            parseDiscordPollOptionsText(Array.from({ length: 11 }, (_, i) => `Option ${i}`).join("\n")).ok,
        ).toBe(false);
    });

    it("valide le titre, la description et la durée", () => {
        expect(
            validateDiscordPollInput({ title: "  ", optionsText: "A\nB", description: "", durationHours: 48 }).ok,
        ).toBe(false);
        expect(
            validateDiscordPollInput({ title: "Quel jour ?", optionsText: "A\nB", description: "", durationHours: 48 }),
        ).toEqual({ ok: true, title: "Quel jour ?", description: null, options: ["A", "B"], durationHours: 48 });
        expect(DISCORD_POLL_CREATE_COOLDOWN_MS).toBe(10 * 60 * 1000);
    });
});

const codeOnly = (path: string) =>
    readFileSync(path, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("sondages de dates + /poll — schéma et migration additives", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const migration = readFileSync(
        "prisma/migrations/20270214000000_add_post_date_and_discord_polls/migration.sql",
        "utf8",
    );

    it("déclare les tables dédiées (post + Discord) et l'enum partagé", () => {
        expect(schema).toContain("enum ActivityPollStatus");
        expect(schema).toContain("model PostDatePoll {");
        expect(schema).toContain("model PostDatePollOption {");
        expect(schema).toContain("model PostDatePollVote {");
        expect(schema).toContain("model DiscordPoll {");
        expect(schema).toContain("model DiscordPollOption {");
        expect(schema).toContain("model DiscordPollVote {");
        expect(schema).toContain("eventId");
        expect(schema).toContain("djPostId");
        expect(schema).toContain("dreamRunId");
        expect(schema).toContain("dungeonIndex");
    });

    it("migration additive pure : création seulement, aucune réécriture ni suppression", () => {
        expect(migration).toContain('CREATE TYPE "ActivityPollStatus"');
        expect(migration).toContain('CREATE TABLE "PostDatePoll"');
        expect(migration).toContain('CREATE TABLE "DiscordPoll"');
        expect(migration).toContain("ON DELETE CASCADE");
        expect(migration).not.toMatch(/^\s*(UPDATE\s|DELETE\s+FROM|DROP\s|TRUNCATE\s|ALTER\s+COLUMN)/im);
    });

    it("les votes sont rattachés à un UserProfile (jamais au snowflake Discord seul)", () => {
        expect(schema).toMatch(/model PostDatePollVote \{[\s\S]*voterProfileId\s+String[\s\S]*voter\s+UserProfile/);
        expect(schema).toMatch(/model DiscordPollVote \{[\s\S]*voterProfileId\s+String[\s\S]*voter\s+UserProfile/);
    });
});

describe("sondages de dates — câblage dashboard, publication et cycle de vie", () => {
    const calendarActions = codeOnly("src/server/actions/calendar-actions.ts");
    const calendarService = codeOnly("src/server/calendar-service.ts");
    const djActions = codeOnly("src/server/actions/dungeon-finder-actions.ts");
    const songesActions = codeOnly("src/server/actions/songes/dream-run-actions.ts");
    const songesService = codeOnly("src/server/songes-service.ts");
    const service = codeOnly("src/server/polls/post-date-poll-service.ts");
    const actions = codeOnly("src/server/actions/post-date-poll-actions.ts");

    it("les 3 créations de posts acceptent le sondage et le créent avec la bonne source", () => {
        expect(calendarActions).toContain("DatePollInputSchema");
        expect(calendarActions).toContain('createPostDatePollRecord({');
        expect(calendarActions).toContain('sourceType: "CALENDAR_EVENT"');
        expect(djActions).toContain('sourceType: "DJ_POST"');
        expect(djActions).toContain("dungeonIndex: index");
        expect(songesActions).toContain('sourceType: "DREAM_RUN"');
        expect(actions).not.toContain("createPostDatePollForNewPost");
    });

    it("la publication Discord a lieu après celle du post (3 modules)", () => {
        expect(calendarService).toContain('publishPostDatePollsForSource("CALENDAR_EVENT", eventId)');
        expect(djActions).toContain('publishPostDatePollsForSource("DJ_POST", post.id)');
        expect(songesService).toContain('publishPostDatePollsForSource("DREAM_RUN", runId)');
    });

    it("le sondage part en 2e message : fil du post si forum, fil créé sur le message sinon", () => {
        expect(service).toContain("createThreadFromMessage(");
        expect(service).toContain("postIsThread");
        expect(service).toContain("sendChannelMessage(targetChannelId");
        expect(service).toContain("datepoll:vote:");
    });

    it("éligibilité : inscrits uniquement, file exclue, créateur toujours autorisé", () => {
        expect(service).toContain("isCalendarParticipantEligible");
        expect(service).toContain("isDjParticipantEligible");
        expect(service).toContain("dreamRunMember.findUnique");
        expect(service).toContain("canVoteOnPostDatePoll");
    });

    it("clôture/annulation/suppression du post ⇒ sondage clôturé et message retiré", () => {
        expect(calendarActions).toContain('closePostDatePollsForSource("CALENDAR_EVENT", eventId');
        expect(djActions).toContain('closePostDatePollsForSource("DJ_POST", postId');
        expect(songesActions).toContain('closePostDatePollsForSource("DREAM_RUN", runId');
        expect(songesService).toContain('closePostDatePollsForSource("DREAM_RUN", runId');
    });

    it("départ/expulsion/refus d'un participant ⇒ ses votes sont retirés", () => {
        expect(calendarService).toContain("removePostDatePollVotesForUser");
        expect(calendarActions).toContain("removePostDatePollVotesForUser");
        expect(djActions).toContain("removePostDatePollVotesForVoter");
        expect(songesActions).toContain("removePostDatePollVotesForUser");
    });

    it("gagnant : bouton dashboard, date future, durée conservée, post mis à jour", () => {
        expect(service).toContain("computePollWinners");
        expect(service).toContain("computeAppliedPostDates");
        expect(service).toContain("appliedOptionId");
        expect(actions).toContain("applyPostDatePollWinnerAction");
    });

    it("garde d'état sur l'application de la date + description d'embed bornée", () => {
        expect(service).toMatch(/where:\s*\{\s*id:\s*poll\.id,\s*status:\s*"CLOSED",\s*appliedAt:\s*null\s*\}/);
        expect(service).toContain("truncate(parts.join");
        expect(service).toContain("DISCORD_DESCRIPTION_MAX");
        const discordService = codeOnly("src/server/polls/discord-poll-service.ts");
        expect(discordService).toContain("truncate(parts.join");
        expect(discordService).toContain("DISCORD_DESCRIPTION_MAX");
    });

    it("éligibilité créateur = créateur du POST, jamais le staff qui a ajouté le sondage", () => {
        expect(service).not.toContain("poll.creatorProfileId === voterProfileId");
        expect(service).toContain("source.creatorProfileId === voterProfileId");
        expect(service).toContain("source.creatorUserId === profile.userId");
    });

    it("un post déjà créé accepte un sondage ajouté après coup (créateur/staff, cibles disponibles)", () => {
        expect(service).toContain("getPostDatePollSourceState");
        expect(service).toContain("isDjDungeonClosed");
        expect(actions).toContain("createPostDatePollAction");
        expect(actions).toContain("availableTargets");
        expect(actions).toContain("addedAfterCreation: true");
        expect(actions).toContain("publishPostDatePollsForSource(sourceType, sourceId)");
        expect(codeOnly("src/components/sondages/post-date-poll-section.tsx")).toContain("createPostDatePollAction");
        expect(codeOnly("src/components/sondages/post-date-poll-section.tsx")).toContain("Ajouter un sondage");
    });

    it("cron close-old-polls étendu aux deux nouveaux types de sondages", () => {
        const cron = codeOnly("src/app/api/cron/close-old-polls/route.ts");
        expect(cron).toContain("autoCloseExpiredPostDatePolls");
        expect(cron).toContain("autoCloseExpiredDiscordPolls");
    });
});

describe("sondages de dates — sécurité des actions dashboard", () => {
    const actions = codeOnly("src/server/actions/post-date-poll-actions.ts");

    it("auth + contexte guilde + rate limit + audit sur chaque mutation", () => {
        expect(actions).toContain("await auth()");
        expect(actions).toContain("getUserContext(guildId)");
        expect(actions).toContain("POST_DATE_POLL_VOTE_RATE");
        expect(actions).toContain("POST_DATE_POLL_EDIT_RATE");
        expect(actions).toContain("getPostDatePollManageFlags");
        expect(actions).toContain("POST_DATE_POLL_UPDATED");
        expect(actions).toContain("POST_DATE_POLL_CLOSED");
        expect(actions).toContain("POST_DATE_POLL_APPLIED");
        expect(actions).toContain("assertPollInGuild");
    });

    it("l'édition suit les règles : vote figé, date votée verrouillée, suppression interdite", () => {
        const service = codeOnly("src/server/polls/post-date-poll-service.ts");
        expect(service).toContain("canToggleMultipleVotes");
        expect(service).toContain("Impossible de modifier l'horaire d'une date déjà votée.");
        expect(service).toContain("Impossible de supprimer une date qui a déjà reçu des votes.");
    });
});

describe("commande /poll — Discord-only, RBAC profil et publication dans le salon courant", () => {
    const route = codeOnly("src/app/api/discord/interactions/route.ts");
    const discordService = codeOnly("src/server/polls/discord-poll-service.ts");
    const channel = codeOnly("src/server/polls/slash-command-channel.ts");

    it("commande /poll : ouvre une modale, gate profil + module + RBAC community:access", () => {
        expect(route).toContain('commandName === "poll"');
        expect(route).toContain("buildDiscordPollModalId");
        expect(route).toContain("resolvePollActor");
        expect(route).toContain("PERMISSION_IDS.COMMUNITY_ACCESS");
        expect(route).toContain('{ module: "polls" }');
        expect(route).toContain("isModuleEnabled(");
        expect(route).toContain("DISCORD_POLL_CREATE_COOLDOWN_MS");
        expect(route).toContain("dpoll:create");
    });

    it("les boutons de vote Discord exigent le profil et le RBAC (pas le snowflake seul)", () => {
        expect(route).toContain('prefix === "dpoll"');
        expect(route).toContain('prefix === "datepoll"');
        expect(route).toContain("voteOnDiscordPoll");
        expect(route).toContain("voteOnPostDatePoll");
        expect(route).toContain("resolveActiveGuildProfile");
        expect(discordService).toContain("guildId: poll.guildId, status: \"ACTIVE\"");
    });

    it("le sondage libre n'écrit JAMAIS dans le module dashboard Poll", () => {
        expect(discordService).not.toMatch(/db\.poll\./);
        expect(discordService).not.toContain("postDatePoll");
        expect(discordService).toContain("dpoll:vote:");
    });

    it("la commande /poll est autorisée dans les salons du staff et les canaux de posts", () => {
        expect(channel).toContain("isSlashCommandChannelAllowed");
        expect(channel).toContain("isPostDiscordChannelForGuild");
        expect(channel).toContain('input.commandName !== "poll"');
        expect(channel).toContain("postDatePoll.count");
        expect(channel).toContain("djSearchPost.count");
    });
});

describe("UI — formulaires de création et détail des 3 types de posts", () => {
    it("les formulaires de création embarquent le constructeur de sondage de dates", () => {
        expect(codeOnly("src/components/calendar/event-form.tsx")).toContain("<DatePollFields");
        expect(codeOnly("src/components/dungeon-finder/DjPostCreateModal.tsx")).toContain("<DatePollFields");
        expect(codeOnly("src/components/dungeon-finder/DjMultiDungeonModal.tsx")).toContain("<DatePollFields");
        expect(codeOnly("src/components/songes/CreateRunButton.tsx")).toContain("<DatePollFields");
    });

    it("les 3 vues de détail affichent le bloc de vote/édition", () => {
        expect(codeOnly("src/components/calendar/event-detail-modal.tsx")).toContain('sourceType="CALENDAR_EVENT"');
        expect(codeOnly("src/components/dungeon-finder/DjPostDetailModal.tsx")).toContain('sourceType="DJ_POST"');
        expect(codeOnly("src/components/songes/SongesRunDetailModal.tsx")).toContain('sourceType="DREAM_RUN"');
    });

    it("les sélecteurs de salons des commandes proposent les forums (type 15)", () => {
        expect(readFileSync("src/app/dashboard/[guildId]/commandes/page.tsx", "utf8")).toContain("c.type === 15");
        expect(readFileSync("src/app/dashboard/[guildId]/admin/commandes/page.tsx", "utf8")).toContain("c.type === 15");
    });
});

describe("contrôle salon des commandes — additif et conscient des fils", () => {
    it("aucun salon déclaré => autorisé partout", () => {
        expect(
            isSlashCommandChannelAllowed({
                allowedChannelIds: [],
                channelId: "thread-1",
                parentChannelId: "forum-1",
                isPostChannel: false,
                allowPostChannels: true,
            }),
        ).toBe(true);
    });

    it("accepte le salon déclaré, le parent déclaré, ou un canal de post quand l'exception est active", () => {
        const base = { allowedChannelIds: ["chan-1", "forum-1"], channelId: "other", parentChannelId: null };
        expect(isSlashCommandChannelAllowed({ ...base, channelId: "chan-1" })).toBe(true);
        expect(isSlashCommandChannelAllowed({ ...base, channelId: "thread-1", parentChannelId: "forum-1" })).toBe(true);
        expect(
            isSlashCommandChannelAllowed({
                allowedChannelIds: ["chan-1"],
                channelId: "post-thread-1",
                parentChannelId: "forum-2",
                isPostChannel: true,
                allowPostChannels: true,
            }),
        ).toBe(true);
        expect(
            isSlashCommandChannelAllowed({
                allowedChannelIds: ["chan-1"],
                channelId: "post-thread-1",
                parentChannelId: "forum-2",
                isPostChannel: true,
                allowPostChannels: false,
            }),
        ).toBe(false);
        expect(
            isSlashCommandChannelAllowed({
                allowedChannelIds: ["chan-1"],
                channelId: "thread-unknown",
                parentChannelId: "forum-2",
                isPostChannel: false,
                allowPostChannels: true,
            }),
        ).toBe(false);
    });
});
