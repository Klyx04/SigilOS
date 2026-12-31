import { auth } from "@/auth";
import Link from "next/link";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { fetchGuild, fetchGuildRoles } from "@/server/discord";
import { PermissionsManager } from "@/app/dashboard/[guildId]/admin/_components/permissions-manager";
import { onboardGuild } from "@/server/actions/admin-actions";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext, getGuildMembers } from "@/server/actions/user-actions";
import { logAdminAccessDenied } from "@/server/actions/audit-actions";
import { type PermissionId } from "@/lib/permissions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { ModuleHelpActions } from "@/components/doc/module-help-actions";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { Shield, AlertTriangle } from "lucide-react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export default async function PermissionsPage({
    params,
}: {
    params: Promise<{ guildId: string }>;
}) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId } = await params;

    const user = await getUserContext(guildId);
    // #66bis : l'accès à la matrice est ouvert aux admins Discord natifs ET aux
    // détenteurs de la permission RBAC « Gestion des Accès » (system:rbac), ce qui
    // permet à une guilde de désigner un successeur même sans rôle Discord Admin.
    if (!user.canManageRBAC) {
        await logAdminAccessDenied(guildId, "/admin/permissions");
        return <AccessDenied />;
    }

    let config = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
    });

    if (!config) {
        const res = await onboardGuild(guildId);
        if (!res.success) {
            // Détail technique loggé côté serveur uniquement — jamais renvoyé tel quel
            // (peut contenir des fragments d'erreur Discord).
            logger.error("[Permissions] Onboarding impossible", { guildId, error: res.error });
            return (
                <div className="p-6 text-danger">
                    <h2 className="text-xl font-bold">Initialisation impossible</h2>
                    <p>La configuration de la guilde n&apos;a pas pu être créée. Réessayez dans quelques instants ou contactez le staff.</p>
                </div>
            );
        }
        config = await db.guildConfig.findUnique({ where: { discordGuildId: guildId } });
    }

    if (!config) return <div>Configuration introuvable après initialisation. Contactez le staff.</div>;

    let roles: any[] = [];
    let membersData: any = { members: [] };
    try {
        [roles, membersData] = await Promise.all([
            fetchGuildRoles(guildId),
            getGuildMembers(guildId)
        ]);
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        // Refus d'accès attendu (permissions révoquées entre le rendu et l'appel,
        // ou second getUserContext en repli Discord) : cas utilisateur → `warn`
        // et écran d'accès, pas une Issue Sentry. Message mesuré :
        // `getGuildMembers` (user-actions.ts) lève « Forbidden: Admin access required ».
        if (message === "Forbidden: Admin access required" || message === "Unauthorized") {
            logger.warn("[Permissions] Accès refusé à l'annuaire (permissions insuffisantes)", { reason: message });
            return <AccessDenied />;
        }
        // Détail technique loggé côté serveur uniquement : l'ancien écran affichait
        // le nom du secret bot, le chemin .env et l'erreur brute (fuite d'infra).
        // Aucun snowflake de guilde dans le log (sink partagé Sentry).
        logger.error("[Permissions] Récupération Discord impossible", { error: message });
        // Serveur supprimé (ou bot expulsé) : pas de matrice à gérer — écran d'accès,
        // pas de page d'erreur technique.
        const guild = await fetchGuild(guildId).catch(() => null);
        if (!guild) {
            return <AccessDenied />;
        }
        return (
            <div className="p-6 flex flex-col gap-4">
                <h1 className="text-2xl font-bold text-danger">Connexion à Discord impossible</h1>
                <p className="text-muted-foreground">
                    Les rôles n&apos;ont pas pu être récupérés. Vérifiez que le bot est bien présent
                    sur le serveur, puis réessayez dans quelques instants. Si le problème persiste,
                    contactez le staff.
                </p>
            </div>
        );
    }

    const currentMapping = (config.rolesMapping || {}) as Record<string, PermissionId[]>;
    const currentUsersMapping = ((config as any).usersMapping || {}) as Record<string, PermissionId[]>;

    // Chantier #72 — kill-switch God « Membres Spécifiques » : quand la plateforme
    // désactive les permissions individuelles, on masque les sélecteurs par membre
    // (lecture seule) et l'écriture est rejetée côté serveur (fail-closed).
    const { getRbacUsersMappingEnabled } = await import("@/lib/platform-rbac");
    const rbacUsersMappingEnabled = await getRbacUsersMappingEnabled();

    // Refonte onboarding §9 — permissions des modules désactivés (toggle guilde
    // OFF ou verrou God) masquées de la matrice, mappings conservés en BDD.
    const { getGuildModules } = await import("@/server/actions/module-actions");
    const { getPermissionsHiddenByModules } = await import("@/lib/permissions");
    const effectiveModules = await getGuildModules(guildId);
    const hiddenPermissions = getPermissionsHiddenByModules(
        effectiveModules as unknown as Record<string, boolean | undefined>
    );

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-pilotage-page space-y-6 pb-12">
            <div data-tour="admin-permissions-header">
                <UnifiedModuleHeader
                    title="Permissions & Commandes"
                    description={`Attribuez les droits aux rôles Discord et aux membres de ${config.name}`}
                    icon={Shield}
                    backHref={`/dashboard/${guildId}/admin`}
                    actions={<ModuleHelpActions docSlug="admin-permissions" docTitle="Rôles & Permissions" tourPhase="adminPermissions" />}
                    gouache
                />
            </div>

            <AdminConsoleNav
                guildId={guildId}
                showAccess={true}
                showOnboarding={user.isAdmin}
                showPilotage={user.isDiscordAdmin}
            />
            <div className="da-pilotage-panel p-4 sm:p-5" data-tone="warning">
                <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0 space-y-1">
                        <p className="da-pilotage-section-title">Accès restreint : qui peut gérer les permissions ?</p>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                            Deux profils peuvent gérer cette matrice : les <strong className="text-foreground">Administrateurs Discord</strong> (propriétaire ou permission native) et les détenteurs de la permission RBAC <strong className="text-foreground">« Gestion des Accès »</strong> (<code>system:rbac</code>) — donnée par un administrateur pour désigner un successeur. Les permissions marquées <strong className="text-foreground">« 🔐 Sensible »</strong> (Administrateur Suprême, Gestion des Accès, Suppression d&apos;un profil, Modération du Marché) restent réservées aux administrateurs Discord : un gestionnaire délégué ne peut ni les octroyer ni les révoquer (anti-escalade).
                        </p>
                    </div>
                </div>
            </div>

            <div data-tour="admin-permissions-matrix">
                <PermissionsManager
                    guildId={guildId}
                    roles={roles}
                    members={membersData.members || []}
                    currentMapping={currentMapping}
                    currentUsersMapping={currentUsersMapping}
                    usersMappingEnabled={rbacUsersMappingEnabled}
                    hiddenPermissions={hiddenPermissions}
                    moduleStates={effectiveModules as unknown as Record<string, boolean>}
                    canGrantSensitive={!!user.isDiscordAdmin}
                />
            </div>

            {/* #158 — Les commandes Slash Discord se gèrent sur la page dédiée
                /admin/commandes (source unique). Ce bloc n'est qu'un raccourci
                pour éviter deux matrices divergentes. */}
            <div className="pt-4 border-t border-border">
                <Link
                    href={`/dashboard/${guildId}/admin/commandes`}
                    className="da-pilotage-card flex items-center justify-between gap-4 p-4 transition-colors"
                >
                    <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                            Commandes Slash Discord
                        </p>
                        <p className="text-xs text-muted-foreground">
                            Rôles et salons autorisés à exécuter les commandes du bot — gérés sur la page dédiée.
                        </p>
                    </div>
                    <span className="da-pilotage-chip shrink-0 px-4 py-2 text-foreground">
                        Gérer →
                    </span>
                </Link>
            </div>
        </div>
    );
}
