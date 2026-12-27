import Image from "next/image";
import Link from "next/link";
import {
    ExternalLink,
    Pencil,
    Users,
    Calendar,
    Server,
    Sparkles,
} from "lucide-react";
import type { GuildPresentation } from "@/server/actions/presentation-actions";
import { resolveGuildStaffDirectory } from "@/server/actions/guild-hub-actions";
import type { ResolvedStaffMember } from "@/lib/guild-staff";
import { staffInitials } from "@/lib/guild-staff";
import { parseManifesto } from "@/lib/presentation-display";
import { AVAILABLE_ACTIVITIES, ACTIVITY_ASSETS, FOUNDER_CROWN_ASSET } from "@/lib/presentation-constants";
import { getDofusServerImage } from "@/lib/dofus-assets";
import { GuildEmblem } from "@/components/guild/guild-emblem";
import { DiscordMark } from "@/components/shared/discord-mark";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

/**
 * Lecture interne de la présentation — registre Gouache.
 * Même langage que la page publique : emblème, faits vérifiables, état-major en
 * registre (avatars Discord résolus par pseudo), manifeste en marge, recrutement
 * en panneau latéral. Zéro emoji, zéro carte générique.
 */

function ActivityThumb({ id }: { id: string }) {
    const src = ACTIVITY_ASSETS[id];
    if (!src) return <Sparkles className="h-5 w-5 text-muted-foreground" aria-hidden="true" />;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-5 w-5 shrink-0 object-contain"
        />
    );
}

const getActivityLabel = (id: string) => {
    const activity = AVAILABLE_ACTIVITIES.find((a) => a.id === id);
    return activity?.label || id;
};

type StaffMember = {
    pseudo: string;
    role: string;
    lead: boolean;
};

function StaffAvatar({ member, resolved }: { member: StaffMember; resolved?: ResolvedStaffMember }) {
    return (
        <span className="relative inline-flex shrink-0">
            <Avatar className="h-9 w-9 rounded-md border border-border-strong">
                <AvatarImage src={resolved?.image ?? undefined} alt="" className="object-cover" />
                <AvatarFallback className="rounded-md bg-surface text-caption text-muted-foreground">
                    {staffInitials(member.pseudo)}
                </AvatarFallback>
            </Avatar>
            {member.lead && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={FOUNDER_CROWN_ASSET}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="absolute -right-1.5 -top-1.5 h-4 w-4 object-contain"
                />
            )}
        </span>
    );
}

