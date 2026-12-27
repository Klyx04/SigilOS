import Link from "next/link";
import {
    CheckCircle2,
    Circle,
    FileText,
    LayoutDashboard,
    MessageCircle,
    Sparkles,
    UserPlus,
} from "lucide-react";
import type { GuildHubOverview, GuildHubOnboardingStep } from "@/server/actions/guild-hub-actions";
import { DiscordMark } from "@/components/shared/discord-mark";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

function StepIcon({ step, done }: { step: GuildHubOnboardingStep; done: boolean }) {
    if (done) return <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />;
    if (step.id === "discord") return <MessageCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
    if (step.id === "reglement") return <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
    if (step.id === "presentation") return <Sparkles className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
    return <Circle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
}

function formatJoined(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
}

export function WelcomeOverview({
    guildId,
    overview,
}: {
    guildId: string;
    overview: GuildHubOverview;
}) {
    const doneCount = overview.onboarding.filter((step) => step.done).length;

    return (
        <div className="space-y-5">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                <section className="da-guilde-panel da-guilde-welcome-hero p-5 sm:p-6">
                    <p className="reg-eyebrow flex items-center gap-2">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        Bienvenue
                    </p>
                    <h2 className="da-guilde-heading mt-2">Bienvenue chez {overview.guildName}</h2>
                    <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">
                        {overview.profile.pseudoDofus
                            ? `Heureux de te compter parmi nous, ${overview.profile.pseudoDofus}. Voici les premiers pas pour prendre tes marques dans la guilde.`
                            : "Quelques minutes pour compléter ton profil, lire les règles de la maison et rejoindre le Discord : tout est là."}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                        <Link
                            href={`/dashboard/${guildId}/profile`}
                            className="da-guilde-btn da-guilde-btn-main"
                        >
                            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                            Mon profil
                        </Link>
                        {overview.discordInvite && (
                            <a
                                href={overview.discordInvite}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="da-guilde-btn"
                            >
                                <DiscordMark className="h-4 w-4" />
                                Rejoindre le Discord
                            </a>
                        )}
                    </div>
                </section>

                <section className="da-guilde-panel p-5" aria-labelledby="guilde-arrivees">
                    <div className="flex items-center justify-between gap-3">
                        <h3 id="guilde-arrivees" className="reg-eyebrow flex items-center gap-2">
                            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            Derniers arrivants
                        </h3>
                        <span className="reg-mono text-caption text-muted-foreground">
                            {overview.recentMembers.length}
                        </span>
                    </div>
                    {overview.recentMembers.length > 0 ? (
                        <ul className="mt-3 space-y-2">
                            {overview.recentMembers.map((member) => (
                                <li
                                    key={member.displayName + member.joinedAt}
                                    className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-b-0"
                                >
                                    <span className="flex min-w-0 items-center gap-2.5">
                                        <Avatar className="h-8 w-8 rounded-md">
                                            <AvatarImage src={member.image ?? undefined} alt="" />
                                            <AvatarFallback className="rounded-md text-caption">
                                                {member.displayName.slice(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                        </Avatar>
                                        <span className="min-w-0">
                                            <span className="block truncate text-sm font-semibold text-foreground">
                                                {member.displayName}
                                            </span>
                                            <span className="block truncate text-caption text-muted-foreground">
                                                {member.classe || "Aventurier"}
                                            </span>
                                        </span>
                                    </span>
                                    <time
                                        className="reg-mono shrink-0 text-caption text-muted-foreground"
                                        dateTime={member.joinedAt}
                                    >
                                        {formatJoined(member.joinedAt)}
                                    </time>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="mt-3 text-sm text-muted-foreground">
                            Aucun membre récent à afficher.
                        </p>
                    )}
                </section>
            </div>

            <section className="da-guilde-panel p-5" aria-labelledby="guilde-premiers-pas">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 id="guilde-premiers-pas" className="reg-eyebrow">
                        Premiers pas dans la guilde
                    </h3>
                    <span className="reg-mono text-caption text-muted-foreground">
                        {doneCount}/{overview.onboarding.length} fait{doneCount > 1 ? "s" : ""}
                    </span>
                </div>
                <ol className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {overview.onboarding.map((step) => (
                        <li
                            key={step.id}
                            className={cn(
                                "da-guilde-step flex flex-col gap-2 p-3",
                                step.done && "da-guilde-step-done",
                            )}
                        >
                            <div className="flex items-start gap-2">
                                <span className="mt-0.5 shrink-0">
                                    <StepIcon step={step} done={step.done} />
                                </span>
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground">{step.title}</p>
                                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                                        {step.description}
                                    </p>
                                </div>
                            </div>
                            <div className="mt-auto flex items-center justify-between gap-2">
                                <span
                                    className={cn(
                                        "reg-mono text-caption",
                                        step.done ? "text-success" : "text-muted-foreground",
                                    )}
                                >
                                    {step.done ? "Fait" : "À faire"}
                                </span>
                                {step.href &&
                                    (step.external ? (
                                        <a
                                            href={step.href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="da-guilde-link inline-flex items-center gap-1.5 text-xs"
                                        >
                                            {step.id === "discord" ? (
                                                <DiscordMark className="h-3.5 w-3.5" />
                                            ) : null}
                                            {step.actionLabel}
                                        </a>
                                    ) : (
                                        <Link
                                            href={step.href}
                                            className="da-guilde-link text-xs"
                                        >
                                            {step.actionLabel}
                                        </Link>
                                    ))}
                            </div>
                        </li>
                    ))}
                </ol>
            </section>
        </div>
    );
}
