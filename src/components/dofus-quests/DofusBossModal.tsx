"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { ExternalLink, Loader2, Swords } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { dungeonFicheHref } from "@/lib/dungeon-fiche";
import { slugifyBossName } from "@/lib/boss-slug";
import { getDofusBossFiche } from "@/server/actions/dofus-quest-extras-actions";
import { getMonsterFicheBySegment } from "@/server/actions/game-data-actions";
import type { MonsterFichePayload } from "@/components/succes/MonsterFicheView";
import type { DofusFicheDungeon } from "@/lib/dofus-fiche";

const MonsterFicheView = dynamic(
    () => import("@/components/succes/MonsterFicheView").then((mod) => mod.MonsterFicheView),
    {
        ssr: false,
        loading: () => (
            <p className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Chargement de la fiche…
            </p>
        ),
    },
);

type BossRef = {
    id: number | null;
    name: string;
    imageUrl: string | null;
    level: number | null;
};

type MonsterRef = {
    id: number;
    name: string;
    imageUrl: string | null;
    level: number | null;
    isBoss?: boolean;
};

type BossFicheData = {
    dungeon: {
        id: string;
        slug: string;
        name: string;
        bossName: string;
        level: number | null;
        imageUrl: string | null;
    };
    bosses: BossRef[];
    monsters: MonsterRef[];
};

const normalizeKey = (dungeon: DofusFicheDungeon) => `${dungeon.pageId ?? dungeon.slug ?? dungeon.key}`;

function MonsterPortrait({
    monsterId,
    remoteUrl,
    fallbackUrl,
    alt,
    className,
}: {
    monsterId?: number | null;
    remoteUrl?: string | null;
    fallbackUrl?: string | null;
    alt?: string;
    className?: string;
}) {
    const proxySrc =
        monsterId && monsterId > 0
            ? `/api/assets-dofus/monsters/${monsterId}${remoteUrl ? `?url=${encodeURIComponent(remoteUrl)}` : ""}`
            : null;
    const [src, setSrc] = useState<string | null>(proxySrc ?? remoteUrl ?? fallbackUrl ?? null);
    const [stage, setStage] = useState<"primary" | "remote" | "fallback" | "failed">(
        proxySrc ? "primary" : remoteUrl ? "remote" : fallbackUrl ? "fallback" : "failed",
    );

    useEffect(() => {
        setSrc(proxySrc ?? remoteUrl ?? fallbackUrl ?? null);
        setStage(proxySrc ? "primary" : remoteUrl ? "remote" : fallbackUrl ? "fallback" : "failed");
    }, [proxySrc, remoteUrl, fallbackUrl]);

    if (!src || stage === "failed") {
        return (
            <span
                className={`inline-flex items-center justify-center bg-background text-muted-foreground/50 ${className ?? ""}`}
                aria-hidden="true"
            >
                <Swords className="h-1/2 w-1/2 max-h-7 max-w-7" />
            </span>
        );
    }

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt={alt ?? ""}
            loading="lazy"
            className={className}
            onError={() => {
                if (stage === "primary" && remoteUrl && remoteUrl !== proxySrc) {
                    setStage("remote");
                    setSrc(remoteUrl);
                } else if (stage !== "fallback" && fallbackUrl && fallbackUrl !== src) {
                    setStage("fallback");
                    setSrc(fallbackUrl);
                } else {
                    setStage("failed");
                }
            }}
        />
    );
}

