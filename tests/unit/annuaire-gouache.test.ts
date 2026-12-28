/**
 * Annuaire de guilde — filtres/tri purs, cartes iso et DA Gouache.
 *
 * Le besoin user du 27/12/2026 : alléger au maximum, des cartes visuellement
 * intéressantes et **iso entre elles même avec des données différentes** (même
 * hauteur, mêmes zones), filtres/tri complets, DA Gouache.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
    isMemberOnline,
    isMemberOnTrial,
    isMemberOnVacation,
    isMemberUpcomingVacation,
    matchesDirectorySearch,
    matchesDirectoryStatus,
    normalizeDirectoryText,
    sortDirectoryMembers,
} from "@/lib/directory-filters";
import { PERMISSIONS, hasStaffPermission, STAFF_PERMISSION_IDS } from "@/lib/permissions";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

const CARD = "src/components/directory/member-card.tsx";
const DIRECTORY = "src/components/directory/member-directory.tsx";
const PAGE = "src/app/dashboard/[guildId]/members/page.tsx";
const ILLUSTRATION = "public/assets/illustrations/annuaire/entete-annuaire.webp";

const SAMPLE = [
    {
        id: "1",
        pseudoDofus: "Ardamine",
        displayName: "Ardamine",
        classe: "Iop",
        discordNickname: "Ardamine",
        user: { name: "Ardamine", image: null },
        altPseudos: [{ pseudo: "Ardi-Mule", classe: "Eniripsa" }],
        lastActivityAt: "2026-12-27T17:59:00.000Z",
        vacationStart: null,
        vacationEnd: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        isAdmin: true,
        trialValidated: true,
        legendaryCrafts: [],
    },
    {
        id: "2",
        pseudoDofus: "Éliott",
        displayName: "Éliott",
        classe: "Eniripsa",
        discordNickname: "Eliott",
        user: { name: "Éliott", image: null },
        altPseudos: [],
        lastActivityAt: "2026-12-20T10:00:00.000Z",
        vacationStart: "2026-12-26T00:00:00.000Z",
        vacationEnd: "2026-12-30T00:00:00.000Z",
        createdAt: "2026-06-01T00:00:00.000Z",
        isAdmin: false,
        trialValidated: false,
        trialEndsAt: "2027-01-10T00:00:00.000Z",
        legendaryCrafts: [{ id: "l1", name: "Chapeau" }],
        hasLegendaryPet: true,
    },
    {
        id: "3",
        pseudoDofus: "Zoé",
        displayName: "Zoé",
        classe: "Cra",
        discordNickname: "Zozo",
        user: { name: "Zoé", image: null },
        altPseudos: [],
        lastActivityAt: null,
        vacationStart: null,
        vacationEnd: null,
        createdAt: "2026-02-01T00:00:00.000Z",
        isAdmin: false,
        trialValidated: true,
        legendaryCrafts: [],
    },
];

const NOW = new Date("2026-12-27T18:00:00.000Z").getTime();

describe("annuaire — filtres & tri purs", () => {
    it("normalise accents/casse et cherche dans pseudo, alt, classe et Discord", () => {
        expect(normalizeDirectoryText("Éliott")).toBe("eliott");
        expect(matchesDirectorySearch(SAMPLE[1], "eliott")).toBe(true);
        expect(matchesDirectorySearch(SAMPLE[1], "eniripsa")).toBe(true);
        expect(matchesDirectorySearch(SAMPLE[0], "ardi-mule")).toBe(true);
        expect(matchesDirectorySearch(SAMPLE[2], "zozo")).toBe(true);
        expect(matchesDirectorySearch(SAMPLE[2], "iop")).toBe(false);
    });

    it("classe les statuts : en ligne, vacances, staff, essai, artisan", () => {
        expect(matchesDirectoryStatus(SAMPLE[0], "online", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[2], "online", NOW)).toBe(false);
        expect(matchesDirectoryStatus(SAMPLE[1], "vacation", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[0], "vacation", NOW)).toBe(false);
        expect(matchesDirectoryStatus(SAMPLE[0], "staff", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[1], "trial", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[1], "artisan", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[2], "artisan", NOW)).toBe(false);
        expect(matchesDirectoryStatus(SAMPLE[2], "all", NOW)).toBe(true);
    });

    it("le statut staff suit isStaff (permissions staff RBAC), pas seulement l'admin Discord", () => {
        const staff = { ...SAMPLE[2], isAdmin: false, isStaff: true };
        const plain = { ...SAMPLE[2], isAdmin: false, isStaff: false };
        expect(matchesDirectoryStatus(staff, "staff", NOW)).toBe(true);
        expect(matchesDirectoryStatus(plain, "staff", NOW)).toBe(false);
        // Rétrocompatibilité : un profil sans isStaff retombe sur isAdmin.
        expect(matchesDirectoryStatus({ ...SAMPLE[0], isStaff: undefined }, "staff", NOW)).toBe(true);
    });

    it("une absence en cours ou à venir prime sur « En ligne » (même règle que la carte)", () => {
        const awayButActive = {
            ...SAMPLE[0],
            lastActivityAt: new Date(NOW - 30_000).toISOString(),
            vacationStart: new Date(NOW - 60_000).toISOString(),
            vacationEnd: null,
            trialValidated: false,
            trialEndsAt: new Date(NOW).toISOString(),
        };
        expect(isMemberOnline(awayButActive, NOW)).toBe(true);
        expect(isMemberOnVacation(awayButActive, NOW)).toBe(true);
        expect(isMemberOnTrial(awayButActive, NOW)).toBe(true);
        expect(matchesDirectoryStatus(awayButActive, "online", NOW)).toBe(false);
        expect(matchesDirectoryStatus(awayButActive, "vacation", NOW)).toBe(true);

        const upcoming = {
            ...SAMPLE[0],
            lastActivityAt: new Date(NOW - 30_000).toISOString(),
            vacationStart: new Date(NOW + 3_600_000).toISOString(),
            vacationEnd: new Date(NOW + 7_200_000).toISOString(),
        };
        expect(isMemberUpcomingVacation(upcoming, NOW)).toBe(true);
        expect(matchesDirectoryStatus(upcoming, "online", NOW)).toBe(false);
        expect(matchesDirectoryStatus(upcoming, "vacation", NOW)).toBe(false);

        const expiredTrial = { ...SAMPLE[0], trialValidated: false, trialEndsAt: new Date(NOW - 1).toISOString() };
        expect(isMemberOnTrial(expiredTrial, NOW)).toBe(false);
    });

    it("trie par alpha, classe, arrivée et activité", () => {
        expect(sortDirectoryMembers(SAMPLE, "alpha").map((m) => m.displayName)).toEqual(["Ardamine", "Éliott", "Zoé"]);
        expect(sortDirectoryMembers(SAMPLE, "classe").map((m) => m.classe)).toEqual(["Cra", "Eniripsa", "Iop"]);
        expect(sortDirectoryMembers(SAMPLE, "recent").map((m) => m.id)).toEqual(["2", "3", "1"]);
        expect(sortDirectoryMembers(SAMPLE, "activity").map((m) => m.id)).toEqual(["1", "2", "3"]);
        expect(SAMPLE.map((m) => m.id)).toEqual(["1", "2", "3"]);
    });
});

describe("annuaire — définition du staff (RBAC)", () => {
    it("reconnaît uniquement les permissions staff/system canoniques, jamais les rôles de module", () => {
        for (const perm of [PERMISSIONS.STAFF_MEMBER_MGMT, PERMISSIONS.STAFF_TICKETS, PERMISSIONS.STAFF_SCHEDULED_POLLS, PERMISSIONS.SYSTEM_GOD]) {
            expect(STAFF_PERMISSION_IDS).toContain(perm);
            expect(hasStaffPermission([perm]), perm).toBe(true);
        }
        // Retour bêta 28/12 : ces permissions opérationnelles marquaient tout l'annuaire Staff.
        for (const perm of [
            PERMISSIONS.MISSIONS_OFFICER,
            PERMISSIONS.COMMUNITY_MOD,
            PERMISSIONS.CHALLENGES_MANAGE,
            PERMISSIONS.GAME_MODERATE,
            PERMISSIONS.RAID_OFFICER,
            PERMISSIONS.POINTS_MANAGE,
            PERMISSIONS.MARKET_MODERATE,
            "admin:access",
        ]) {
            expect(hasStaffPermission([perm]), perm).toBe(false);
        }
        expect(hasStaffPermission([PERMISSIONS.DASHBOARD_LOGIN, PERMISSIONS.COMMUNITY_ACCESS])).toBe(false);
        expect(hasStaffPermission(null)).toBe(false);
    });

    it("getGuildMembers aligne staff/admin sur getUserContext (sans alias admin:access)", () => {
        const source = codeOnly("src/server/actions/profile-actions.ts");
        expect(source).toContain("staffRoleIds");
        expect(source).toContain("hasStaffPermission");
        expect(source).toContain("isStaff,");
        expect(source).toContain("ownerId");
        const guildMembersSource = source.slice(source.indexOf("export async function getGuildMembers"));
        expect(guildMembersSource).not.toContain("admin:access");
    });
});

describe("annuaire — cartes iso + Gouache", () => {
    it("la page passe sous la portée Gouache avec son illustration", () => {
        const page = codeOnly(PAGE);
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("da-annuaire-page");
        expect(page).toContain("gouache");
        expect(page).toContain("/assets/illustrations/annuaire/entete-annuaire.webp");
        expect(existsSync(ILLUSTRATION)).toBe(true);
        const bytes = readFileSync(ILLUSTRATION);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(statSync(ILLUSTRATION).size).toBeGreaterThan(5_000);
    });

    it("la carte a quatre zones iso et garde le contrat lecture seule + assets réels", () => {
        const card = codeOnly(CARD);
        expect(card).toContain("da-member-card");
        for (const zone of ["da-member-head", "da-member-jobs", "da-member-status", "da-member-foot"]) {
            expect(card, `zone absente : ${zone}`).toContain(zone);
        }
        expect(card).toMatch(/if \(readOnly\) return <>\{children\}<\/>;/);
        expect(card).toContain("FACTION_EMBLEM");
        expect(card).toContain("Aucun métier");
        for (const rule of ["isMemberOnline", "isMemberOnVacation", "isMemberUpcomingVacation", "isMemberOnTrial"]) {
            expect(card, `règle partagée absente : ${rule}`).toContain(rule);
        }
        expect(card).toContain("nowMs");
    });

    it("le CSS iso est scopé Gouache et les quatre zones ont une hauteur fixe", () => {
        const css = read("src/app/da-wakfu.css");
        expect(css).not.toMatch(/^\.da-annuaire-/m);
        expect(css).not.toMatch(/^\.da-member-/m);
        for (const zone of ["head", "jobs", "status", "foot"]) {
            const re = new RegExp(`\\[data-da="wakfu"\\] \\.da-member-${zone} \\{[^}]*\\bheight: \\d+px;`);
            expect(css, `hauteur fixe absente : ${zone}`).toMatch(re);
        }
        expect(css).not.toMatch(/\.da-member-(head|jobs|status|foot) \{[^}]*min-height/);
    });

    it("l'annuaire branche recherche accentuée, statuts, tri et pagination douce", () => {
        const directory = codeOnly(DIRECTORY);
        expect(directory).toContain("matchesDirectorySearch");
        expect(directory).toContain("matchesDirectoryStatus");
        expect(directory).toContain("sortDirectoryMembers");
        expect(directory).toContain("visibleCount");
        expect(directory).toContain("PAGE_SIZE");
        expect(directory).toContain("Voir plus");
        for (const anchor of ['data-tour="annuaire-grid"', 'data-tour="annuaire-filters"', 'data-tour="annuaire-search"']) {
            expect(directory).toContain(anchor);
        }
    });
});
