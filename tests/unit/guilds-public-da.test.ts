/**
 * Annuaire public `/guilds` — garde de la DA Gouache Wakfu et de la navbar commune.
 *
 * Constat bêta : `/guilds` restait sur l'ancienne couche `registre`/`reg-*`
 * (fond noir, typo et palette différentes) et son `PublicHeader` portait un
 * lien « Retour à l'accueil » supplémentaire, à rebours de `/bestiaire`,
 * `/boss` et `/guides`.
 *
 * Cette garde verrouille l'alignement sans toucher à la logique serveur :
 *  - plus de classes legacy `registre`/`reg-*` ;
 *  - même `PublicHeader` que les pages publiques sœurs (`surface="wakfu"`, sans `backHref`) ;
 *  - shell, hero et assets officiels de la DA ;
 *  - aucun motif hors DA ni largeur fixe qui déborde ;
 *  - conservation de l'i18n, des métadonnées SEO et des cibles de liens.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

const PAGE = "src/app/guilds/page.tsx";
const GUILD_PUBLIC_VIEW = "src/app/guilds/[guildId]/_components/guild-public-view.tsx";
const PRIVATE_GUILD_VIEW = "src/app/guilds/[guildId]/_components/private-guild-view.tsx";
const HERO = "src/components/public/PublicEncyclopedieHero.tsx";
const SCENE = "public/assets/landing/communaute-camp.webp";

const HORS_DA = [
    "font-black",
    "uppercase",
    "italic",
    "rounded-2xl",
    "rounded-3xl",
    "rounded-xl",
    "shadow",
    "bg-gradient-to-",
    "backdrop-blur",
    "glass-premium",
    "animate-",
    "blur-[",
];

const PALETTE_EN_DUR =
    /(?:bg|text|border|from|via|to)-(?:black|white|zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)\b/;

describe("annuaire public /guilds — DA Gouache et navbar commune", () => {
    it("ne garde aucune classe legacy registre/reg-*", () => {
        const page = codeOnly(PAGE);
        expect(page).not.toMatch(/\bregistre\b/);
        expect(page).not.toMatch(/\breg-[a-z]/);
    });

    it("utilise le même PublicHeader que /bestiaire et /guides, sans retour superflu", () => {
        const page = codeOnly(PAGE);
        expect(page).toContain("activePage=\"annuaire\"");
        expect(page).toContain("surface=\"wakfu\"");
        expect(page).toContain("user={session?.user}");
        expect(page).toContain("isMember={userContext.isMember}");
        expect(page).not.toContain("backHref");
        expect(page).not.toContain("backLabel");
        expect(page).not.toContain("guildsPage.backHome");

        // `annuaire` est bien résolu vers l'entrée « Guildes » de la barre commune.
        const header = codeOnly("src/components/layout/public-header.tsx");
        expect(header).toMatch(/activePage === "annuaire"[\s\S]{0,80}return "guildes"/);
    });

    it("passe sous la portée Gouache avec filtres, hero et pied de page communs", () => {
        const page = codeOnly(PAGE);
        expect(page).toContain("data-da=\"wakfu\"");
        expect(page).toContain("data-block=\"emeraude\"");
        expect(page).toContain("da-public");
        expect(page).toContain("da-grain");
        expect(page).toContain("DaWakfuFilters");
        expect(page).toContain("PublicEncyclopedieHero");
        expect(page).toContain("GalacticFooter");
        expect(page).toContain("sceneSrc=\"/assets/landing/communaute-camp.webp\"");
        expect(existsSync(SCENE)).toBe(true);
        expect(codeOnly(HERO)).toContain("da-public-hero");
    });

    it("affiche les assets officiels et les badges de l'annuaire", () => {
        const page = codeOnly(PAGE);
        expect(page).toContain("GuildEmblem");
        expect(page).toContain("getDofusServerImage");
        expect(page).toContain("t.guildsPage.myGuildBadge");
        expect(page).toContain("t.guildsPage.recruitmentOpen");
        expect(page).toContain("t.guildsPage.recruitmentClosed");
        expect(page).toContain("da-landing-tag");
    });

    it("n'introduit aucun motif hors DA ni couleur en dur", () => {
        const page = codeOnly(PAGE);
        for (const motif of HORS_DA) {
            expect(page, `motif hors DA : ${motif}`).not.toContain(motif);
        }
        expect(page, "palette Tailwind en dur").not.toMatch(PALETTE_EN_DUR);
    });

    it("reste responsive sans largeur fixe ni tableau qui déborde", () => {
        const page = codeOnly(PAGE);
        expect(page).not.toContain("overflow-x-auto");
        expect(page).not.toMatch(/\bw-\[\d+px\]/);
        expect(page).not.toMatch(/\bmin-w-\[\d+px\]/);
        expect(page).toMatch(/grid-cols-1[\s\S]{0,120}sm:grid-cols-2/);
        expect(page).toContain("min-w-0");
        expect(page).toContain("break-words");
    });

    it("conserve l'i18n, les métadonnées SEO et la logique serveur de l'annuaire", () => {
        const page = codeOnly(PAGE);
        for (const key of [
            "title: { absolute:",
            "canonical:",
            "openGraph:",
            "getPublicGuilds",
            "await auth()",
            "getUserContext",
            "getUserGuilds",
            "myGuildIds",
            "getGuildSlug",
            "t.guildsPage.title",
            "t.guildsPage.subtitle",
            "t.guildsPage.emptyTitle",
            "t.guildsPage.emptyDesc",
            "t.guildsPage.viewProfile",
            "t.guildsPage.dashboardCta",
            "/dashboard/${guild.discordGuildId}",
            "/guilds/${getGuildSlug(guild)}",
        ]) {
            expect(page, `attendu conservé : ${key}`).toContain(key);
        }
    });

    it("aligne la navbar des fiches de guilde sur l'annuaire", () => {
        const publicView = codeOnly(GUILD_PUBLIC_VIEW);
        expect(publicView).toContain("activePage=\"annuaire\"");
        expect(publicView).not.toContain("backHref");
        expect(publicView).not.toContain("backLabel");

        const privateView = codeOnly(PRIVATE_GUILD_VIEW);
        expect(privateView).toContain("activePage=\"annuaire\"");
    });
});
