"use client";

import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Tv2,
  Compass,
  Flame,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Target,
  Loader2,
  FileText,
  Shell,
  CircleDot,
  Circle,
  Fish,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useRaidOverlay } from "@/hooks/use-raid-overlay";
import { isDocumentPipSupported } from "@/hooks/use-guide-pip";
import { MapOverlayHeader } from "./map-overlay-panel";

interface RaidStratDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  worldId: number;
  onSelectCoords?: (x: number, y: number) => void;
}

type TabKey = "steps" | "mechanics" | "memo" | "burst";

const GIGALODON_STEPS = [
  {
    floor: "Étage -1",
    name: "Avant-poste des Explorateurs",
    coords: { x: 3, y: 2 },
    role: "Logistique & Nettoyage",
    tip: "Scinder en 3 escouades de 4. Vider les 18 groupes et miner les 4 filons de sel marin.",
    warning: "Sécurisez les 10 000 pts au coffre après les 2 premiers boss pour faire bondir le drop à 20%.",
  },
  {
    floor: "Étage -2",
    name: "Boss : Mureine des Abysses",
    coords: { x: 4, y: 7 },
    role: "Combat Boss 1",
    tip: "Pleine lumière (Niv. 4) obligatoire. Tuez les 3 monstres normaux (Madrépire, Kokayou, Léviatank) en priorité.",
    warning: "Pandawa cale la Mureine en coin ou combat à >10 PO pour bloquer Disperssssion.",
  },
  {
    floor: "Étage -3",
    name: "Falaise & Luminarium",
    coords: { x: 4, y: 12 },
    role: "Énigme du Mur",
    tip: "1 seul joueur clique sur la grille murale 4×4 des poissons-lanternes. ZÉRO sel à dépenser.",
    warning: "Si plusieurs joueurs cliquent en même temps, les états s'annulent et vous perdez du temps.",
  },
  {
    floor: "Étage -4",
    name: "Boss : Exécrabe le Géant",
    coords: { x: 9, y: 11 },
    role: "Combat Boss 2",
    tip: "Affrontez le crabe en Niv. 4. Notez l'ordre des 4 formes : Coquillage, Oursin, Perle, Poulpe !",
    warning: "Chaque erreur aux statues sous le lac inflige un malus direct de -1 000 points au raid.",
  },
  {
    floor: "Retour -1",
    name: "Dépôt des Récoltes (10 000 pts)",
    coords: { x: 3, y: 2 },
    role: "Validation Palier 20%",
    tip: "AUCUN échange en raid : TOUS les 12 joueurs doivent remonter au coffre déposer leurs ressources.",
    warning: "Dépasser 10 000 points fait bondir le drop du 4e fragment de 1% à 20% sur les Krak'Haine !",
  },
  {
    floor: "Étage -5",
    name: "Ossuaire & Krak'Haine",
    coords: { x: 10, y: 14 },
    role: "Drop Fragment 4",
    tip: "Avec le bonus 20% activé, le fragment tombe en 1 à 3 combats. Attention à l'os marin en [12,13] qui coupe l'autopilote !",
    warning: "Une fois les 4 fragments validés, tout le raid prend la cage de plongée en [10,14].",
  },
  {
    floor: "Étage -6",
    name: "Boss : Willorque des Profondeurs",
    coords: { x: 11, y: 16 },
    role: "Combat Boss 3",
    tip: "Willorque est SEUL. Pandawa le porte T1 et l'isole dans un coin à plus de 3 PO de toute lanterne/statue.",
    warning: "Zéro monstre, zéro orque spectre. Focus 100% DPS sur le boss (+10 000 pts au coffre).",
  },
  {
    floor: "Final",
    name: "Gigalodon le Souverain",
    coords: { x: 3, y: 2 },
    role: "Burst 3 Tours",
    tip: "3 tours pour envoyer un maximum de dégâts monocible. Jamais sur les 3 cases mêlée devant la gueule !",
    warning: "Restez en diagonale (évite Ultrasplash/Tournageoire) et gardez 3 cases d'écart (évite Gigarâle).",
  },
];

