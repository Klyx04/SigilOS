"use client";

import { useState, useEffect, useTransition } from "react";
import Link from "next/link";
import { Check, CheckCircle2, Crown, Gem, Lock, RefreshCw, Sparkles } from "lucide-react";
import { DofusProgressRing } from "./DofusProgressRing";
import { DofusIcon } from "./DofusIcon";
import { toggleDofusObtained } from "@/server/actions/dofus-quest-actions";
import type { DofusItemWithProgress } from "@/server/actions/dofus-quest-actions";
import { toast } from "sonner";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";

interface DofusGemCardProps {
    dofus: DofusItemWithProgress;
    guildId: string;
    selectedCharacter?: string;
}

function dofusImageSrc(dofus: Pick<DofusItemWithProgress, "slug" | "imageUrl" | "name">): string | null {
    const resolved = resolveDofusImageUrl(dofus.slug, dofus.imageUrl, dofus.name);
    return resolved ? resolved.replace(/^\/public/, "") : null;
}

export function DofusGemCard({ dofus, guildId, selectedCharacter = "PRINCIPAL" }: DofusGemCardProps) {
    const [isObtained, setIsObtained] = useState(dofus.isObtained);
    const [isPending, startTransition] = useTransition();
    const [syncAllMules, setSyncAllMules] = useState(false);

    useEffect(() => {
        setIsObtained(dofus.isObtained);
    }, [dofus.isObtained, selectedCharacter]);

    useEffect(() => {
        const readSync = () => {
            setSyncAllMules(localStorage.getItem("dofus-sync-all-mules") === "true");
        };
        readSync();
        window.addEventListener("dofus-sync-all-mules-changed", readSync);
        return () => window.removeEventListener("dofus-sync-all-mules-changed", readSync);
    }, []);

    const color = dofus.color || undefined;
    const hasChain = dofus.totalQuests > 0;
    const src = dofusImageSrc(dofus);

    function handleToggleObtained() {
        if (isPending) return;
        const newVal = !isObtained;
        setIsObtained(newVal);
        startTransition(async () => {
            const res = await toggleDofusObtained(guildId, dofus.id, newVal, selectedCharacter, syncAllMules);
            if (res.success) {
                if (syncAllMules) {
                    toast.success(`Dofus ${newVal ? "obtenu" : "retiré"} sur tous vos personnages !`);
                } else {
                    toast.success(`Dofus ${newVal ? "obtenu" : "retiré"} pour ${selectedCharacter === "PRINCIPAL" ? "votre personnage principal" : selectedCharacter}.`);
                }
            } else {
                toast.error(res.error || "Erreur de mise à jour");
                setIsObtained(!newVal);
            }
        });
    }

    function handleToggleSyncAllMules() {
        const nextVal = !syncAllMules;
        setSyncAllMules(nextVal);
        localStorage.setItem("dofus-sync-all-mules", String(nextVal));
        window.dispatchEvent(new Event("dofus-sync-all-mules-changed"));
    }

    const href = dofus.slug === "ocre"
        ? `/dashboard/${guildId}/quete-ocre`
        : `/dashboard/${guildId}/quetes-dofus/${dofus.slug}${selectedCharacter !== "PRINCIPAL" ? `?character=${encodeURIComponent(selectedCharacter)}` : ""}`;

    return (
        <div className="da-dofus-card" data-obtained={isObtained ? "true" : "false"}>
            <div className="da-dofus-card-top">
                <div className="da-dofus-card-tags">
                    {dofus.rarity && <span className="da-dofus-tag">{dofus.rarity}</span>}
                    {dofus.isPrimordial && (
                        <span className="da-dofus-tag" title="Dofus Primordial">
                            <Crown className="w-2.5 h-2.5" /> Primordial
                        </span>
                    )}
                    {dofus.isMeta && (
                        <span className="da-dofus-tag" title="Dofus Méta">
                            <Sparkles className="w-2.5 h-2.5" /> Méta
                        </span>
                    )}
                    {dofus.isSylvestreReq && (
                        <span className="da-dofus-tag" title="Requis pour le Sylvestre">
                            <Gem className="w-2.5 h-2.5" /> Sylvestre
                        </span>
                    )}
                </div>
                <div className="da-dofus-card-actions">
                    <button
                        type="button"
                        onClick={handleToggleSyncAllMules}
                        className="da-dofus-icon-btn"
                        data-active={syncAllMules ? "true" : undefined}
                        aria-pressed={syncAllMules}
                        aria-label={syncAllMules ? "Synchronisation multi-personnages active" : "Synchronisation multi-personnages inactive"}
                        title={syncAllMules ? "Sync multi-personnages ACTIVE (appliquer à tous)" : "Sync multi-personnages INACTIVE (seulement ce perso)"}
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleToggleObtained}
                        disabled={isPending}
                        className="da-dofus-icon-btn"
                        data-obtained={isObtained ? "true" : undefined}
                        aria-label={isObtained ? "Dofus obtenu — cliquer pour annuler" : "Marquer comme obtenu"}
                        title={isObtained ? "Dofus obtenu (cliquer pour retirer)" : "Marquer ce Dofus comme obtenu"}
                    >
                        {isPending ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : isObtained ? (
                            <CheckCircle2 className="w-4 h-4" />
                        ) : (
                            <Check className="w-3.5 h-3.5 opacity-60" />
                        )}
                    </button>
                </div>
            </div>

            <Link href={href} className="da-dofus-card-main">
                <div className="da-dofus-card-ring">
                    <DofusProgressRing
                        percent={dofus.progressPercent}
                        size={86}
                        strokeWidth={4}
                        color={color}
                        isObtained={isObtained}
                        showText={false}
                    />
                    {src ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={src} alt={dofus.nameShort} loading="lazy" />
                    ) : (
                        <DofusIcon
                            name={dofus.nameShort}
                            size={52}
                            color={color}
                            isObtained={isObtained}
                        />
                    )}
                </div>
                <span className="da-dofus-card-name">{dofus.nameShort}</span>
            </Link>

            {hasChain ? (
                <div className="da-dofus-card-progress">
                    <div className="da-dofus-card-progress-track">
                        <span style={{ width: `${Math.min(100, Math.max(0, dofus.progressPercent))}%` }} />
                    </div>
                    <span className="da-dofus-card-percent">
                        {isObtained ? "Obtenu" : `${dofus.progressPercent}%`}
                    </span>
                </div>
            ) : (
                <div className="da-dofus-card-lock">
                    <Lock className="w-3 h-3" /> Guide à venir
                </div>
            )}
            {dofus.levelRecommended > 0 && (
                <p className="da-dofus-card-level">Niveau {dofus.levelRecommended}+</p>
            )}
        </div>
    );
}
