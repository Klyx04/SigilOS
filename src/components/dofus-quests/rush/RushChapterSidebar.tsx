"use client";

import React, { useState, useMemo } from "react";
import { 
  Sword, Users, Sparkles, ExternalLink, 
  Layers, Check, Copy, CheckCheck, DoorOpen
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getMetierIconPath, isInfoSequence, RUSH_RESOURCES_PICTO } from "@/lib/rush-guide-utils";
import { stepCounts } from "@/lib/rush-choice-groups";
import { copyToClipboard } from "@/lib/clipboard";
import { ResourceImage } from "@/components/dofus-quests/ResourceImage";
// UNE SEULE agrégation des ressources pour tout le module (V-A) : ce rail appelle la
// MÊME source que l'overlay, la modale, les guides public/interne et le pré-chauffage.
import { aggregateRushResources, getDungeons } from "@/app/overlay/guide/[guildId]/[slug]/components/overlay-utils";
import { isRushNonQuestBlock } from "@/lib/rush-block-types";
import { rushDungeonBaseKey } from "@/lib/rush-chapter-dungeons";
import { RushBossFicheButton } from "@/components/dofus-quests/rush/RushBossFicheButton";
import { RushMetierMembersModal } from "@/components/dofus-quests/rush/RushMetierMembersModal";
import type { RushMilestone } from "@/types/rush-guide-types";

type Sequence = {
  id: string;
  subGuideRef: string;
  subGuideName: string;
  isOptional: boolean;
  dungeon?: { id: string; name: string } | null;
  dungeons?: { id: string; name: string }[];
  activityTags?: Array<{
    type: string;
    name?: string;
    level?: number;
    count?: number;
    color?: string;
    url?: string;
    id?: string;
    imageUrl?: string;
    quantity?: number;
  }>;
};

type Milestone = {
  id: string;
  title: string;
  chapter: number;
  chapterLabel: string;
  accentColor?: string | null;
  sequences: Sequence[];
  type?: string;
};

interface RushChapterSidebarProps {
  milestones: Milestone[];
  completedSeqIds: Set<string>;
  activeMilestoneId?: string | null;
  className?: string;
  /** Pilotage externe du chapitre sélectionné (sync au clic d'un chapitre dans le feed). */
  selectedChapter?: number | "ALL";
  onSelectChapter?: (chapter: number | "ALL") => void;
  /**
   * Bloc affiché — PRIORITAIRE sur `selectedChapter`. Quand il est fourni, la progression,
   * les donjons/métiers et les objets requis sont calculés sur **ce bloc** (ce que fait
   * déjà l'overlay), et non sur le chapitre entier (mesure du 12/11/2026 : un chapitre
   * affichait « 1 / 89 quêtes » et 20 donjons alors que le bloc courant en a 2).
   */
  selectedMilestoneId?: string | null;
  /**
   * Le toggle « Masquer les étapes faites » du guide PRIME sur la liste « Objets requis » :
   * quand il est actif, les objets déjà fournis sortent et le filtre local
   * « Restantes/Toutes » n'est plus rendu (un seul état pour une même chose, sur les
   * deux surfaces qui montent ce rail).
   */
  hideProvidedResources?: boolean;
  /**
   * Masque la liste « Chapitres » du rail. Le guide public affiche le sommaire
   * dans sa colonne de gauche (`RushChapterNav`) : sans ça les chapitres
   * apparaîtraient deux fois à l'écran. Défaut `false` ⇒ le dashboard, qui ne
   * passe rien, rend exactement ce qu'il rendait (parité public ↔ interne).
   */
  hideChapters?: boolean;
  /** Guilde de la surface (`"public"` côté guide public) : fiches boss + artisans. */
  guildId?: string | null;
}