export default async function PresentationContent({
    guild,
    user,
    guildId,
}: {
    guild: GuildPresentation;
    user: any;
    guildId: string;
}) {
    const canEdit = user.isAdmin || user.canEditPresentation;
    const foundedDate = guild.foundedDate ? new Date(guild.foundedDate) : null;

    const roster: StaffMember[] = [
        ...(guild.founder ? [{ pseudo: guild.founder, role: "Fondateur", lead: true }] : []),
        ...(guild.coLeaders ?? []).map((pseudo) => ({ pseudo, role: "Co-leader", lead: false })),
        ...(guild.team ?? []).map((pseudo) => ({ pseudo, role: "Bras droit", lead: false })),
    ];

    const staffNames = roster.map((member) => member.pseudo).filter((name) => name.trim().length > 0);
    const staffResult = staffNames.length > 0
        ? await resolveGuildStaffDirectory(guildId, staffNames).catch(() => ({ success: false as const, directory: {} }))
        : { success: true as const, directory: {} as Record<string, ResolvedStaffMember> };
    const staffDirectory: Record<string, ResolvedStaffMember> = staffResult.directory;

    const manifestoBlocks = parseManifesto(guild.history);

    return (
        <div className="da-guilde-presentation space-y-5">
            {/* Barre de lecture : statut à gauche, actions à droite. */}
            <div className="da-guilde-panel flex flex-wrap items-center justify-between gap-3 p-3 sm:px-4">
                <p className="inline-flex flex-wrap items-center gap-2 text-sm">
                    <span className="da-guilde-chip">
                        {guild.isRecruiting ? "Recrute" : "Recrutement fermé"}
                    </span>
                    <span className="text-muted-foreground">
                        {guild.isRecruiting ? "Visible dans l'annuaire" : "Masquée de l'annuaire"}
                    </span>
                </p>
                <p className="inline-flex flex-wrap items-center gap-3 text-sm">
                    <Link href={`/guilds/${guildId}`} target="_blank" className="da-guilde-link inline-flex items-center gap-1.5">
                        Voir page publique
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                    {canEdit && (
                        <Link
                            href={`/dashboard/${guildId}/admin/presentation`}
                            className="da-guilde-btn da-guilde-btn-main"
                        >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Retravailler la page
                        </Link>
                    )}
                </p>
            </div>

            {/* Étendard : image réelle de la guilde, rien si absente. */}
            {guild.bannerType === "custom" && guild.bannerUrl && (
                <div className="da-guilde-banner">
                    <Image
                        src={guild.bannerUrl}
                        alt={`Étendard de la guilde ${guild.name}`}
                        width={1600}
                        height={600}
                        priority
                        unoptimized
                        className="aspect-[8/3] w-full object-cover"
                    />
                </div>
            )}

            {/* Identité : emblème, nom, faits vérifiables. */}
            <section className="da-guilde-panel p-4 sm:p-5" aria-label="Identité de la guilde">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
                    <GuildEmblem src={guild.iconUrl} name={guild.name} size={56} priority />
                    <div className="min-w-0 flex-1">
                        <h2 className="da-guilde-heading">{guild.name}</h2>
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                            {guild.server && (
                                <span className="inline-flex items-center gap-2">
                                    {(() => {
                                        const img = getDofusServerImage(guild.server);
                                        return img ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={img}
                                                alt=""
                                                loading="lazy"
                                                decoding="async"
                                                draggable={false}
                                                className="h-7 w-7 rounded-md border border-border object-cover"
                                            />
                                        ) : (
                                            <Server className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                                        );
                                    })()}
                                    <span className="text-muted-foreground">Serveur</span>
                                    <span className="font-semibold">{guild.server}</span>
                                </span>
                            )}
                            {foundedDate && (
                                <span className="inline-flex items-center gap-2">
                                    <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                                    <span className="text-muted-foreground">Fondée le</span>
                                    <span className="reg-mono font-semibold">
                                        {foundedDate.toLocaleDateString("fr-FR", {
                                            year: "numeric",
                                            month: "long",
                                            day: "numeric",
                                            timeZone: "Europe/Paris",
                                        })}
                                    </span>
                                </span>
                            )}
                            {guild.memberCount !== null && guild.memberCount !== undefined && (
                                <span className="inline-flex items-center gap-2">
                                    <Users className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                                    <span className="text-muted-foreground">Membres</span>
                                    <span className="reg-mono font-semibold">{guild.memberCount} / 350</span>
                                </span>
                            )}
                        </div>
                        {(guild.activities?.length ?? 0) > 0 && (
                            <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                                {guild.activities?.map((activity) => (
                                    <li key={activity} className="inline-flex items-center gap-2 text-sm">
                                        <ActivityThumb id={activity} />
                                        {getActivityLabel(activity)}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            </section>

            {!guild.history && roster.length === 0 && canEdit && (
                <div className="da-guilde-panel p-5">
                    <p className="reg-eyebrow">Page à écrire</p>
                    <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">
                        Ni récit ni état-major pour l&apos;instant. Une guilde sans manifeste attire peu de
                        recrues — racontez d&apos;où vous venez en cinq minutes.
                    </p>
                    <Link href={`/dashboard/${guildId}/admin/presentation`} className="da-guilde-link mt-3 inline-block text-sm">
                        Commencer par les fondations
                    </Link>
                </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-5">
                <div className="space-y-4 lg:col-span-2">
                    <section className="da-guilde-panel p-4 sm:p-5" aria-labelledby="etat-major-titre">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 id="etat-major-titre" className="reg-eyebrow">État-major</h3>
                            {roster.length > 0 && (
                                <span className="reg-mono text-caption text-muted-foreground">
                                    {roster.length} membre{roster.length > 1 ? "s" : ""}
                                </span>
                            )}
                        </div>
                        {roster.length > 0 ? (
                            <ul className="mt-3 divide-y divide-border border-t border-border">
                                {roster.map((member, index) => (
                                    <li
                                        key={`${member.role}-${member.pseudo}-${index}`}
                                        className="flex items-center justify-between gap-3 py-2.5"
                                    >
                                        <span className="inline-flex min-w-0 items-center gap-3">
                                            <StaffAvatar member={member} resolved={staffDirectory[member.pseudo.trim()]} />
                                            <span className="min-w-0">
                                                <span className="block truncate text-sm font-semibold text-foreground">
                                                    {member.pseudo}
                                                </span>
                                                {member.lead && (
                                                    <span className="block truncate text-caption text-muted-foreground">
                                                        Meneur de la guilde
                                                    </span>
                                                )}
                                            </span>
                                        </span>
                                        <span className="shrink-0 text-xs text-muted-foreground">{member.role}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="mt-3 border-l-2 border-border pl-4 text-sm leading-relaxed text-muted-foreground">
                                Personne n&apos;est inscrit à l&apos;état-major. Désignez au moins le meneur
                                pour que les recrues sachent à qui s&apos;adresser.
                            </p>
                        )}
                    </section>

                    <section className="da-guilde-panel p-4 sm:p-5" aria-labelledby="manifeste-titre">
                        <h3 id="manifeste-titre" className="reg-eyebrow">Manifeste</h3>
                        {manifestoBlocks.length > 0 ? (
                            <div className="da-guilde-manifesto mt-3">
                                {manifestoBlocks.map((block, index) =>
                                    block.kind === "list" ? (
                                        <ul key={`list-${index}`} className="da-guilde-manifesto-list">
                                            {block.items.map((item, itemIndex) => (
                                                <li key={`${index}-${itemIndex}`}>{item}</li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p key={`p-${index}`} className="whitespace-pre-wrap break-words">
                                            {block.text}
                                        </p>
                                    ),
                                )}
                            </div>
                        ) : (
                            <p className="mt-3 border-l-2 border-border pl-4 text-sm leading-relaxed text-muted-foreground">
                                Aucun récit pour l&apos;instant. D&apos;où vient la guilde, ce
                                qu&apos;elle cherche, ce qu&apos;elle refuse — trois phrases
                                suffisent pour commencer.
                            </p>
                        )}
                    </section>

                    {/* Le règlement intérieur a sa propre destination dans le hub
                        (`?tab=reglement`, `_components/reglement-content.tsx`). */}

                    {guild.photoUrl && (
                        <section className="da-guilde-panel p-4 sm:p-5" aria-labelledby="galerie-titre">
                            <h3 id="galerie-titre" className="reg-eyebrow">Salle des bannières</h3>
                            <figure className="mt-3">
                                <div className="da-guilde-banner">
                                    <Image
                                        src={guild.photoUrl}
                                        alt={`Photo de la guilde ${guild.name}`}
                                        width={1600}
                                        height={900}
                                        unoptimized
                                        className="aspect-video w-full object-cover"
                                    />
                                </div>
                            </figure>
                        </section>
                    )}
                </div>

                <aside aria-labelledby="recrutement-titre">
                    <div className="da-guilde-panel p-4 sm:p-5 lg:sticky lg:top-20">
                        <h3 id="recrutement-titre" className="reg-eyebrow">Centre de recrutement</h3>
                        <dl className="mt-3">
                            <div className="flex items-center justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
                                <dt className="text-sm text-muted-foreground">Statut</dt>
                                <dd>
                                    <span className="da-guilde-chip">
                                        {guild.isRecruiting ? "Ouvert" : "Fermé"}
                                    </span>
                                </dd>
                            </div>
                            {guild.minLevel !== null && guild.minLevel !== undefined && (
                                <div className="flex items-center justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
                                    <dt className="text-sm text-muted-foreground">Niveau minimum</dt>
                                    <dd className="reg-mono text-sm font-semibold">{guild.minLevel}</dd>
                                </div>
                            )}
                            {guild.minSuccesses !== null && guild.minSuccesses !== undefined && (
                                <div className="flex items-center justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
                                    <dt className="text-sm text-muted-foreground">Succès minimum</dt>
                                    <dd className="reg-mono text-sm font-semibold">{guild.minSuccesses}</dd>
                                </div>
                            )}
                        </dl>
                        {guild.isRecruiting && guild.recruitmentRequirements && (
                            <div className="mt-3 border-t border-border pt-3">
                                <p className="text-xs text-muted-foreground">Pré-requis</p>
                                <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed">
                                    {guild.recruitmentRequirements}
                                </p>
                            </div>
                        )}
                        {guild.discord ? (
                            <Link
                                href={guild.discord}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="da-guilde-btn da-guilde-btn-main mt-4 w-full"
                            >
                                <DiscordMark className="h-4 w-4" />
                                Rejoindre le Discord
                            </Link>
                        ) : (
                            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                                Aucune porte d&apos;entrée renseignée. Ajoutez le lien Discord
                                depuis l&apos;édition pour que les recrues frappent au bon endroit.
                            </p>
                        )}
                    </div>
                </aside>
            </div>
        </div>
    );
}