export function DofusBossModal({
    open,
    dungeons,
    initialIndex = 0,
    guildId,
    portalContainer,
    onClose,
}: {
    open: boolean;
    dungeons: DofusFicheDungeon[];
    initialIndex?: number;
    guildId: string;
    portalContainer?: HTMLElement | null;
    onClose: () => void;
}) {
    const daScope = daScopeProps(useDaTheme());
    const [dataByKey, setDataByKey] = useState<Record<string, BossFicheData | null>>({});
    const [loadingKeys, setLoadingKeys] = useState<Set<string>>(new Set());
    const [selectedBossKey, setSelectedBossKey] = useState<string | null>(null);
    const [rosterTarget, setRosterTarget] = useState<{ id: number; name: string } | null>(null);
    const [fiche, setFiche] = useState<MonsterFichePayload | null>(null);
    const [ficheLoading, setFicheLoading] = useState(false);
    const [ficheError, setFicheError] = useState<string | null>(null);

    const dungeonKeys = useMemo(() => dungeons.map((dungeon) => normalizeKey(dungeon)), [dungeons]);
    const dungeonSignature = dungeonKeys.join("|");

    useEffect(() => {
        if (!open || dungeons.length === 0) return;
        let cancelled = false;
        const missing = dungeons.filter((dungeon) => !(normalizeKey(dungeon) in dataByKey));
        if (missing.length === 0) return;
        setLoadingKeys((prev) => new Set([...prev, ...missing.map((dungeon) => normalizeKey(dungeon))]));
        void Promise.all(
            missing.map(async (dungeon) => {
                const res = await getDofusBossFiche({
                    guildId,
                    dungeonId: dungeon.pageId,
                    slug: dungeon.slug,
                    fallbackName: dungeon.name,
                });
                return [normalizeKey(dungeon), res.success ? (res.data as BossFicheData) : null] as const;
            }),
        )
            .then((entries) => {
                if (cancelled) return;
                setDataByKey((prev) => {
                    const next = { ...prev };
                    for (const [key, value] of entries) next[key] = value;
                    return next;
                });
            })
            .finally(() => {
                if (cancelled) return;
                setLoadingKeys((prev) => {
                    const next = new Set(prev);
                    for (const key of dungeonKeys) next.delete(key);
                    return next;
                });
            });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, dungeonSignature, guildId]);

    const tabs = useMemo(() => {
        const out: Array<{
            key: string;
            dungeon: DofusFicheDungeon;
            boss: BossRef;
            data: BossFicheData | null;
            dungeonIndex: number;
        }> = [];
        dungeons.forEach((dungeon, dungeonIndex) => {
            const key = normalizeKey(dungeon);
            const data = dataByKey[key] ?? null;
            const bosses: BossRef[] =
                data?.bosses?.length
                    ? data.bosses
                    : [
                          {
                              id: null,
                              name: data?.dungeon.bossName || dungeon.bossName || dungeon.name,
                              imageUrl: data?.dungeon.imageUrl ?? dungeon.imageUrl ?? null,
                              level: data?.dungeon.level ?? dungeon.level ?? null,
                          },
                      ];
            bosses.forEach((boss, bossIndex) => {
                out.push({
                    key: `${key}::${boss.id ?? boss.name}-${bossIndex}`,
                    dungeon,
                    boss,
                    data,
                    dungeonIndex,
                });
            });
        });
        return out;
    }, [dungeons, dataByKey]);

    useEffect(() => {
        if (!open || tabs.length === 0) return;
        if (selectedBossKey && tabs.some((tab) => tab.key === selectedBossKey)) return;
        const preferred = tabs.find((tab) => tab.dungeonIndex === initialIndex) ?? tabs[0];
        setSelectedBossKey(preferred.key);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, dungeonSignature, selectedBossKey, tabs.length, dataByKey]);

    const activeTab = tabs.find((tab) => tab.key === selectedBossKey) ?? tabs[0] ?? null;
    const loading = dungeons.some(
        (dungeon) => loadingKeys.has(normalizeKey(dungeon)) && !(normalizeKey(dungeon) in dataByKey),
    );
    const fullFicheHref = activeTab
        ? dungeonFicheHref(guildId, {
              id: activeTab.data?.dungeon.id ?? activeTab.dungeon.pageId ?? undefined,
              slug: activeTab.data?.dungeon.slug ?? activeTab.dungeon.slug ?? undefined,
          })
        : null;
    const dungeonName = activeTab?.data?.dungeon.name ?? activeTab?.dungeon.name ?? "";
    const monsters = activeTab?.data?.monsters ?? [];
    const activeBossId = activeTab?.boss.id ?? null;
    const detailLookup = rosterTarget
        ? String(rosterTarget.id)
        : activeBossId
          ? String(activeBossId)
          : activeTab?.boss.name
            ? slugifyBossName(activeTab.boss.name)
            : null;
    const detailName = rosterTarget?.name ?? activeTab?.boss.name ?? "";
    const headerLevel = rosterTarget
        ? monsters.find((monster) => monster.id === rosterTarget.id)?.level ?? null
        : activeTab?.boss.level ?? activeTab?.data?.dungeon.level ?? activeTab?.dungeon.level ?? null;

    useEffect(() => {
        if (!open) return;
        if (!detailLookup) {
            setFiche(null);
            setFicheLoading(false);
            setFicheError(null);
            return;
        }
        let cancelled = false;
        setFicheLoading(true);
        setFicheError(null);
        setFiche(null);
        void getMonsterFicheBySegment(detailLookup)
            .then((res) => {
                if (cancelled) return;
                if (res.success && res.data) {
                    const payload = res.data as {
                        monsterId: number;
                        name: string;
                        source: "siphon" | "unity";
                        data: unknown;
                    };
                    setFiche({
                        monsterId: payload.monsterId,
                        name: payload.name,
                        source: payload.source,
                        data: payload.data,
                    });
                } else {
                    setFicheError("Fiche détaillée indisponible pour cette créature.");
                }
            })
            .catch(() => {
                if (!cancelled) setFicheError("Fiche détaillée indisponible pour cette créature.");
            })
            .finally(() => {
                if (!cancelled) setFicheLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [open, detailLookup]);

    const roster = monsters.length > 0 && (
        <ul className="da-boss-roster">
            {monsters.map((monster) => (
                <li
                    key={monster.id}
                    className="da-boss-roster-item"
                    data-boss={monster.isBoss ? "true" : undefined}
                    data-active={rosterTarget?.id === monster.id ? "true" : undefined}
                >
                    <button
                        type="button"
                        className="da-boss-roster-btn"
                        onClick={() => {
                            if (monster.id > 0) setRosterTarget({ id: monster.id, name: monster.name });
                        }}
                        title={`Voir la fiche détaillée de ${monster.name}`}
                    >
                        <span className="da-boss-roster-icon">
                            <MonsterPortrait
                                monsterId={monster.id}
                                remoteUrl={monster.imageUrl}
                                alt=""
                                className="h-full w-full object-contain"
                            />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] font-semibold leading-tight">{monster.name}</span>
                            <span className="block text-[10px] text-muted-foreground">
                                {monster.isBoss ? "Boss" : "Monstre"}
                                {monster.level ? ` · Niv. ${monster.level}` : ""}
                            </span>
                        </span>
                    </button>
                </li>
            ))}
        </ul>
    );

    return (
        <Dialog open={open && dungeons.length > 0} onOpenChange={(next) => { if (!next) onClose(); }}>
            <DialogContent
                {...daScope}
                portalContainer={portalContainer}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal w-[min(64rem,calc(100vw-2rem))] max-h-[88dvh] gap-0 p-0"
            >
                <DialogHeader className="da-modal-head">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-[4px] border border-[color:var(--da-ln)] bg-[color:var(--da-field)]">
                            {rosterTarget ? (
                                <MonsterPortrait
                                    monsterId={rosterTarget.id}
                                    alt={rosterTarget.name}
                                    className="h-full w-full object-contain"
                                />
                            ) : activeTab ? (
                                <MonsterPortrait
                                    monsterId={activeTab.boss.id}
                                    remoteUrl={activeTab.boss.imageUrl}
                                    fallbackUrl={activeTab.data?.dungeon.imageUrl ?? activeTab.dungeon.imageUrl}
                                    alt={activeTab.boss.name}
                                    className="h-full w-full object-contain"
                                />
                            ) : (
                                <Swords className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                            )}
                        </span>
                        <div className="min-w-0">
                            <DialogTitle className="da-modal-title">
                                {(detailName || dungeonName) || "Fiche boss"}
                            </DialogTitle>
                            <DialogDescription className="da-modal-sub mt-0.5">
                                {dungeonName}
                                {headerLevel ? ` · Niv. ${headerLevel}` : ""}
                            </DialogDescription>
                        </div>
                    </div>
                    {tabs.length > 1 && (
                        <div className="da-boss-select-row">
                            <label className="da-boss-select-label" htmlFor="dofus-boss-select">
                                Boss du donjon
                            </label>
                            <select
                                id="dofus-boss-select"
                                className="da-boss-select"
                                value={activeTab?.key ?? ""}
                                onChange={(event) => {
                                    setRosterTarget(null);
                                    setSelectedBossKey(event.target.value);
                                }}
                                aria-label="Choisir le boss"
                            >
                                {tabs.map((tab) => (
                                    <option key={tab.key} value={tab.key}>
                                        {tab.boss.name} — {tab.data?.dungeon.name ?? tab.dungeon.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                </DialogHeader>

                <div className="da-modal-body custom-scrollbar space-y-4">
                    {loading ? (
                        <p className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Chargement de la fiche…
                        </p>
                    ) : !activeTab ? (
                        <p className="py-8 text-center text-xs text-muted-foreground">Fiche indisponible.</p>
                    ) : ficheLoading ? (
                        <p className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Chargement de la fiche de {detailName || "la créature"}…
                        </p>
                    ) : fiche ? (
                        <>
                            {rosterTarget && (
                                <button
                                    type="button"
                                    className="da-fiche-toolbar-btn"
                                    onClick={() => setRosterTarget(null)}
                                >
                                    Revenir à la fiche du boss : {activeTab.boss.name}
                                </button>
                            )}
                            <MonsterFicheView fiche={fiche} locale="fr" className="da-boss-fiche" />
                            {roster && (
                                <details className="da-boss-roster-details" open>
                                    <summary>Composition de la salle ({monsters.length})</summary>
                                    <div className="mt-2">{roster}</div>
                                </details>
                            )}
                        </>
                    ) : (
                        <>
                            {ficheError && (
                                <p className="da-fiche-section-hint" role="status">
                                    {ficheError}
                                </p>
                            )}
                            <section>
                                <div className="mb-2 flex items-baseline justify-between gap-2">
                                    <p className="da-fiche-title text-[13px]">Composition de la salle</p>
                                    <span className="da-coord">
                                        {monsters.length} monstre{monsters.length > 1 ? "s" : ""}
                                    </span>
                                </div>
                                {roster || (
                                    <p className="da-fiche-section-hint">Aucune composition locale pour ce donjon.</p>
                                )}
                            </section>
                        </>
                    )}
                </div>

                <div className="da-modal-foot">
                    {fullFicheHref && (
                        <a
                            href={fullFicheHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="da-fiche-link"
                        >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            Fiche complète
                        </a>
                    )}
                    <button type="button" className="da-fiche-toolbar-btn" onClick={onClose}>
                        Fermer
                    </button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