export function RushChapterSidebar({
  milestones,
  completedSeqIds,
  activeMilestoneId,
  className,
  selectedChapter: selectedChapterProp,
  onSelectChapter,
  selectedMilestoneId,
  hideProvidedResources = false,
  hideChapters = false,
  guildId = null,
}: RushChapterSidebarProps) {
  const [metierTarget, setMetierTarget] = useState<{ name: string; level?: number } | null>(null);
  // Liste des chapitres distincts
  const chapters = useMemo(() => {
    const map = new Map<number, { chapter: number; label: string; milestones: Milestone[] }>();
    for (const ms of milestones) {
      if (isRushNonQuestBlock(ms.type)) continue;
      if (!map.has(ms.chapter)) {
        map.set(ms.chapter, {
          chapter: ms.chapter,
          label: ms.chapterLabel || `Chapitre ${ms.chapter}`,
          milestones: [],
        });
      }
      map.get(ms.chapter)!.milestones.push(ms);
    }
    return Array.from(map.values()).sort((a, b) => a.chapter - b.chapter);
  }, [milestones]);

  // Trouver le chapitre actif par défaut (celui qui contient activeMilestoneId ou le premier incomplet)
  const defaultChapter = useMemo(() => {
    if (activeMilestoneId) {
      const found = milestones.find((m) => m.id === activeMilestoneId);
      if (found) return found.chapter;
    }
    for (const ch of chapters) {
      // Un chapitre n'est « terminé » que sur ses étapes COCHABLES : un encart
      // `info_sequence` n'a pas de case, il ne peut donc pas être validé (même règle
      // que les compteurs du guide public/dashboard/overlay).
      const allSeq = ch.milestones.flatMap((m) => m.sequences.filter((s) => !isInfoSequence(s)));
      const counts = stepCounts(allSeq, completedSeqIds);
      const isDone = counts.total > 0 && counts.done === counts.total;
      if (!isDone) return ch.chapter;
    }
    return chapters[0]?.chapter || 1;
  }, [activeMilestoneId, milestones, chapters, completedSeqIds]);

  const [internalChapter, setInternalChapter] = useState<number | "ALL">(defaultChapter);
  const [hideCompletedItems, setHideCompletedItems] = useState(false);
  // Pilotage externe : si `selectedChapter` est fournie (clic d'un chapitre dans le
  // feed), la sidebar est « contrôlée » ; sinon comportement autonome (défaut auto).
  const selectedChapter = selectedChapterProp ?? internalChapter;
  const handleSelectChapter = (c: number | "ALL") => {
    setInternalChapter(c);
    onSelectChapter?.(c);
  };

  // Milestones du chapitre sélectionné — ou LE bloc quand la surface pilote par bloc.
  const currentMilestones = useMemo(() => {
    if (selectedMilestoneId) {
      return milestones.filter((m) => m.id === selectedMilestoneId);
    }
    if (selectedChapter === "ALL") {
      return milestones.filter((m) => !isRushNonQuestBlock(m.type));
    }
    return milestones.filter((m) => m.chapter === selectedChapter && !isRushNonQuestBlock(m.type));
  }, [milestones, selectedChapter, selectedMilestoneId]);

  // Calcul des métriques du chapitre
  const stats = useMemo(() => {
    let totalSequences = 0;
    let completedSequences = 0;

    for (const ms of currentMilestones) {
      const steps = ms.sequences.filter((seq) => !isInfoSequence(seq));
      const counts = stepCounts(steps, completedSeqIds);
      totalSequences += counts.total;
      completedSequences += counts.done;
    }

    const percent = totalSequences > 0 ? Math.round((completedSequences / totalSequences) * 100) : 0;

    return {
      totalSequences,
      completedSequences,
      percent,
    };
  }, [currentMilestones, completedSeqIds]);

  // ─── S7 : « Ce qu'il faut prévoir » — donjons & métiers requis du chapitre ────
  // Dérivés des séquences déjà passées au composant (aucun fetch supplémentaire).
  const chapterDungeons = useMemo(() => {
    const byKey = new Map<
      string,
      {
        id?: string;
        slug?: string;
        name: string;
        imageUrl?: string;
        bossName?: string;
        level?: number | null;
        choiceGroup: string | null;
        choiceLabel: string | null;
      }
    >();
    for (const ms of currentMilestones) {
      for (const seq of ms.sequences) {
        // Source canonique : `getDungeons` découpe les tags multi « A / B / C »,
        // rattache les groupes « au choix » et résout les variantes (niv. N) — fini
        // les lignes brutes « A / B / C » et les placeholders sans image.
        for (const d of getDungeons(seq as any)) {
          const rawName = (d.name || d.bossName || "").trim();
          if (!rawName) continue;
          const groupKey = d.choiceGroup ? `${seq.id}:${d.choiceGroup}` : null;
          const key = `${groupKey ?? ""}::${rushDungeonBaseKey(rawName)}`;
          const previous = byKey.get(key);
          if (!previous) {
            byKey.set(key, {
              id: d.id,
              slug: d.slug,
              name: rawName,
              imageUrl: d.imageUrl,
              bossName: d.bossName,
              level: d.level ?? null,
              choiceGroup: groupKey,
              choiceLabel: d.choiceLabel ?? null,
            });
          } else {
            if (!previous.imageUrl && d.imageUrl) previous.imageUrl = d.imageUrl;
            if (!previous.bossName && d.bossName) previous.bossName = d.bossName;
            if (!previous.id && d.id) previous.id = d.id;
            if (!previous.slug && d.slug) previous.slug = d.slug;
            if (previous.level == null && d.level != null) previous.level = d.level;
            if (previous.name.length > rawName.length) previous.name = rawName;
          }
        }
      }
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [currentMilestones]);

  const chapterDungeonGroups = useMemo(() => {
    const solo = chapterDungeons.filter((entry) => !entry.choiceGroup);
    const groups = new Map<
      string,
      { key: string; label: string; dungeons: typeof chapterDungeons }
    >();
    for (const entry of chapterDungeons) {
      if (!entry.choiceGroup) continue;
      const group = groups.get(entry.choiceGroup) ?? {
        key: entry.choiceGroup,
        label: entry.choiceLabel || "Au choix",
        dungeons: [],
      };
      group.dungeons.push(entry);
      groups.set(entry.choiceGroup, group);
    }
    return { solo, groups: [...groups.values()] };
  }, [chapterDungeons]);

  const chapterMetiers = useMemo(() => {
    const seen = new Map<string, { name: string; level?: number }>();
    for (const ms of currentMilestones) {
      for (const seq of ms.sequences) {
        for (const tag of seq.activityTags || []) {
          if (tag.type === "metier" && tag.name) {
            const key = tag.name.trim().toLowerCase();
            if (!seen.has(key)) seen.set(key, { name: tag.name, level: tag.level });
          }
        }
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [currentMilestones]);

  // ─── « Objets requis » : UNE seule agrégation, celle de tout le module (V-A) ───
  // Avant, ce rail recalculait sa propre liste (clé = nom seul, `quantity || count`) :
  // deux objets distincts portant le même nom fusionnaient, l'icône suivait le premier
  // id rencontré, et les phrases « instruction » étaient comptées comme des objets.
  // On appelle donc la source unique `aggregateRushResources` (clé `rushResourceKey`
  // = id + nom normalisé, `count ?? quantity`, exclusions partagées) — celle de la
  // modale, de l'overlay, des guides public/interne et du pré-chauffage.
  // ⚠️ Mesure du 10/10/2026 : les 2 écarts de comptage (« Reflet onirique » : ids
  // 22058 invalide / 32079 — « Moyenne pierre d'âme » : id 9687, nom désapparié) sont
  // des défauts de DONNÉES (lot V-B) ; la clé canonique, elle, ne les mélange plus.
  const rushResources = useMemo(() => {
    // Le rail reçoit une vue structurelle des jalons (contrat volontairement souple) ;
    // l'agrégation canonique, elle, prend des `RushMilestone` — même conversion que
    // les autres surfaces (dashboard, guide public, pré-chauffage).
    const milestones = currentMilestones as unknown as RushMilestone[];
    const totals = aggregateRushResources(milestones);
    const remaining = new Map(
      aggregateRushResources(milestones, completedSeqIds).map((r) => [r.key, r.count])
    );

    return totals
      .map((r) => ({
        key: r.key,
        id: r.id,
        name: r.name,
        imageUrl: r.imageUrl,
        level: r.levels?.[0],
        totalQuantity: r.count,
        remainingQuantity: remaining.get(r.key) ?? 0,
        isCompleted: !remaining.has(r.key),
      }))
      .sort((a, b) => {
        // Tri d'affichage du rail (le reste à préparer d'abord, puis le volume) —
        // la donnée, elle, vient entièrement de l'agrégation canonique.
        if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
        return b.totalQuantity - a.totalQuantity;
      });
  }, [currentMilestones, completedSeqIds]);

  // Un SEUL état pour la liste « Objets requis » : le toggle du guide prime, sinon la
  // bascule locale du bloc (qui disparaît quand le guide impose l'état).
  const hideProvided = hideProvidedResources || hideCompletedItems;
  const visibleItems = useMemo(() => {
    if (hideProvided) return rushResources.filter((it) => !it.isCompleted);
    return rushResources;
  }, [rushResources, hideProvided]);

  const currentChapterLabel = useMemo(() => {
    // Mode bloc : le nom du bloc courant (l'overlay affiche exactement ça), sinon le
    // libellé du chapitre — jamais un libellé inventé.
    if (selectedMilestoneId) {
      const block = milestones.find((m) => m.id === selectedMilestoneId);
      if (block) return block.title;
    }
    if (selectedChapter === "ALL") return "Tout le Guide";
    const found = chapters.find((c) => c.chapter === selectedChapter);
    return found?.label || `Chapitre ${selectedChapter}`;
  }, [chapters, selectedChapter, selectedMilestoneId, milestones]);

  return (
    <aside
      className={cn(
        // Rail de droite : UNE seule zone de défilement — celle-ci (`max-h` + `overflow-y-auto`
        // posés par la surface qui l'affiche, cf. guide public et dashboard). Les blocs sont
        // `shrink-0` et leurs listes n'ont PLUS de `max-h` interne : sans ça le flex comprimait
        // « Chapitres » et « Objets requis » au lieu de faire défiler le rail (mesure Playwright
        // du 08/10/2026 : 201 px pour 242 px de contenu, et 2 barres de défilement imbriquées).
        // `min-h-0` : un enfant flex refuse par défaut de descendre sous la taille de son contenu.
        "flex min-h-0 flex-col gap-3.5 bg-surface p-4 rounded-[6px] border border-border",
        className
      )}
    >
      {/* Chapitres — masqués quand la surface affiche déjà `RushChapterNav`
          ailleurs (guide public). Sans cette garde, la liste apparaîtrait deux
          fois à l'écran. */}
      {!hideChapters && (
        <>
          <div className="flex shrink-0 items-center justify-between border-b border-border pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Layers className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="text-xs font-medium text-foreground">Chapitres</span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-muted-foreground">{chapters.length}</span>
          </div>

          {/* Sommaire des chapitres — hauteur NATURELLE : c'est le rail qui défile, pas lui. */}
          <div className="flex shrink-0 flex-col gap-1">
            {chapters.map((ch) => {
              const allSeq = ch.milestones.flatMap((m) => m.sequences.filter((s) => !isInfoSequence(s)));
              const counts = stepCounts(allSeq, completedSeqIds);
              const doneSeq = counts.done;
              const totalSeq = counts.total;
              const pct = totalSeq > 0 ? Math.round((doneSeq / totalSeq) * 100) : 0;
              const active = selectedChapter === ch.chapter;
              const isDone = totalSeq > 0 && doneSeq === totalSeq;
              return (
                <button key={ch.chapter} type="button" onClick={() => handleSelectChapter(ch.chapter)}
                  className={cn("w-full min-h-9 flex items-center gap-2.5 px-2 py-1.5 rounded-[4px] border transition-colors text-left",
                    active ? "bg-elevated border-border" : "border-transparent hover:border-border")}>
                  <span className={cn("w-5 h-5 shrink-0 rounded-[3px] flex items-center justify-center text-[11px] font-mono border",
                    isDone ? "border-success text-success" : active ? "border-warning text-warning" : "border-border text-muted-foreground")}>{isDone ? <Check className="w-3 h-3" strokeWidth={2}/> : ch.chapter}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs text-foreground truncate">{ch.label}</span>
                    <span className="block h-[3px] rounded-[2px] bg-elevated mt-1 overflow-hidden"><span className="block h-full rounded-[2px] bg-success" style={{ width: `${pct}%` }}/></span>
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-muted-foreground">{doneSeq}/{totalSeq}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {/* ─── Progression du Chapitre ─── */}
      <div className="flex shrink-0 items-center gap-4 bg-elevated p-3 rounded-[6px] border border-border">
        <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
          <svg className="w-12 h-12 transform -rotate-90" viewBox="0 0 36 36">
            <path
              className="text-border"
              strokeWidth="5"
              stroke="currentColor"
              fill="none"
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
            />
            <path
              className="text-success transition-all duration-300"
              strokeDasharray={`${stats.percent}, 100`}
              strokeWidth="5"
              stroke="currentColor"
              fill="none"
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
            />
          </svg>
          <span className="absolute font-mono tabular-nums text-xs text-foreground">{stats.percent}%</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] text-muted-foreground">Progression</p>
          <p className="text-sm font-mono tabular-nums text-foreground truncate">
            {stats.completedSequences} / {stats.totalSequences}
            <span className="text-xs font-sans text-muted-foreground ml-1">quêtes</span>
          </p>
          <p className="text-[11px] text-muted-foreground truncate">{currentChapterLabel}</p>
        </div>
      </div>

      {/* ─── Donjons & Métiers requis ─── */}
      {(chapterDungeons.length > 0 || chapterMetiers.length > 0) && (
        <div className="flex shrink-0 flex-col gap-2.5 bg-elevated p-3 rounded-[6px] border border-border">
            {chapterDungeons.length > 0 && (
              <div>
                <p className="text-[11px] text-muted-foreground mb-1">Donjons à prévoir</p>
                <div className="flex flex-col gap-1.5">
                  {chapterDungeonGroups.solo.map((d) => (
                    <RushBossFicheButton
                      key={d.id || d.name}
                      dungeon={d}
                      guildId={guildId}
                      title={`Ouvrir la fiche de ${d.bossName || d.name}`}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] text-left text-xs text-foreground min-w-0 max-w-full transition-colors hover:text-success focus-visible:outline-2 focus-visible:outline-success/50"
                    >
                      {d.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.imageUrl} alt="" title={d.name} className="w-7 h-7 object-contain shrink-0" />
                      ) : (
                        <DoorOpen className="w-5 h-5 text-muted-foreground shrink-0" />
                      )}
                      <span className="min-w-0 break-words underline decoration-transparent underline-offset-2 hover:decoration-current">
                        {d.name}
                      </span>
                    </RushBossFicheButton>
                  ))}
                  {chapterDungeonGroups.groups.map((group) => (
                    <div
                      key={group.key}
                      className="rounded-[5px] border border-border/70 bg-surface/60 px-2 py-1.5"
                    >
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {group.label} — un seul suffit
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {group.dungeons.map((d) => (
                          <RushBossFicheButton
                            key={`${group.key}-${d.id || d.name}`}
                            dungeon={d}
                            guildId={guildId}
                            title={`Ouvrir la fiche de ${d.bossName || d.name}`}
                            className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-[4px] border border-border bg-elevated px-1.5 py-1 text-left text-[11px] text-foreground transition-colors hover:border-success/40 hover:text-success focus-visible:outline-2 focus-visible:outline-success/50"
                          >
                            {d.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={d.imageUrl} alt="" title={d.name} className="h-5 w-5 object-contain shrink-0" />
                            ) : (
                              <DoorOpen className="h-4 w-4 text-muted-foreground shrink-0" />
                            )}
                            <span className="min-w-0 break-words">{d.name}</span>
                          </RushBossFicheButton>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {chapterMetiers.length > 0 && (
              <div>
                <p className="text-[11px] text-muted-foreground mb-1">Métiers requis</p>
                <div className="flex flex-col gap-1.5">
                  {chapterMetiers.map((m) => (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => setMetierTarget({ name: m.name, level: m.level })}
                      title={`Voir qui a ${m.name}${m.level ? ` au niveau ${m.level}+` : ""} dans la guilde`}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] text-left text-xs text-foreground min-w-0 max-w-full transition-colors hover:text-success focus-visible:outline-2 focus-visible:outline-success/50"
                    >
                      {/* Picto du métier réel (référentiel des 20 métiers), posé NU. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={getMetierIconPath(m.name)} alt="" title={m.name} className="w-5 h-5 object-contain shrink-0" />
                      <span className="min-w-0 break-words underline decoration-transparent underline-offset-2 hover:decoration-current">{m.name}</span>
                      {m.level ? <b className="font-mono font-medium text-muted-foreground shrink-0">{m.level}</b> : null}
                    </button>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}
      <RushMetierMembersModal
        open={!!metierTarget}
        onClose={() => setMetierTarget(null)}
        guildId={guildId}
        metierName={metierTarget?.name ?? ""}
        requiredLevel={metierTarget?.level ?? null}
      />

      {/* ─── Objets & Ressources nécessaires ─── */}
      {/* ─── Objets & Ressources nécessaires — MASQUÉ sous `xl` ───
          Au doigt, la même liste vit déjà dans la modale « Ressources à prévoir » (bouton
          de la barre d'actions) : l'afficher aussi sous le contenu allongeait la page de
          ~2 900 px pour rien (mesure Playwright du 08/10/2026 à 390 px). Le rail garde sur
          mobile ce qui n'a pas d'équivalent : sommaire des chapitres, progression, donjons
          et métiers à prévoir. */}
      <div className="hidden shrink-0 flex-col gap-2 bg-elevated p-3 rounded-[6px] border border-border xl:flex">
        <div className="flex flex-col gap-2 border-b border-border pb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {/* Picto RÉEL du jeu (source unique `RUSH_RESOURCES_PICTO`) — le carré
                Lucide `Package` était un placeholder, absent des 2 autres surfaces. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={RUSH_RESOURCES_PICTO} alt="" loading="lazy" className="w-3.5 h-3.5 object-contain shrink-0" />
            <h4 className="text-xs text-foreground truncate min-w-0 flex-1">
              Objets requis
            </h4>
            <span className="font-mono tabular-nums text-[11px] text-muted-foreground shrink-0 whitespace-nowrap">
              ({rushResources.length})
            </span>
          </div>
          {rushResources.length > 0 && !hideProvidedResources && (
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[4px] bg-surface border border-border">
              <button
                onClick={() => setHideCompletedItems(true)}
                className={cn("px-1.5 py-1 rounded-[3px] text-[11px] transition-colors text-center", hideCompletedItems ? "bg-success text-success-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                Restantes
              </button>
              <button
                onClick={() => setHideCompletedItems(false)}
                className={cn("px-1.5 py-1 rounded-[3px] text-[11px] transition-colors text-center", !hideCompletedItems ? "bg-success text-success-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                Toutes
              </button>
            </div>
          )}
        </div>
        {rushResources.length > 0 && (
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{hideProvided ? "Encore requis" : "Total"}</span>
            <span className="font-mono tabular-nums text-foreground">{visibleItems.length}</span>
          </div>
        )}

        {visibleItems.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {visibleItems.map((item) => (
              <div
                key={item.key}
                className={cn(
                  "flex items-center justify-between gap-2 p-1.5 rounded-[4px] border transition-colors text-xs",
                  item.isCompleted
                    ? "border-border opacity-40"
                    : "bg-surface border-border hover:border-foreground/20"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {item.imageUrl ? (
                    /* Ressource : asset du jeu posé NU (plus de tuile sous l'icône). */
                    <ResourceImage id={item.id} imageUrl={item.imageUrl} alt={item.name} className="w-6 h-6 object-contain shrink-0" />
                  ) : (
                    /* Pas d'image d'objet : picto ressources du jeu (jamais un carré
                       Lucide `Package`, la même source unique que le reste). */
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={RUSH_RESOURCES_PICTO} alt="" loading="lazy" className="w-4 h-4 object-contain shrink-0 opacity-60" />
                  )}
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => { copyToClipboard(item.name).then((ok) => { if (ok) toast.success(`Nom copié : ${item.name}`, { duration: 1600 }); }); }}
                      title={`Copier le nom « ${item.name} »`}
                      aria-label={`Copier le nom ${item.name}`}
                      className={cn(
                        // Nom COMPLET (plus de `truncate`) : un objet Dofus porte parfois
                        // un nom long, et un nom mangé ne sert à rien.
                        "font-medium text-xs text-left block w-full max-w-full break-words",
                        item.isCompleted ? "line-through text-muted-foreground" : "text-foreground",
                        "hover:text-success transition-colors cursor-pointer"
                      )}
                    >
                      {item.name}
                    </button>
                    {item.level && (
                      <span className="text-[10px] font-mono text-muted-foreground block">Niv. {item.level}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={cn(
                      "font-mono tabular-nums text-xs px-1.5 py-0.5 rounded-[3px] border",
                      item.isCompleted
                        ? "border-border text-muted-foreground"
                        : "border-border text-foreground"
                    )}
                  >
                    {hideCompletedItems
                      ? `×${item.remainingQuantity}`
                      : `×${item.totalQuantity}`}
                  </span>
                  {item.isCompleted && (
                    <Check className="w-3.5 h-3.5 text-[#4fd1a5] shrink-0" />
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-6 text-center text-[#9aa7b4] text-xs">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={RUSH_RESOURCES_PICTO} alt="" loading="lazy" className="w-6 h-6 mx-auto mb-1 opacity-40 object-contain" />
            <p className="font-bold">Aucune ressource répertoriée</p>
            <p className="text-[10px] text-[#78828f]">pour ce chapitre.</p>
          </div>
        )}
      </div>
    </aside>
  );
}
