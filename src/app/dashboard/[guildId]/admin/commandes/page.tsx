import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { db } from "@/lib/prisma";
import { fetchGuildRoles, fetchGuildChannels } from "@/server/discord";
import { SlashCommandsRbacPanel } from "@/components/admin/SlashCommandsRbacPanel";
import { ModuleHelpActions } from "@/components/doc/module-help-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { Terminal, Eye } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata = {
    title: "Admin Commandes Discord | SigilOS",
    description: "Configuration des permissions des commandes Slash Discord par rôle et par salon.",
};

type Props = {
    params: Promise<{ guildId: string }>;
};

export default async function AdminCommandesPage({ params }: Props) {
    const { guildId } = await params;
    const session = await auth();

    if (!session?.user) {
        redirect("/");
    }

    const user = await getUserContext(guildId);
    // Accès : admins SigilOS OU staff ayant au moins une permission de gestion active.
    const hasAccess = user.isAuthenticated && (
        user.isAdmin ||
        user.canManageRBAC ||
        user.canViewSettings ||
        user.canManageTickets ||
        user.canManageMembers ||
        user.canManageMissions
    );
    if (!hasAccess) {
        return <AccessDenied />;
    }

    const config = await db.guildConfig.findFirst({
        where: {
            OR: [
                { id: guildId },
                { discordGuildId: guildId }
            ]
        },
        select: { id: true, name: true, discordGuildId: true }
    });

    if (!config) {
        return <AccessDenied />;
    }

    const actualDiscordId = config.discordGuildId || (typeof guildId === "string" && /^\d+$/.test(guildId) ? guildId : "");

    const [permissions, rawRoles, rawChannels] = await Promise.all([
        db.guildSlashCommandPermission.findMany({
            where: { guildId: config.id }
        }),
        actualDiscordId ? fetchGuildRoles(actualDiscordId).catch(() => []) : [],
        actualDiscordId ? fetchGuildChannels(actualDiscordId).catch(() => []) : []
    ]);

    const { SLASH_COMMANDS_CATALOG } = await import("@/lib/slash-commands-catalog");
    const { isCatalogCommandDeployed } = await import("@/lib/discord/command-permissions");
    const permMap = new Map(permissions.map(p => [p.commandName, p]));

    const slashPerms = SLASH_COMMANDS_CATALOG
        // Une commande non déployée sur la guilde (God l'a retirée, ou `staffOnly`
        // jamais autorisée) **ne doit pas** apparaître : elle n'existe pas sur Discord,
        // donc il n'y a rien à configurer ici.
        .filter((cmd) => {
            const existing = permMap.get(cmd.name);
            return isCatalogCommandDeployed(
                cmd,
                existing ? { commandName: existing.commandName, isEnabled: existing.isEnabled } : null
            );
        })
        .map(cmd => {
            const existing = permMap.get(cmd.name);
            return {
                command: { ...cmd, staffOnly: cmd.staffOnly ?? false },
                isEnabled: existing ? existing.isEnabled : true,
                roleIds: existing ? existing.roleIds : [],
                channelIds: existing ? existing.channelIds : [],
                config: (existing?.config as { addRoleId: string | null; removeRoleId: string | null } | null) ?? null,
            };
        });

    const discordRoles = rawRoles.map((r: any) => ({
        id: r.id,
        name: r.name,
        color: r.color
    }));

    const discordChannels = rawChannels
        .filter((c: any) => c.type === 0 || c.type === 5 || c.type === 15)
        .map((c: any) => ({
            id: c.id,
            name: c.name || "salon"
        }));

    return (
        <div className="space-y-6 pb-12">
            <UnifiedModuleHeader
                title="Commandes Slash Discord"
                description={`Gérez les rôles et les salons autorisés à exécuter les commandes du bot pour ${config.name}`}
                icon={Terminal}
                backHref={`/dashboard/${guildId}/admin`}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        {/* 📚 Documentation du module : contenu géré en base (God → Docs),
                            jamais commité dans le dépôt (règle `docs/agents/rules/04-docs.md`). */}
                        <ModuleHelpActions
                            docSlug="commandes-discord"
                            docTitle="Faire fonctionner les commandes SigilOS sur Discord"
                        />
                        <Button asChild variant="outline" size="sm" className="gap-2 rounded-xl border-border text-xs font-bold">
                            <Link href={`/dashboard/${guildId}/commandes`}>
                                <Eye className="w-3.5 h-3.5 text-accent" />
                                Guide Visuel Membres
                            </Link>
                        </Button>
                    </div>
                }
            />

            <SlashCommandsRbacPanel
                guildId={config.id}
                initialMatrix={slashPerms}
                discordRoles={discordRoles}
                discordChannels={discordChannels}
            />
        </div>
    );
}
