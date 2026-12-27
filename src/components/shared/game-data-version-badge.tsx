import { cn } from "@/lib/utils";
import {
    formatGameDataVersionLabel,
    formatGameDataVersionTitle,
} from "@/lib/game-data-version";
import { getGameDataVersionInfo } from "@/server/game-data-version";

/**
 * Badge « SigilOS est iso avec la dernière version du jeu » — public et interne.
 * Lit le dernier snapshot client COMPLETE en base (cache 5 min), fail-soft : masqué si
 * aucun snapshot de référence n'est disponible.
 */
export async function GameDataVersionBadge({
    locale = "fr",
    className,
}: {
    locale?: string;
    className?: string;
}) {
    const info = await getGameDataVersionInfo().catch(() => null);
    if (!info || !info.clientVersion) return null;
    const l = locale === "en" ? "en" : "fr";
    const label = formatGameDataVersionLabel(info, l);
    return (
        <span
            title={formatGameDataVersionTitle(info, l)}
            className={cn(
                "da-version-badge inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-surface/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground",
                className
            )}
        >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
            {label}
        </span>
    );
}