const LIGHT_LEVELS: {
  lvl: string;
  title: string;
  status: string;
  desc: string;
  tone: "ok" | "amber" | "warn";
}[] = [
  {
    lvl: "Niv. 4",
    title: "Pleine Lumière",
    status: "Idéal pour les Boss",
    desc: "Aucun buff pour les monstres. Niveau obligatoire avant de lancer Mureine et Exécrabe.",
    tone: "ok",
  },
  {
    lvl: "Niv. 3",
    title: "Lumière Moyenne",
    status: "Optimum Nettoyage",
    desc: "Monstres : +20% PV / +100 Puissance. Bon compromis rapidité / visibilité en exploration.",
    tone: "amber",
  },
  {
    lvl: "Niv. 2",
    title: "Pénombre",
    status: "Dangereux",
    desc: "Monstres : +50% PV / +250 Puissance. Remettez du sel rapidement.",
    tone: "warn",
  },
  {
    lvl: "Niv. 1",
    title: "Obscurité",
    status: "Critique",
    desc: "Monstres : +100% PV / +500 Puissance / +1 PM. Portée réduite.",
    tone: "warn",
  },
  {
    lvl: "Niv. 0",
    title: "Nuit Noire",
    status: "Aggro Totale",
    desc: "Monstres : +200% PV / +1000 Puissance / +2 PM. Aggro automatique sur toute la carte !",
    tone: "warn",
  },
];

const SHAPES = [
  { id: "coquillage", label: "Coquillage", icon: Shell, element: "Terre" },
  { id: "oursin", label: "Oursin", icon: CircleDot, element: "Air" },
  { id: "perle", label: "Perle", icon: Circle, element: "Feu" },
  { id: "poulpe", label: "Poulpe", icon: Fish, element: "Eau" },
];

