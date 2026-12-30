/**
 * Quête Ocre déplacée dans le profil + registre Metamob — verrou de non-régression.
 *
 * Couvre :
 *  - le retrait du module de guilde `ocre` (registre, RBAC `canViewOcre`, navigation, tour) ;
 *  - la redirection `/quete-ocre` → `/profile?tab=ocre` (recherche conservée) ;
 *  - le nouvel onglet profil (registre Metamob, progression, pierres, échanges entre guildeux) ;
 *  - les écarts code↔doc API Metamob corrigés le 30/12/2026 (Kralove nullable, limite matches 50,
 *    pagination complète des quêtes, clés déchiffrées, clé API opaque).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { MODULE_GROUPS } from "@/lib/module-catalog";
import { DEFAULT_MODULES } from "@/lib/module-types";
import { GUILD_MODULE_LABELS, PERMISSION_DETAILS, PERMISSIONS } from "@/lib/permissions";
import { resolveProfileTab } from "@/lib/profile-tabs";

const { mockRedis } = vi.hoisted(() => ({
    mockRedis: {
        get: vi.fn(async () => null),
        set: vi.fn(async () => "OK"),
    },
}));

vi.mock("@/lib/redis", () => ({ redis: mockRedis }));

import {
    getConversations,
    getKralamoureEventDetails,
    getKralamoureEvents,
    getQuestMatches,
    getSelfQuestDetails,
} from "@/lib/metamob-client";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const codeOnly = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function jsonResponse(data: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => data,
        text: async () => JSON.stringify(data),
    } as unknown as Response;
}

const SERVER = {
    id: 1,
    name: "Draconiros",
    community: "France",
    game_version: { id: 1, name: "Dofus (Unity)" },
};

const MONSTER = (id: number) => ({
    id,
    name: { fr: `Monstre ${id}`, en: `Monster ${id}`, es: `Monstruo ${id}` },
    image: `${id}.png`,
    level_min: 1,
    level_max: 10,
    type: { id: 3, name: { fr: "archimonstre", en: "archmonster", es: "archimonstruo" } },
    step: 1,
    quantity: 1,
    want: 0,
    offer: 0,
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

describe("module de guilde « Quête Ocre » — retiré proprement", () => {
    it("n'est plus dans le catalogue, le registre, les permissions ni le RBAC", () => {
        const keys = MODULE_GROUPS.flatMap((group) => group.modules.map((module) => module.key));
        expect(keys).not.toContain("ocre");
        expect("ocre" in DEFAULT_MODULES).toBe(false);
        expect(read("src/lib/module-types.ts")).not.toContain('| "ocre"');
        expect(read("src/lib/module-catalog.ts")).not.toContain('key: "ocre"');
        expect(read("src/server/actions/module-actions.ts")).not.toContain("ocre: z.boolean");
        expect(read("src/server/actions/module-actions.ts")).not.toContain("dbModules.ocre");
        expect(read("src/server/actions/user-actions.ts")).not.toContain("canViewOcre");
        expect(read("src/server/actions/user-actions.ts")).not.toContain("mod?.ocre");
        expect(GUILD_MODULE_LABELS).not.toHaveProperty("ocre");
        expect(PERMISSION_DETAILS[PERMISSIONS.GAME_VIEW].modules).not.toContain("Ocre");
        expect(read("src/lib/permissions.ts")).not.toContain('"ocre"');
    });

    it("la colonne GuildModules.ocre reste en base (aucune migration destructive)", () => {
        const model = read("prisma/schema.prisma").match(/model GuildModules \{[\s\S]*?\n\}/)?.[0] ?? "";
        expect(model).toContain("disabledByGod");
        expect(model).toMatch(/\bocre\s+Boolean/);
        expect(read("src/lib/module-types.ts")).not.toContain("RETIRED_MODULE_KEYS");
    });

    it("plus aucune entrée de navigation, tour ou admin modules pour le module retiré", () => {
        const files = [
            "src/components/layout/app-sidebar.tsx",
            "src/components/layout/galactic-header.tsx",
            "src/components/layout/command-menu.tsx",
            "src/components/tour/tour-provider.tsx",
            "src/components/tour/module-tour-replay-button.tsx",
            "src/app/dashboard/[guildId]/admin/modules/_components/modules-client.tsx",
            "src/components/admin/onboarding-blocker-modal.tsx",
            "src/app/god/guilds/[id]/god-guild-modules-client.tsx",
        ];
        for (const file of files) {
            const code = read(file);
            expect(code, `${file} cite encore /quete-ocre`).not.toContain("/quete-ocre");
            expect(code, `${file} cite encore le module ocre`).not.toMatch(/module:\s*"ocre"|\bocre:\s*true/);
        }
        expect(read("src/components/layout/app-sidebar.tsx")).not.toContain("canViewOcre");
        expect(read("src/lib/docs-modules.ts")).not.toContain('ocre: { member: "quete-ocre" }');
    });

    it("l'ancienne page /quete-ocre redirige vers l'onglet profil en gardant la recherche", () => {
        const page = read("src/app/dashboard/[guildId]/quete-ocre/page.tsx");
        expect(page).toContain("redirect(`/dashboard/${guildId}/profile?${target.toString()}`)");
        expect(page).toContain('new URLSearchParams({ tab: "ocre" })');
        expect(page).toContain('target.set("search"');
        expect(read("src/app/dashboard/[guildId]/archimonstres/page.tsx")).toContain("profile?tab=ocre");
    });

    it("les notifications, embeds Discord, liens DofusDex et recherche pointent vers le profil", () => {
        const actions = codeOnly(read("src/server/actions/ocre-actions.ts"));
        expect(actions).not.toContain("/quete-ocre");
        expect(actions).toContain("/profile?tab=ocre");
        expect(read("src/server/actions/search-actions.ts")).toContain("/profile?tab=ocre");
        expect(read("src/app/dashboard/[guildId]/quetes-dofus/[dofusSlug]/page.tsx")).toContain("/profile?tab=ocre");
        expect(read("src/app/api/discord/interactions/route.ts")).toContain("/profile?tab=ocre");
        expect(read("src/components/profile/profile-ocre-tab.tsx")).not.toContain("/quete-ocre");
    });
});

describe("onglet « Quête Ocre » du profil personnel", () => {
    it("la table des onglets résout ocre / metamob / ancienne clé", () => {
        expect(resolveProfileTab("ocre")).toBe("ocre");
        expect(resolveProfileTab("metamob")).toBe("ocre");
        expect(resolveProfileTab("quete-ocre")).toBe("ocre");
    });

    it("le bento ne porte plus MetamobLink dans Synthèse mais dans l'onglet ocre", () => {
        const bento = read("src/components/profile/profile-bento-grid.tsx");
        expect(bento).toContain("<ProfileOcreTab");
        expect(bento).toContain('TabsContent value="ocre"');
        expect(bento).not.toContain('import { MetamobLink } from "./metamob-link"');
        expect(bento).not.toContain("canViewOcre");
        // Le registre Metamob reste monté dans l'onglet dédié (composant ProfileOcreTab).
        const tab = read("src/components/profile/profile-ocre-tab.tsx");
        expect(tab).toContain("getMyOcreProgress");
        expect(tab).toContain("<MetamobLink");
        expect(tab).toContain("<OcreSoulStonesCard");
        expect(tab).toContain("<OcreDashboard");
        expect(tab).toContain("<NotLinkedState");
        expect(tab).toContain("<OcreSyncButton");
    });

    it("le registre Metamob affiche pseudo, vérifié, dernière synchro et progression/pierres", () => {
        const link = read("src/components/profile/metamob-link.tsx");
        expect(link).toContain("Vérifié");
        expect(link).toContain("buildOcrePlan(toOcrePanelData(progressData))");
        expect(link).toContain("progressData.stats.archis");
        expect(link).toContain("progressData.stats.bosses");
        expect(link).toContain("Changer de quête");
        expect(link).toContain("Réglages Expert");
        expect(link).toContain("switchOcreQuest");
    });

    it("la recherche/échange entre guildeux reste câblée (modale, inbox, annuaire)", () => {
        const dashboard = read("src/components/ocre/ocre-dashboard.tsx");
        expect(dashboard).toContain("<OcreExchangeModal");
        expect(dashboard).toContain("<OcreTradeInbox");
        expect(dashboard).toContain("<OcreGuildDirectory");
        expect(dashboard).toContain("getGuildExchangeMap");
        expect(dashboard).toContain("findMonsterOwnersAction");
        expect(read("src/components/ocre/ocre-guild-directory.tsx")).toContain("getGuildMetamobDirectory");
    });

    it("les actions Ocre sont gardées par l'appartenance guilde (plus de canViewOcre ni COMMUNITY_ACCESS)", () => {
        const src = read("src/server/actions/ocre-actions.ts");
        expect(src).not.toContain("canViewOcre");
        expect(src).not.toContain("PERMISSIONS.COMMUNITY_ACCESS");
        expect(src).toContain("isGuildMemberContext");
        expect(src).not.toContain("exactement 64 caractères");
        for (const rl of [
            "ocre:unlink:",
            "ocre:switch:",
            "ocre:settings:",
            "ocre:tradeparams:",
            "ocre:bulk:",
            "ocre:trade:accept:",
            "ocre:map:",
            "ocre:owners:",
            "ocre:directory:",
        ]) {
            expect(src, `rate limit manquant : ${rl}`).toContain(rl);
        }
    });
});

describe("API Metamob — écarts code↔doc corrigés", () => {
    it("Kralove accepte creator / username null (comptes supprimés ou bloqués)", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                jsonResponse({
                    data: [
                        {
                            id: 1,
                            event_datetime: "2026-12-30T20:00:00Z",
                            description: "Kralove",
                            creator: null,
                            server: SERVER,
                        },
                    ],
                    pagination: { total: 1, limit: 50, offset: 0 },
                })
            )
        );
        const events = await getKralamoureEvents({ guildApiKey: "k" });
        expect(events).toHaveLength(1);
        expect(events[0].creator).toBe("");

        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                jsonResponse({
                    data: {
                        id: 1,
                        event_datetime: "2026-12-30T20:00:00Z",
                        description: "Kralove",
                        creator: null,
                        server: SERVER,
                        participants: [{ username: null, character_count: 1 }],
                        messages: [{ username: null, content: "présent", created_at: "2026-12-30T19:00:00Z" }],
                    },
                })
            )
        );
        const details = await getKralamoureEventDetails(1, { guildApiKey: "k" });
        expect(details.creator).toBe("");
        expect(details.participants?.[0]?.username).toBe("");
        expect(details.messages?.[0]?.username).toBe("");
    });

    it("matches plafonne `limit` à 50 et n'envoie jamais direction/active_within_days", async () => {
        const fetchMock = vi.fn(async () =>
            jsonResponse({ data: [], pagination: { total: 0, limit: 50, offset: 0 } })
        );
        vi.stubGlobal("fetch", fetchMock);
        await getQuestMatches("quete-ocre", { guildApiKey: "k", limit: 200, minParallelQuests: 3, onlyPossibleTrades: true });
        const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
        expect(url).toContain("limit=50");
        expect(url).not.toContain("limit=200");
        expect(url).toContain("min_parallel_quests=3");
        expect(url).toContain("only_possible_trades=1");
        expect(url).not.toContain("direction=");
        expect(url).not.toContain("active_within_days=");
    });

    it("conversations : un seul `limit` dans l'URL (max 50), pas de doublon", async () => {
        const fetchMock = vi.fn(async () =>
            jsonResponse({ data: [], pagination: { total: 0, limit: 50, offset: 0 } })
        );
        vi.stubGlobal("fetch", fetchMock);
        await getConversations("k", { limit: 100, offset: 5 });
        const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
        expect(url.searchParams.getAll("limit")).toEqual(["50"]);
        expect(url.searchParams.get("offset")).toBe("5");
    });

    it("getSelfQuestDetails pagine TOUTES les pages (limite 200/page)", async () => {
        const page1 = Array.from({ length: 200 }, (_, i) => MONSTER(i + 1));
        const page2 = Array.from({ length: 50 }, (_, i) => MONSTER(i + 201));
        const fetchMock = vi.fn(async (input: unknown) => {
            const url = String(input);
            const offset = Number(new URL(url).searchParams.get("offset") ?? 0);
            return jsonResponse({
                data: {
                    slug: "quete-ocre",
                    character_name: "Perso",
                    current_step: 3,
                    parallel_quests: 1,
                    server: SERVER,
                    quest_template: { id: 1, monster_count: 250, step_count: 18 },
                    monsters: offset === 0 ? page1 : page2,
                    pagination: { total: 250, limit: 200, offset },
                },
            });
        });
        vi.stubGlobal("fetch", fetchMock);
        const details = await getSelfQuestDetails("pseudo", "quete-ocre", "k", { limit: 200, status: "all" });
        expect(details.monsters).toHaveLength(250);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        const firstUrl = String((fetchMock.mock.calls[0] as unknown[])[0]);
        expect(firstUrl).not.toContain("status=all");
        const secondUrl = String((fetchMock.mock.calls[1] as unknown[])[0]);
        expect(secondUrl).toContain("offset=200");
        expect(details.pagination.total).toBe(250);
    });

    it("la référence documentaire signale la vérification du 30/12/2026 et les corrections", () => {
        const doc = read("docs/reference/METAMOB-API.md");
        expect(doc).toContain("30/12/2026");
        expect(doc).toContain("opaque");
        expect(doc).toContain("limit` max **50**");
        expect(doc).toContain("peuvent être `null`");
    });
});

describe("composants supprimés / nettoyés", () => {
    it("l'ancien widget Kralamoure du module Ocre (doublon du widget Ressources) est supprimé", () => {
        expect(existsSync(path.join(ROOT, "src/components/ocre/kralamoure-widget.tsx"))).toBe(false);
        expect(read("src/components/ocre/index.ts")).not.toContain("KralamoureWidget");
        expect(existsSync(path.join(ROOT, "src/components/ressources/KralamoureWidget.tsx"))).toBe(true);
    });
});
