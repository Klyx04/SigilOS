/**
 * Hub « La Guilde » — Gouache, état-major Discord, onboarding Bienvenue, règlement chapitré.
 *
 * Gardes de comportement :
 *  - règles pures : sommaire/chapitres du règlement, résolution des pseudos staff → avatars Discord,
 *    mise en forme du manifeste ;
 *  - action d'aperçu Bienvenue : membre obligatoire, aucune lecture DB pour un non-membre ;
 *  - sources : Gouache + illustration, plus de slop dans le feed Bienvenue, onglet Bienvenue enrichi.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";

const { mockDb, mockGetUserContext } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { findMany: vi.fn(), findFirst: vi.fn() },
    },
    mockGetUserContext: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));

import { parseManifesto, splitRulesIntoChapters, slugifyRuleHeading } from "@/lib/presentation-display";
import { normalizeStaffName, resolveStaffDirectory } from "@/lib/guild-staff";
import { getGuildHubOverview, resolveGuildStaffDirectory } from "@/server/actions/guild-hub-actions";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

const HUB = "src/app/dashboard/[guildId]/guild-hub";
const ILLUSTRATION = "public/assets/illustrations/guilde/entete-guilde.webp";

beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserContext.mockResolvedValue({
        isAuthenticated: true,
        isMember: true,
        id: "user-1",
        canViewWelcome: true,
        canViewPresentation: true,
        canViewAvailability: true,
        canManageCalendar: false,
        isAdmin: false,
    });
    mockDb.guildConfig.findUnique.mockResolvedValue({
        id: "guild-cuid",
        discordGuildId: "123456789012345678",
        name: "STELLIUM",
        presentationDiscord: "https://discord.gg/stellium",
    });
    mockDb.userProfile.findFirst.mockResolvedValue({
        pseudoDofus: "Wylan",
        classe: "Iop",
        introduction: "Bonjour",
        objectifs: null,
        availability: { lundi: ["soir"] },
        preferredActivities: ["pvp"],
        hasSeenWelcome: true,
    });
    mockDb.userProfile.findMany.mockResolvedValue([
        {
            id: "profile-1",
            pseudoDofus: "Wylan",
            discordNickname: "Wylan",
            classe: "Iop",
            createdAt: new Date("2026-12-20T10:00:00.000Z"),
            user: { name: "Wylan", image: "https://cdn.discordapp.com/avatars/1/a.png" },
        },
    ]);
});

describe("guilde — règles pures (règlement & manifeste)", () => {
    it("découpe le règlement en chapitres h2, avec ancres uniques et introduction", () => {
        const html =
            "<p>Préambule</p><h2>🤝 1. Esprit de la guilde</h2><p>Respect.</p><h2>🌱 Recrutement &amp; essai</h2><ul><li>Essai</li></ul>";
        const result = splitRulesIntoChapters(html);
        expect(result.introHtml).toContain("Préambule");
        expect(result.chapters).toHaveLength(2);
        expect(result.chapters[0].id).toBe("1-esprit-de-la-guilde");
        expect(result.chapters[0].title).toBe("🤝 1. Esprit de la guilde");
        expect(result.chapters[0].html).toContain(`<h2 id="${result.chapters[0].id}"`);
        expect(result.chapters[1].id).toBe("recrutement-essai");
        expect(result.chapters[1].html).toContain("<li>Essai</li>");
    });

    it("gère les titres en double, accents et absence de h2", () => {
        expect(slugifyRuleHeading("Éthique & respect !")).toBe("ethique-respect");
        const doubled = splitRulesIntoChapters("<h2>Règles</h2><p>a</p><h2>Règles</h2><p>b</p>");
        expect(doubled.chapters.map((c) => c.id)).toEqual(["regles", "regles-2"]);
        const tripled = splitRulesIntoChapters("<h2>Règles</h2><h2>Règles</h2><h2>Règles 2</h2>");
        expect(new Set(tripled.chapters.map((c) => c.id)).size).toBe(3);
        expect(tripled.chapters.map((c) => c.id)).toEqual(["regles", "regles-2", "regles-2-2"]);
        const flat = splitRulesIntoChapters("<p>Tout est dit.</p>");
        expect(flat.chapters).toHaveLength(0);
        expect(flat.introHtml).toContain("Tout est dit.");
    });

    it("décode les entités HTML en une seule passe (pas de double-décodage)", () => {
        const decoded = splitRulesIntoChapters("<h2>A &amp;lt; B &amp; C &#39;ok&#39;</h2>");
        expect(decoded.chapters[0].title).toBe("A &lt; B & C 'ok'");
    });

    it("met en forme le manifeste en paragraphes et puces lisibles", () => {
        const blocks = parseManifesto("La guilde est née en 2024.\n\n- Missions\n- Raids\n\nBon jeu !");
        expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "list", "paragraph"]);
        expect(blocks[1]).toEqual({ kind: "list", items: ["Missions", "Raids"] });
    });
});

describe("guilde — état-major Discord résolu par pseudo", () => {
    it("normalise les pseudos (accents, casse, suffixe de rôle) et retrouve l'avatar", () => {
        expect(normalizeStaffName("Wylàn (LEAD)")).toBe("wylan");
        const directory = resolveStaffDirectory(
            ["Wylan", "Ardamine (STAFF)", "Inconnu"],
            [
                { pseudoDofus: "Wylàn", discordNickname: "Wylan", user: { name: "Wylan", image: "https://cdn/1.png" } },
                { pseudoDofus: null, discordNickname: "Ardamine", user: { name: "Ardamine", image: "https://cdn/2.png" } },
                { pseudoDofus: "Autre", discordNickname: "Autre", user: { name: "Autre", image: "https://cdn/3.png" } },
            ],
        );
        expect(directory.Wylan).toMatchObject({ name: "Wylàn", image: "https://cdn/1.png" });
        expect(directory["Ardamine (STAFF)"]).toMatchObject({ name: "Ardamine", image: "https://cdn/2.png" });
        expect(directory.Inconnu).toBeUndefined();
    });

    it("le rendu de la présentation consomme l'annuaire staff et réduit l'emblème", () => {
        const source = codeOnly(`${HUB}/_components/presentation-content.tsx`);
        expect(source).toContain("resolveGuildStaffDirectory");
        expect(source).toContain("staffDirectory");
        expect(source).toMatch(/size=\{5[0-9]\}/);
        expect(source).toContain("DiscordMark");
        expect(source).not.toContain("isInternalRulesEmpty");
        expect(source).not.toContain("reglement-titre");
    });
});

describe("guilde — Bienvenue & Règlement Gouache", () => {
    it("l'action d'aperçu Bienvenue refuse un non-membre avant toute lecture DB", async () => {
        mockGetUserContext.mockResolvedValue({ isAuthenticated: false, isMember: false });
        const res = await getGuildHubOverview("123456789012345678");
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
        expect(mockDb.userProfile.findFirst).not.toHaveBeenCalled();
    });

    it("refuse l'aperçu Bienvenue sans canViewWelcome (même avec canViewPresentation)", async () => {
        mockGetUserContext.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            id: "user-1",
            canViewWelcome: false,
            canViewPresentation: true,
        });
        const res = await getGuildHubOverview("123456789012345678");
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
    });

    it("réserve l'annuaire d'avatars de l'état-major à canViewPresentation", async () => {
        mockGetUserContext.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            canViewPresentation: false,
            canViewWelcome: true,
        });
        const denied = await resolveGuildStaffDirectory("123456789012345678", ["Wylan"]);
        expect(denied).toEqual({ success: false, directory: {} });
        expect(mockDb.userProfile.findMany).not.toHaveBeenCalled();

        mockGetUserContext.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            canViewPresentation: true,
        });
        const allowed = await resolveGuildStaffDirectory("123456789012345678", [" Wylan "]);
        expect(allowed.success).toBe(true);
        expect(allowed.directory.Wylan).toMatchObject({ name: "Wylan" });
    });

    it("renvoie les derniers arrivants et les étapes d'onboarding du membre", async () => {
        const res = await getGuildHubOverview("123456789012345678");
        expect(res.success).toBe(true);
        expect(res.data?.guildName).toBe("STELLIUM");
        expect(res.data?.recentMembers).toHaveLength(1);
        expect(res.data?.recentMembers[0]).toMatchObject({ displayName: "Wylan", classe: "Iop" });
        expect(res.data?.onboarding.find((step) => step.id === "profil")?.done).toBe(true);
        expect(res.data?.onboarding.find((step) => step.id === "dispos")?.done).toBe(true);
    });

    it("la page et le hub passent sous la portée Gouache avec illustration", () => {
        const page = codeOnly(`${HUB}/page.tsx`);
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("da-guilde-page");
        expect(page).toContain("gouache");
        expect(page).toContain(IllustrationPath());
        expect(page).toContain("WelcomeOverview");
        expect(existsSync(ILLUSTRATION)).toBe(true);
        const bytes = readFileSync(ILLUSTRATION);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(statSync(ILLUSTRATION).size).toBeGreaterThan(5_000);
    });

    it("le règlement a un sommaire sticky et des chapitres en panneaux, sans casser le contrat existant", () => {
        const reglement = codeOnly(`${HUB}/_components/reglement-content.tsx`);
        expect(reglement).toContain("splitRulesIntoChapters");
        expect(reglement).toContain("<aside");
        expect(reglement).toContain("lg:sticky");
        expect(reglement).toContain("da-guilde-toc");
        expect(reglement).toContain("da-guilde-panel");
        expect(reglement).toContain("<DocContent");
        expect(reglement).toContain("isInternalRulesEmpty");
        expect(reglement).toContain("Invisible de l");
    });

    it("le feed Bienvenue est en Gouache (plus de slop mesuré)", () => {
        const feed = codeOnly(`${HUB}/../welcome/_components/welcome-feed-client.tsx`);
        for (const forbidden of ["rounded-2xl", "shadow-lg", "shadow-xl", "font-black", "backdrop-blur", "bg-warning/5", "animate-"]) {
            expect(feed, forbidden).not.toContain(forbidden);
        }
        expect(feed).toContain("da-guilde-post");
    });
});

function IllustrationPath() {
    return "/assets/illustrations/guilde/entete-guilde.webp";
}