export function RaidStratDrawer({
  isOpen,
  onClose,
  worldId,
  onSelectCoords,
}: RaidStratDrawerProps) {
  const { openRaidOverlay, closeRaidOverlay, isOpen: overlayIsOpen } = useRaidOverlay();
  const [activeTab, setActiveTab] = useState<TabKey>("steps");
  const [selectedShapes, setSelectedShapes] = useState<string[]>([]);
  const [launchLoading, setLaunchLoading] = useState(false);

  // Même famille que `RaidOverlayLaunchBanner` (`JAVASCRIPT-NEXTJS-1M`, mesure du
  // 16/11/2026, React #418) : une capacité **client** lue pendant le rendu produit un
  // HTML serveur différent du premier rendu navigateur. On la pose après le montage
  // (`false` au premier rendu).
  const [pipSupported, setPipSupported] = useState(false);
  useEffect(() => {
    setPipSupported(isDocumentPipSupported());
  }, []);
  const isGigalodon = worldId === 37;
  const raidSlug = isGigalodon ? "gigalodon" : "jardin-eternel";
  const raidName = isGigalodon ? "Gouffre du Gigalodon" : "Sanctuaire des Jardins Éternels";

  const handleLaunchOverlay = async () => {
    if (overlayIsOpen) {
      closeRaidOverlay();
      return;
    }
    setLaunchLoading(true);
    try {
      await openRaidOverlay({ raidSlug: isGigalodon ? "gigalodon" : "jardin-eternel" });
    } finally {
      setLaunchLoading(false);
    }
  };

  const handleToggleShape = (shapeId: string) => {
    if (selectedShapes.includes(shapeId)) {
      setSelectedShapes(selectedShapes.filter((s) => s !== shapeId));
    } else if (selectedShapes.length < 4) {
      setSelectedShapes([...selectedShapes, shapeId]);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.aside
          data-da="wakfu"
          data-block="emeraude"
          initial={{ opacity: 0, x: -420 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -420 }}
          transition={{ type: "spring", stiffness: 350, damping: 32 }}
          className="da-portal da-map-panel absolute left-0 top-0 z-[490] flex h-full w-[min(420px,95vw)] flex-col overflow-hidden select-none"
        >
          {/* ── EN-TÊTE ──────────────────────────────────────────────── */}
          <MapOverlayHeader
            title={raidName}
            subtitle="Stratégie de Raid · 12 Joueurs"
            onClose={onClose}
            closeLabel="Fermer la stratégie (Echap)"
          />

          {/* ── BANDEAU OVERLAY IN-GAME (HERO CTA) ───────────────────── */}
          <div className="da-map-section shrink-0">
            <div className="da-map-card space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="da-map-head-emblem">
                    <Tv2 size={13} aria-hidden="true" />
                  </span>
                  <span className="da-map-row-title">Overlay In-Game</span>
                </div>
                {pipSupported && (
                  <span className="da-map-badge" data-tone="acc">
                    <CheckCircle2 size={10} aria-hidden="true" />
                    PiP détachable
                  </span>
                )}
              </div>

              <p className="da-map-hint">
                Gardez les strats, positions et l'énigme des statues toujours affichées par-dessus votre jeu Dofus, sans alt-tab.
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleLaunchOverlay}
                  disabled={launchLoading}
                  className="da-map-cta flex-1"
                  data-variant={overlayIsOpen ? "danger" : "main"}
                >
                  {launchLoading ? (
                    <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Tv2 size={13} aria-hidden="true" />
                  )}
                  <span>
                    {launchLoading
                      ? "Ouverture…"
                      : overlayIsOpen
                      ? "Fermer l'overlay"
                      : "Lancer l'Overlay In-Game"}
                  </span>
                </button>

                {isGigalodon && (
                  <a
                    href="/guides/raid-gigalodon-dofus-guide"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="da-map-icon-btn"
                    title="Ouvrir le guide complet sur le site"
                    aria-label="Ouvrir le guide complet sur le site"
                  >
                    <FileText size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* ── ONGLETS DE NAVIGATION ────────────────────────────────── */}
          <div className="da-map-tabs" role="tablist" aria-label="Sections de la stratégie">
            {[
              { id: "steps" as TabKey, label: "Étapes" },
              { id: "mechanics" as TabKey, label: "Lumière" },
              { id: "memo" as TabKey, label: "Statues" },
              { id: "burst" as TabKey, label: "Burst" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className="da-map-tab flex-1 text-center"
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* ── CONTENU SCROLLABLE ───────────────────────────────────── */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
            {/* TAB 1 : ÉTAPES & PARCOURS */}
            {activeTab === "steps" && (
              <div className="space-y-2.5">
                <div className="da-map-hint flex items-center justify-between gap-2 px-1">
                  <span>Progression en 8 Étapes</span>
                  <span className="text-right">Cliquez sur une coordonnée pour centrer</span>
                </div>

                {GIGALODON_STEPS.map((step) => (
                  <div key={step.floor} className="da-map-card space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="da-map-badge" data-tone="acc">
                          {step.floor}
                        </span>
                        <h3 className="da-map-row-title">{step.name}</h3>
                      </div>

                      {onSelectCoords && (
                        <button
                          type="button"
                          onClick={() => onSelectCoords(step.coords.x, step.coords.y)}
                          className="da-map-chip shrink-0 normal-case tracking-normal"
                          title="Centrer la carte sur cette coordonnée"
                        >
                          <Compass size={10} aria-hidden="true" />
                          <span>[{step.coords.x}, {step.coords.y}]</span>
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {step.tip}
                    </p>

                    {step.warning && (
                      <div className="flex items-start gap-1.5 border-t border-border/60 pt-2 text-[10px] text-warning">
                        <AlertTriangle size={11} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{step.warning}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* TAB 2 : GESTION DE LA LUMIÈRE */}
            {activeTab === "mechanics" && (
              <div className="space-y-3">
                <div className="da-map-card text-[11px] leading-relaxed">
                  <div className="da-map-badge mb-1" data-tone="acc">
                    <Flame size={12} aria-hidden="true" />
                    Règle du Gouffre
                  </div>
                  <p className="text-muted-foreground">
                    Le sel marin miné sur les filons permet d'alimenter les lampes.
                    Maintenez le <strong className="text-foreground">Niveau 3</strong> pendant le nettoyage des couloirs,
                    et passez au <strong className="text-foreground">Niveau 4</strong> avant d'engager Mureine et Exécrabe.
                  </p>
                </div>

                <div className="space-y-2">
                  {LIGHT_LEVELS.map((level) => (
                    <div
                      key={level.lvl}
                      className="da-map-card space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={cn(
                              "h-2 w-2 shrink-0 rounded-full",
                              level.tone === "ok" ? "bg-success" : level.tone === "amber" ? "bg-warning" : "bg-danger",
                            )}
                            aria-hidden="true"
                          />
                          <span className="da-map-row-title">
                            {level.lvl} · {level.title}
                          </span>
                        </div>
                        <span className="da-map-badge shrink-0" data-tone={level.tone}>
                          {level.status}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {level.desc}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="da-map-card border-danger/40 text-[10px] leading-relaxed">
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
                    <p className="text-muted-foreground">
                      <strong className="text-foreground">Succès "Sel" :</strong> Si votre équipe dépose 100 sels dans le coffre, la lumière s'éteint définitivement pour toute la run. À proscrire pour une complétion de raid sereine !
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3 : MÉMO STATUES EXÉCRABE */}
            {activeTab === "memo" && (
              <div className="space-y-3.5">
                <div className="da-map-card space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="da-map-row-title">
                      Ordre des Statues du Lac (-4 bis)
                    </span>
                    {selectedShapes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedShapes([])}
                        className="da-map-chip normal-case tracking-normal"
                      >
                        <RotateCcw size={10} aria-hidden="true" />
                        Effacer
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Pendant le combat contre <strong className="text-foreground">Exécrabe</strong> (-4), 4 formes apparaissent tour à tour. Notez leur ordre ici d'un simple clic pour aller activer les statues correspondantes au fond du lac :
                  </p>

                  {/* Séquence actuelle */}
                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {[0, 1, 2, 3].map((idx) => {
                      const shapeId = selectedShapes[idx];
                      const shape = SHAPES.find((s) => s.id === shapeId);
                      const ShapeIcon = shape?.icon;
                      return (
                        <div
                          key={idx}
                          className={cn(
                            "flex h-14 flex-col items-center justify-center rounded-lg border transition-all",
                            shape
                              ? "border-primary/60 bg-primary/15 text-foreground"
                              : "border-dashed border-border/60 bg-surface/40 text-muted-foreground/50"
                          )}
                          data-active={shape ? "true" : undefined}
                        >
                          <span className="mb-0.5 font-mono text-[9px] text-muted-foreground">
                            #{idx + 1}
                          </span>
                          <span className="flex h-5 items-center justify-center text-sm font-bold">
                            {ShapeIcon ? <ShapeIcon size={16} aria-hidden="true" /> : "—"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Boutons de sélection */}
                <div className="grid grid-cols-2 gap-2">
                  {SHAPES.map((shape) => {
                    const isSelected = selectedShapes.includes(shape.id);
                    const positionIndex = selectedShapes.indexOf(shape.id);
                    const ShapeIcon = shape.icon;
                    return (
                      <button
                        key={shape.id}
                        type="button"
                        onClick={() => handleToggleShape(shape.id)}
                        aria-pressed={isSelected}
                        data-active={isSelected ? "true" : undefined}
                        className="da-map-card flex items-center justify-between text-left transition-all"
                      >
                        <div className="flex items-center gap-2">
                          <ShapeIcon size={16} className="text-primary" aria-hidden="true" />
                          <span className="text-xs font-semibold">{shape.label}</span>
                        </div>
                        {isSelected && (
                          <span className="da-map-count">
                            {positionIndex + 1}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <p className="da-map-hint text-center">
                  Astuce : ces formes sont synchronisées en direct dans l'Overlay In-Game.
                </p>
              </div>
            )}

            {/* TAB 4 : BURST GIGALODON */}
            {activeTab === "burst" && (
              <div className="space-y-3">
                <div className="da-map-card space-y-2 border-danger/40">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-danger">
                    <Target size={13} aria-hidden="true" />
                    Les 3 Règles Sacrées (3 Tours de Burst)
                  </div>
                  <div className="space-y-2 pt-1 text-[11px]">
                    <div className="flex items-start gap-2 text-muted-foreground">
                      <span className="da-map-count shrink-0">1</span>
                      <span>
                        <strong className="text-foreground">Jamais sur les 3 cases face à la gueule :</strong> le monstre avale tout joueur devant lui et l'élimine immédiatement de la run.
                      </span>
                    </div>
                    <div className="flex items-start gap-2 text-muted-foreground">
                      <span className="da-map-count shrink-0">2</span>
                      <span>
                        <strong className="text-foreground">Placement en diagonale :</strong> esquive automatiquement les cônes de sorts <em>Ultrasplash</em> et <em>Tournageoire</em>.
                      </span>
                    </div>
                    <div className="flex items-start gap-2 text-muted-foreground">
                      <span className="da-map-count shrink-0">3</span>
                      <span>
                        <strong className="text-foreground">3 cases d'écart minimum entre chaque allié :</strong> le sort <em>Gigarâle</em> ricoche et inflige 700 dégâts par allié à portée.
                      </span>
                    </div>
                  </div>
                </div>

                <div className="da-map-card space-y-2">
                  <span className="da-map-section-title">
                    Paliers de Score &amp; Dégâts
                  </span>
                  <div className="space-y-1.5">
                    {[
                      { dmg: "100 000 dégâts", pts: "+5 000 pts" },
                      { dmg: "250 000 dégâts", pts: "+9 000 pts" },
                      { dmg: "500 000 dégâts", pts: "+12 000 pts" },
                      { dmg: "1 000 000 dégâts (Palier Max)", pts: "+15 000 pts" },
                    ].map((row) => (
                      <div
                        key={row.dmg}
                        className="flex items-center justify-between rounded-lg border border-border/40 bg-background/40 p-2 font-mono text-xs"
                      >
                        <span className="text-muted-foreground">{row.dmg}</span>
                        <span className="font-bold text-primary">{row.pts}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
