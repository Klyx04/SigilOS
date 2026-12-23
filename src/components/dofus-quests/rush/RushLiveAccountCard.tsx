"use client";

import React from "react";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { getClass } from "@/lib/dofus-assets";
import { cn } from "@/lib/utils";

/**
 * Rush Live — carte d'un **compte** (une seule entrée par joueur, mules dans le détail).
 *
 * Source unique du rendu « compte → personnages » pour la modale du dashboard et celle
 * de l'overlay : l'avatar Discord n'apparaît qu'UNE fois (au niveau du compte), les
 * personnages affichent leur icône de classe, leur rôle (principal/mule), le badge
 * Overlay quand c'est CE personnage qui l'a ouvert, et leur détail fourni par la surface
 * (repères cliquables, position…). Un compte à un seul personnage reste une ligne compacte.
 */

export type RushLiveAccountCardCharacter = {
    key: string;
    name: string;
    classe?: string | null;
    isMain: boolean;
    isViewer?: boolean;
    onOverlay?: boolean;
    detail?: React.ReactNode;
};

export type RushLiveAccountCardData = {
    profileId: string;
    ownerLabel: string;
    avatar?: string | null;
    isViewer?: boolean;
    characters: RushLiveAccountCardCharacter[];
    /** Badge d'alignement (ou autre) aligné à droite de l'en-tête. */
    trailing?: React.ReactNode;
};

function OverlayBadge() {
    return (
        <span
            title="Overlay ouvert sur le guide"
            className="shrink-0 rounded-[3px] border border-info/30 bg-info/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-info"
        >
            Overlay
        </span>
    );
}

function ViewerBadge() {
    return (
        <span className="shrink-0 rounded-[3px] border border-success/30 bg-success/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-success">
            Moi
        </span>
    );
}

function ClassIcon({ classe }: { classe?: string | null }) {
    const klass = classe ? getClass(classe) : null;
    if (!klass) return null;
    return (
        // eslint-disable-next-line @next/next/no-img-element -- icône de classe locale (asset Dofus)
        <img
            src={klass.icon}
            alt=""
            title={klass.name}
            className="h-3.5 w-3.5 shrink-0 object-contain"
            loading="lazy"
        />
    );
}

function AccountAvatar({ account }: { account: RushLiveAccountCardData }) {
    return (
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-success/20">
            <MemberAvatar
                src={account.avatar}
                name={account.ownerLabel}
                className="h-full w-full"
                fallbackClassName="text-caption font-semibold text-success"
            />
            <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-success"
            />
        </span>
    );
}

export function RushLiveAccountCard({ account }: { account: RushLiveAccountCardData }) {
    const multi = account.characters.length > 1;
    const single = account.characters[0];
    if (!single) return null;

    if (!multi) {
        // Une mule seule reste rattachée à son compte : le libellé du compte (pseudo
        // principal) reste le titre, le pseudo de la mule et son rôle sont à côté.
        const showOwner =
            !single.isMain &&
            !!account.ownerLabel &&
            account.ownerLabel !== single.name;
        return (
            <div className="flex items-center gap-3 rounded-lg border border-border/60 bg-surface/40 p-2.5 transition-colors hover:bg-elevated">
                <AccountAvatar account={account} />
                <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <ClassIcon classe={single.classe} />
                        {showOwner ? (
                            <>
                                <span className="truncate text-xs font-bold text-foreground">{account.ownerLabel}</span>
                                <span className="truncate text-xs font-semibold text-muted-foreground">{single.name}</span>
                            </>
                        ) : (
                            <span className="truncate text-xs font-bold text-foreground">{single.name}</span>
                        )}
                        {!single.isMain ? (
                            <span className="shrink-0 rounded-[3px] border border-info/30 bg-info/10 px-1 py-0.5 text-[9px] font-semibold text-info">
                                mule
                            </span>
                        ) : null}
                        {single.onOverlay ? <OverlayBadge /> : null}
                        {single.isViewer ? <ViewerBadge /> : null}
                    </div>
                    {single.detail ? <div>{single.detail}</div> : null}
                </div>
                {account.trailing ? <span className="ml-auto shrink-0">{account.trailing}</span> : null}
            </div>
        );
    }

    return (
        <div className="rounded-lg border border-border/60 bg-surface/40 p-2.5 transition-colors hover:bg-elevated">
            <div className="flex items-center gap-3">
                <AccountAvatar account={account} />
                <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-foreground">{account.ownerLabel}</span>
                        <span className="shrink-0 rounded-[3px] border border-border bg-elevated px-1 py-0.5 text-[9px] font-semibold text-muted-foreground">
                            {account.characters.length} personnages
                        </span>
                        {account.isViewer ? <ViewerBadge /> : null}
                    </div>
                </div>
                {account.trailing ? <span className="ml-auto shrink-0">{account.trailing}</span> : null}
            </div>
            <ul className="mt-2 space-y-1 border-t border-border/50 pt-2">
                {account.characters.map((character) => (
                    <li key={character.key} className="min-w-0 rounded-[4px] px-1.5 py-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <ClassIcon classe={character.classe} />
                            <span className="truncate text-xs font-semibold text-foreground">{character.name}</span>
                            <span
                                className={cn(
                                    "shrink-0 rounded-[3px] border px-1 py-0.5 text-[9px] font-semibold",
                                    character.isMain
                                        ? "border-border bg-elevated text-muted-foreground"
                                        : "border-info/30 bg-info/10 text-info"
                                )}
                            >
                                {character.isMain ? "principal" : "mule"}
                            </span>
                            {character.onOverlay ? <OverlayBadge /> : null}
                            {character.isViewer ? <ViewerBadge /> : null}
                        </div>
                        {character.detail ? <div className="mt-0.5">{character.detail}</div> : null}
                    </li>
                ))}
            </ul>
        </div>
    );
}
