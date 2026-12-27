"use client";

import { getClass } from "@/lib/dofus-assets";
import type { SuccesCharacter } from "@/lib/succes-characters";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
} from "@/components/ui/select";

/** Icône de classe locale (assets Dofus réels), sans hotlink. */
export function SuccesClassIcon({
    classe,
    className,
}: {
    classe?: string | null;
    className?: string;
}) {
    const cls = classe ? getClass(classe) : null;
    if (!cls) return null;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={cls.icon}
            alt={cls.name}
            title={cls.name}
            className={cn("h-4 w-4 shrink-0 object-contain", className)}
            loading="lazy"
        />
    );
}

/**
 * Sélecteur de personnage (principal + mules) partagé par Succès, Avis et
 * Encyclopédie : chaque entrée et le déclencheur affichent l'icône de classe.
 */
export function SuccesCharacterSelect({
    characters,
    value,
    onValueChange,
    ariaLabel = "Choisir le personnage",
    triggerClassName,
}: {
    characters: SuccesCharacter[];
    value: string;
    onValueChange: (value: string) => void;
    ariaLabel?: string;
    triggerClassName?: string;
}) {
    if (characters.length <= 1) return null;
    const selected = characters.find((character) => character.slot === value) ?? characters[0];
    return (
        <Select value={value} onValueChange={onValueChange}>
            <SelectTrigger
                aria-label={ariaLabel}
                className={cn(
                    "h-11 w-full rounded-lg border-border bg-background text-xs font-semibold text-foreground",
                    triggerClassName
                )}
            >
                <span className="flex min-w-0 items-center gap-2">
                    <SuccesClassIcon classe={selected?.classe} />
                    <span className="truncate">
                        {selected?.name}
                        {selected?.isMain ? " (principal)" : ""}
                    </span>
                </span>
            </SelectTrigger>
            <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-surface">
                {characters.map((character) => (
                    <SelectItem key={character.slot} value={character.slot} className="text-xs">
                        <span className="flex min-w-0 items-center gap-2">
                            <SuccesClassIcon classe={character.classe} />
                            <span className="truncate">
                                {character.name}
                                {character.isMain ? " (principal)" : ""}
                            </span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
