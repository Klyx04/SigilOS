/**
 * Notifications — lot N-2/N-3 « produit, fiabilité, perf ».
 *
 * Ce que ce test protège :
 *  ① la table exhaustive `NotificationType → NotificationCategory` (plus de devinette par titre)
 *     et les préférences réellement respectées (dont `succes`, `paliers`, `dofus`, `objectifs`) ;
 *  ② la boîte compte : pagination bornée, suppression unitaire / totale scopées `userId` + `guildId: null` ;
 *  ③ le fan-out changelog : dédup au retry, lien vers la page guilde / l'entrée, purge à la suppression ;
 *  ④ `getUnreadNotifications` : un seul `getUserContext`, appartenance vérifiée avant le cache ;
 *  ⑤ le polling unique partagé, la pause onglet caché, l'accessibilité de la cloche et ActivityToaster.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NotificationCategory, NotificationType } from "@prisma/client";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn() }));
vi.mock("@/server/public-account", () => ({ getPublicSession: vi.fn() }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: vi.fn() }));
vi.mock("@/server/actions/super-admin-actions", () => ({ isSuperAdmin: vi.fn() }));

const { mockDb, mockRedis } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { findUnique: vi.fn() },
        notification: {
            create: vi.fn(),
            createMany: vi.fn(),
            findMany: vi.fn(),
            count: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        user: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
        changelogEntry: { delete: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    },
    mockRedis: {
        get: vi.fn(),
        set: vi.fn(),
        del: vi.fn(),
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/redis", () => ({ redis: mockRedis }));

import { auth } from "@/auth";
import { rateLimit } from "@/lib/ratelimit";
import { getUserContext } from "@/server/actions/user-actions";
import { getPublicSession } from "@/server/public-account";
import { isSuperAdmin } from "@/server/actions/super-admin-actions";
import {
    NOTIFICATION_TYPE_CATEGORY,
    createNotification,
    resolveNotificationCategory,
} from "@/server/notifications/create";
import { shouldNotifyGuildActivity } from "@/lib/guild-activity";
import {
    clearAccountNotifications,
    deleteAccountNotification,
    loadMoreAccountNotifications,
} from "@/server/actions/account-notification-actions";
import {
    buildChangelogNotificationLink,
    notifyChangelogPublished,
    purgeChangelogNotifications,
} from "@/server/changelog-notifications";
import { deleteChangelogEntry } from "@/server/actions/changelog-actions";
import { getUnreadNotifications } from "@/server/actions/notification-actions";

const mockedAuth = auth as unknown as ReturnType<typeof vi.fn>;
const mockedRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>;
const mockedCtx = getUserContext as unknown as ReturnType<typeof vi.fn>;
const mockedSession = getPublicSession as unknown as ReturnType<typeof vi.fn>;
const mockedIsSuperAdmin = isSuperAdmin as unknown as ReturnType<typeof vi.fn>;

const ROOT = process.cwd();
const read = (file: string) => readFileSync(resolve(ROOT, file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({ user: { id: "user-1" } });
    mockedCtx.mockResolvedValue({ isMember: true, isAdmin: false });
    mockedSession.mockResolvedValue({ userId: "user-1" });
    mockedIsSuperAdmin.mockResolvedValue(false);
    mockedRateLimit.mockResolvedValue({ success: true, remaining: 59, reset: Date.now() + 60_000 });
    mockRedis.get.mockResolvedValue(null);
    mockRedis.set.mockResolvedValue("OK");
    mockRedis.del.mockResolvedValue(1);
    mockDb.guildConfig.findUnique.mockResolvedValue(null);
    mockDb.userProfile.findUnique.mockResolvedValue(null);
    mockDb.notification.create.mockResolvedValue({ id: "n1" });
    mockDb.notification.createMany.mockResolvedValue({ count: 0 });
    mockDb.notification.findMany.mockResolvedValue([]);
    mockDb.notification.count.mockResolvedValue(0);
    mockDb.notification.updateMany.mockResolvedValue({ count: 1 });
    mockDb.notification.deleteMany.mockResolvedValue({ count: 1 });
    mockDb.user.findMany.mockResolvedValue([]);
    mockDb.changelogEntry.delete.mockResolvedValue({ id: "entry-1" });
});

describe("préférences et catégories", () => {
    it("la table type → catégorie est exhaustive et range les notifications métier hors SYSTEM", () => {
        const allTypes = Object.values(NotificationType);
        const allCategories = Object.values(NotificationCategory);

        expect(Object.keys(NOTIFICATION_TYPE_CATEGORY).sort()).toEqual([...allTypes].sort());
        for (const type of allTypes) {
            expect(allCategories, type).toContain(NOTIFICATION_TYPE_CATEGORY[type]);
        }

        const expected: Partial<Record<NotificationType, NotificationCategory>> = {
            MISSION_VALIDATED: "MISSION",
            MISSION_REJECTED: "MISSION",
            NEW_SUBMISSION_PENDING: "ADMIN_ALERT",
            EVENT_REMINDER: "EVENT",
            POLL_CREATED: "POLL",
            POLL_CLOSED: "POLL",
            SONGES_JOIN_REQUEST: "SONGES",
            ACHIEVEMENT_VALIDATED: "SUCCESS",
            ACHIEVEMENT_REJECTED: "SUCCESS",
            OCRE_TRADE_REQUEST: "OCRE",
            OCRE_TRADE_ACCEPTED: "OCRE",
            OCRE_TRADE_REJECTED: "OCRE",
            FINDER_JOIN_REQUEST: "DONJONS",
            FINDER_POST_FULL: "DONJONS",
            FINDER_POST_CLOSED: "DONJONS",
            MARKET_OFFER_RECEIVED: "MARKET",
        };
        for (const [type, category] of Object.entries(expected)) {
            expect(NOTIFICATION_TYPE_CATEGORY[type as NotificationType], type).toBe(category);
            expect(category).not.toBe("SYSTEM");
        }
    });

    it("une catégorie explicite prime et le titre ne devine plus la catégorie", async () => {
        expect(resolveNotificationCategory("SYSTEM_INFO", "DONJONS")).toBe("DONJONS");
        expect(resolveNotificationCategory("POLL_CREATED")).toBe("POLL");

        await createNotification(
            "user-1",
            NotificationType.SYSTEM_INFO,
            "Sondage : le titre contient un mot-clé",
            "Message",
            "/dashboard/guild-1",
            "guild-1",
        );

        const data = mockDb.notification.create.mock.calls[0][0].data;
        expect(data.category).toBe("SYSTEM");
    });

    it("respecte les préférences des types métier (dont succes)", async () => {
        const cases: Array<{
            prefs: Record<string, unknown>;
            type: NotificationType;
            category?: NotificationCategory;
            allowed: boolean;
        }> = [
            { prefs: { missions: false }, type: NotificationType.MISSION_VALIDATED, allowed: false },
            { prefs: { donjons: false }, type: NotificationType.SYSTEM_INFO, category: "DONJONS", allowed: false },
            { prefs: { events: false }, type: NotificationType.EVENT_REMINDER, allowed: false },
            { prefs: { polls: false }, type: NotificationType.POLL_CREATED, allowed: false },
            { prefs: { songes: false }, type: NotificationType.SONGES_JOIN_REQUEST, allowed: false },
            { prefs: { ocre: false }, type: NotificationType.OCRE_TRADE_REQUEST, allowed: false },
            { prefs: { admin_validations: false }, type: NotificationType.NEW_SUBMISSION_PENDING, allowed: false },
            { prefs: { succes: false }, type: NotificationType.ACHIEVEMENT_VALIDATED, allowed: false },
            { prefs: { succes: true }, type: NotificationType.ACHIEVEMENT_VALIDATED, allowed: true },
            { prefs: { succes: true }, type: NotificationType.EVENT_REMINDER, allowed: true },
            {
                prefs: { events: false, donjons: true },
                type: NotificationType.EVENT_REMINDER,
                category: "DONJONS",
                allowed: true,
            },
        ];

        for (const testCase of cases) {
            vi.clearAllMocks();
            mockDb.guildConfig.findUnique.mockResolvedValue(null);
            mockDb.userProfile.findUnique.mockResolvedValue({ notificationPrefs: testCase.prefs });
            mockDb.notification.create.mockResolvedValue({ id: "n1" });

            await createNotification(
                "user-1",
                testCase.type,
                "Titre",
                "Message",
                "/dashboard/guild-1",
                "guild-1",
                testCase.category,
            );

            expect(mockDb.notification.create.mock.calls.length, `${testCase.type}/${testCase.category ?? ""}`).toBe(
                testCase.allowed ? 1 : 0,
            );
        }
    });

    it("les interrupteurs d'activité de guilde succes/paliers/dofus/objectifs sont lus", () => {
        for (const kind of ["succes", "paliers", "dofus", "objectifs"] as const) {
            expect(shouldNotifyGuildActivity({ kind, prefs: { [kind]: false } }), kind).toBe(false);
            expect(shouldNotifyGuildActivity({ kind, prefs: { [kind]: true } }), kind).toBe(true);
            expect(shouldNotifyGuildActivity({ kind, prefs: {} }), kind).toBe(true);
        }
    });

    it("l'écran de réglages expose l'interrupteur succes", () => {
        const settings = read("src/components/profile/user-settings.tsx");
        expect(settings).toContain('"succes"');
        expect(settings).toContain("Succès validés");
    });
});

describe("boîte compte : pagination, suppression, tout effacer", () => {
    it("charge plus avec skip borné, scopé userId + guildId: null", async () => {
        const result = await loadMoreAccountNotifications(50);

        expect(result.success).toBe(true);
        const args = mockDb.notification.findMany.mock.calls[0][0];
        expect(args.where).toEqual({ userId: "user-1", guildId: null });
        expect(args.skip).toBe(50);
        expect(args.take).toBe(50);
    });

    it("refuse un skip hors bornes sans lire la base", async () => {
        const result = await loadMoreAccountNotifications(5001);

        expect(result.success).toBe(false);
        expect(mockDb.notification.findMany).not.toHaveBeenCalled();
    });

    it("refuse la pagination sans session", async () => {
        mockedSession.mockResolvedValue(null);

        const result = await loadMoreAccountNotifications(0);

        expect(result.success).toBe(false);
        expect(mockDb.notification.findMany).not.toHaveBeenCalled();
    });

    it("supprime une notification avec le scope compte uniquement", async () => {
        const result = await deleteAccountNotification("n1");

        expect(result.success).toBe(true);
        expect(mockDb.notification.deleteMany).toHaveBeenCalledWith({
            where: { id: "n1", userId: "user-1", guildId: null },
        });
    });

    it("refuse la suppression sans session, hors bornes ou en rate limit", async () => {
        mockedSession.mockResolvedValue(null);
        expect((await deleteAccountNotification("n1")).success).toBe(false);
        expect(mockDb.notification.deleteMany).not.toHaveBeenCalled();

        mockedSession.mockResolvedValue({ userId: "user-1" });
        expect((await deleteAccountNotification("x".repeat(65))).success).toBe(false);
        expect(mockDb.notification.deleteMany).not.toHaveBeenCalled();

        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: 0 });
        expect((await deleteAccountNotification("n1")).success).toBe(false);
        expect(mockDb.notification.deleteMany).not.toHaveBeenCalled();
    });

    it("signale introuvable quand la ligne n'appartient pas au compte", async () => {
        mockDb.notification.deleteMany.mockResolvedValue({ count: 0 });

        const result = await deleteAccountNotification("n1");

        expect(result.success).toBe(false);
        expect(result.error).toContain("introuvable");
    });

    it("tout effacer ne touche que la boîte du compte", async () => {
        mockDb.notification.deleteMany.mockResolvedValue({ count: 4 });

        const result = await clearAccountNotifications();

        expect(result).toEqual({ success: true, count: 4 });
        expect(mockDb.notification.deleteMany).toHaveBeenCalledWith({
            where: { userId: "user-1", guildId: null },
        });
    });

    it("tout effacer refuse sans session ou en rate limit", async () => {
        mockedSession.mockResolvedValue(null);
        expect((await clearAccountNotifications()).success).toBe(false);
        expect(mockDb.notification.deleteMany).not.toHaveBeenCalled();

        mockedSession.mockResolvedValue({ userId: "user-1" });
        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: 0 });
        expect((await clearAccountNotifications()).success).toBe(false);
        expect(mockDb.notification.deleteMany).not.toHaveBeenCalled();
    });

    it("l'UI compte expose charger plus, supprimer et tout effacer", () => {
        const ui = read("src/app/espace-visiteur/notifications/_components/account-notifications-client.tsx");
        expect(ui).toContain("Charger plus");
        expect(ui).toContain("Tout effacer");
        expect(ui).toContain("deleteAccountNotification");
        expect(ui).toContain("clearAccountNotifications");
        expect(ui).toContain("loadMoreAccountNotifications");
    });
});

describe("fan-out changelog : dédup, lien ciblé, purge", () => {
    const entry = {
        id: "entry-1",
        version: "2.4.0",
        title: "Nouveautés",
        summary: "<p>Résumé</p>",
    };

    it("construit un lien vers le changelog de la guilde ou vers l'entrée du compte", () => {
        const guildLink = buildChangelogNotificationLink("entry-1", "123456789012345678");
        expect(guildLink).toContain("/dashboard/123456789012345678/changelog");
        expect(guildLink).toContain("entry-1");

        const accountLink = buildChangelogNotificationLink("entry-1", null);
        expect(accountLink).toBe("/espace-visiteur/notifications?focus=entry-1");
    });

    it("déduplique au retry via les notifications déjà écrites pour l'entrée", async () => {
        mockDb.user.findMany.mockResolvedValueOnce([{ id: "u1" }, { id: "u2" }]);
        mockDb.notification.findMany.mockResolvedValueOnce([{ userId: "u1" }]);

        const result = await notifyChangelogPublished(entry);

        expect(result).toEqual({ success: true, sent: 1 });
        const data = mockDb.notification.createMany.mock.calls[0][0].data;
        expect(data.map((row: { userId: string }) => row.userId)).toEqual(["u2"]);
        expect(mockDb.notification.findMany.mock.calls[0][0].where).toMatchObject({
            userId: { in: ["u1", "u2"] },
            type: NotificationType.CHANGELOG_PUBLISHED,
            link: { contains: "entry-1" },
        });
    });

    it("utilise le changelog de la guilde du compte quand elle est disponible", async () => {
        mockDb.user.findMany.mockResolvedValueOnce([
            { id: "u1", profiles: [{ guild: { discordGuildId: "123456789012345678" } }] },
        ]);

        await notifyChangelogPublished(entry);

        const data = mockDb.notification.createMany.mock.calls[0][0].data;
        expect(data[0].link).toContain("/dashboard/123456789012345678/changelog");
        expect(data[0].link).toContain("entry-1");
    });

    it("purge les notifications liées à l'entrée supprimée", async () => {
        mockDb.notification.deleteMany.mockResolvedValue({ count: 3 });

        const result = await purgeChangelogNotifications("entry-1");

        expect(result).toEqual({ success: true, deleted: 3 });
        expect(mockDb.notification.deleteMany).toHaveBeenCalledWith({
            where: {
                type: NotificationType.CHANGELOG_PUBLISHED,
                link: { contains: "entry-1" },
            },
        });
    });

    it("deleteChangelogEntry déclenche la purge (super-admin uniquement)", async () => {
        mockedIsSuperAdmin.mockResolvedValue(true);

        const result = await deleteChangelogEntry("entry-1");

        expect(result.success).toBe(true);
        expect(mockDb.changelogEntry.delete).toHaveBeenCalledWith({ where: { id: "entry-1" } });
        expect(mockDb.notification.deleteMany).toHaveBeenCalledWith({
            where: {
                type: NotificationType.CHANGELOG_PUBLISHED,
                link: { contains: "entry-1" },
            },
        });
    });

    it("un non super-admin ne supprime rien et ne purge rien", async () => {
        await deleteChangelogEntry("entry-1");

        expect(mockDb.changelogEntry.delete).not.toHaveBeenCalled();
        expect(mockDb.notification.deleteMany).not.toHaveBeenCalled();
    });
});

describe("getUnreadNotifications : un seul contexte, appartenance avant cache", () => {
    it("n'appelle getUserContext qu'une seule fois par lecture DB", async () => {
        await getUnreadNotifications("guild-1");

        expect(mockedCtx).toHaveBeenCalledTimes(1);
        expect(mockedCtx).toHaveBeenCalledWith("guild-1");
    });

    it("refuse un non-membre AVANT de lire le cache", async () => {
        mockRedis.get.mockResolvedValue(JSON.stringify([{ id: "cached" }]));
        mockedCtx.mockResolvedValue({ isMember: false, isAdmin: false });

        const result = await getUnreadNotifications("guild-1");

        expect(result.success).toBe(false);
        expect(mockRedis.get).not.toHaveBeenCalled();
        expect(mockDb.notification.findMany).not.toHaveBeenCalled();
    });

    it("sert le cache d'un membre avec la clé userId + guildId", async () => {
        mockRedis.get.mockResolvedValue(JSON.stringify([{ id: "cached" }]));

        const result = await getUnreadNotifications("guild-1");

        expect(result.success).toBe(true);
        expect(result.data?.[0].id).toBe("cached");
        expect(mockRedis.get).toHaveBeenCalledWith("notifs:unread:user-1:guild-1");
        expect(mockDb.notification.findMany).not.toHaveBeenCalled();
    });

    it("écrit le cache sous la clé userId + guildId", async () => {
        await getUnreadNotifications("guild-1");

        expect(mockRedis.set).toHaveBeenCalledWith(
            "notifs:unread:user-1:guild-1",
            expect.any(String),
            "EX",
            10,
        );
    });
});

describe("polling partagé, accessibilité et ActivityToaster", () => {
    it("le hook partagé tient un seul intervalle par onglet et le met en pause onglet caché", () => {
        const hookPath = resolve(ROOT, "src/hooks/use-unread-notifications.ts");
        expect(existsSync(hookPath)).toBe(true);
        const hook = codeOnly(read("src/hooks/use-unread-notifications.ts"));
        expect(hook).toContain("document.visibilityState");
        expect(hook).toContain("visibilitychange");
        expect(hook).toContain('"focus"');
        expect(hook).toContain("setInterval");
        expect(hook).toContain("new Map");
        expect(hook).toContain("getUnreadNotifications");
    });

    it("les trois composants consomment le hook et ne relancent plus leur propre polling", () => {
        for (const file of [
            "src/components/layout/app-sidebar.tsx",
            "src/components/notifications/notification-bell.tsx",
            "src/components/services/service-reply-modal.tsx",
        ]) {
            const code = codeOnly(read(file));
            expect(code, file).toContain("useUnreadNotifications");
            expect(code, file).not.toContain("getUnreadNotifications");
            expect(code, file).not.toMatch(/setInterval\s*\(/);
        }
    });

    it("la cloche est accessible : boutons, aria-pressed, erreur visible, hauteur max et dépendance guildId", () => {
        const bell = codeOnly(read("src/components/notifications/notification-bell.tsx"));
        expect(bell).toContain("aria-pressed=");
        expect(bell).toContain('type="button"');
        expect(bell).not.toMatch(/<div[^>]*onClick=/);
        expect(bell).toContain("max-h-");
        expect(bell).toContain("role=\"alert\"");
        expect(bell).toMatch(/\[guildId\]/);
        expect(bell).toContain("res.success");
    });

    it("la modale de réponse est bornée en hauteur et scrollable", () => {
        const client = codeOnly(
            read("src/app/dashboard/[guildId]/notifications/_components/notifications-client.tsx"),
        );
        expect(client).toMatch(/DialogContent[\s\S]{0,300}max-h-/);
        expect(client).toMatch(/DialogContent[\s\S]{0,300}overflow-y-auto/);
    });

    it("ActivityToaster met le poll en pause onglet caché et le serveur parallélise sans N+1 profil", () => {
        const toaster = codeOnly(read("src/components/notifications/activity-toaster.tsx"));
        expect(toaster).toContain("document.visibilityState");
        expect(toaster).toContain("visibilitychange");

        const unified = codeOnly(read("src/server/actions/unified-activity-actions.ts"));
        expect(unified).toContain("Promise.all");
        expect(unified).toContain("new Map");
        expect((unified.match(/userProfile\s*\.\s*findUnique/g) ?? []).length).toBe(1);
    });
});
