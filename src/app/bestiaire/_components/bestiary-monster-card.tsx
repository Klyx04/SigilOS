"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { monsterSpriteUrl } from "@/lib/monster-fiche";

export interface BestiaryCardMonster {
    slug: string;
    name: string;
    level: number;
    monsterId: number | null;
    indexable: boolean;
    familyName: string;
}

/**
 * Carte créature du catalogue `/bestiaire` V2.
 *
 * Les fiches **documentées** (indexables) sont de vrais `<a href>` ; les fiches `noindex`
 * restent des boutons avec navigation JS (aucun lien crawlable vers une page noindex).
 */
export function BestiaryMonsterCard({
    monster,
    levelShort,
}: {
    monster: BestiaryCardMonster;
    levelShort: string;
}) {
    const router = useRouter();
    const sprite = monster.monsterId ? monsterSpriteUrl(monster.monsterId) : null;

    const content = (
        <>
            <span className="da-bestiaire-card-art flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={sprite ?? "/assets/dofus/icons/archimonster.png"}
                    alt=""
                    width={64}
                    height={64}
                    loading="lazy"
                    decoding="async"
                    fetchPriority="low"
                    className="h-full w-full object-contain"
                    onError={(event) => {
                        event.currentTarget.onerror = null;
                        event.currentTarget.src = "/assets/dofus/icons/archimonster.png";
                    }}
                />
            </span>
            <span className="min-w-0 flex-1">
                <span className="da-bestiaire-card-name line-clamp-2 break-words text-[13px] font-semibold text-foreground transition-colors group-hover:text-warning">
                    {monster.name}
                </span>
                <span className="line-clamp-1 block text-[11px] text-muted-foreground">
                    {monster.familyName}
                </span>
                <span className="da-bestiaire-card-level mt-1 inline-flex font-mono">
                    {levelShort} {monster.level}
                </span>
            </span>
        </>
    );

    const cardClass =
        "da-public-card da-bestiaire-card group flex min-w-0 items-center gap-2.5 p-2.5";

    if (monster.indexable === false) {
        return (
            <button
                type="button"
                onClick={() => router.push(`/bestiaire/${monster.slug}`)}
                className={`${cardClass} w-full cursor-pointer text-left`}
                style={{ contentVisibility: "auto", containIntrinsicSize: "auto 84px" }}
            >
                {content}
            </button>
        );
    }

    return (
        <Link
            href={`/bestiaire/${monster.slug}`}
            className={cardClass}
            style={{ contentVisibility: "auto", containIntrinsicSize: "auto 84px" }}
        >
            {content}
        </Link>
    );
}
