"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { Ship, Check, RotateCcw, Copy, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { copyToClipboard } from "@/lib/clipboard";
import { useI18n } from "@/lib/i18n/client";
import {
  sanitizeJardinsEnigmaState,
  type JardinsEnigmaState,
  type JardinsEnigmaTab,
} from "@/lib/raid-overlay-ui";

export interface JardinsEnigmaTrackerProps {
  compact?: boolean;
  defaultTab?: JardinsEnigmaTab;
  onCopyTravel?: (cmd: string) => void;
  /** État partagé (session live Redis) : prioritaire sur le localStorage quand il est fourni. */
  syncedState?: JardinsEnigmaState | null;
  /** Remonte les modifications locales vers l'état partagé (debounce côté composant). */
  onSyncedStateChange?: (next: JardinsEnigmaState) => void;
}

const ENIGMA_STORAGE_KEY = "sigilos:jardin:enigma-tracker:v1";

function readPersistedEnigmaState(): JardinsEnigmaState {
  if (typeof window === "undefined") return sanitizeJardinsEnigmaState(null);
  try {
    const raw = window.localStorage.getItem(ENIGMA_STORAGE_KEY);
    return sanitizeJardinsEnigmaState(raw ? JSON.parse(raw) : null);
  } catch {
    return sanitizeJardinsEnigmaState(null);
  }
}

function getPiecesEchecs(isEn: boolean) {
  return [
    { id: "tour-blanche", name: isEn ? "White Rook" : "Tour blanche", sprite: "/images/guides/sanctuaire/enigmes/tour-blanche.png" },
    { id: "tour-noire", name: isEn ? "Black Rook" : "Tour noire", sprite: "/images/guides/sanctuaire/enigmes/tour-noire.png" },
    { id: "fou-blanc", name: isEn ? "White Bishop" : "Fou blanc", sprite: "/images/guides/sanctuaire/enigmes/fou-blanc.png" },
    { id: "fou-noir", name: isEn ? "Black Bishop" : "Fou noir", sprite: "/images/guides/sanctuaire/enigmes/fou-noir.png" },
  ];
}

const COLS_ECHECS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"];
const ROWS_ECHECS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"];

function getBelladoneItems(isEn: boolean) {
  return [
    { id: "crayon", name: isEn ? "Pencils" : "Crayons", icon: "/images/guides/sanctuaire/enigmes/crayons.png" },
    { id: "bobine", name: isEn ? "Spool" : "Bobine", icon: "/images/guides/sanctuaire/enigmes/bobine.png" },
    { id: "lanterne", name: isEn ? "Lantern" : "Lanterne", icon: "/images/guides/sanctuaire/enigmes/lanterne.png" },
    { id: "kamas", name: "Kamas", icon: "/images/guides/sanctuaire/enigmes/kamas.png" },
    { id: "arakne", name: "Arakne", icon: "/images/guides/sanctuaire/enigmes/arakne.png" },
    { id: "bougie", name: isEn ? "Candle" : "Bougie", icon: "/images/guides/sanctuaire/enigmes/bougie.png" },
    { id: "bague", name: isEn ? "Ring" : "Bague", icon: "/images/guides/sanctuaire/enigmes/bague.png" },
    { id: "regle", name: isEn ? "Ruler" : "Règle", icon: "/images/guides/sanctuaire/enigmes/regle.png" },
  ];
}

const ROMAINS = ["I", "II", "III", "IV"] as const;

function getEnigmaColors(isEn: boolean) {
  return [
    { id: "orange", label: isEn ? "Orange / Yellow" : "Orange / Jaune", hex: "#EF9F27" },
    { id: "bleu", label: isEn ? "Blue" : "Bleu", hex: "#38bdf8" },
    { id: "rouge", label: isEn ? "Red" : "Rouge", hex: "#f43f5e" },
    { id: "vert", label: isEn ? "Green" : "Vert", hex: "#10b981" },
  ] as const;
}

const STATUE_SPRITES = [
  { id: "statue1", name: "Fracamélia", sprite: "/images/guides/sanctuaire/enigmes/fracamelia.png" },
  { id: "statue2", name: "Tritulipe", sprite: "/images/guides/sanctuaire/enigmes/tritulipe.png" },
  { id: "statue3", name: "Muguégide", sprite: "/images/guides/sanctuaire/enigmes/muguegide.png" },
  { id: "statue4", name: "Dahliane", sprite: "/images/guides/sanctuaire/enigmes/dahliane.png" },
];

function getJardinsDirections(isEn: boolean) {
  return [
    {
      id: "haut",
      label: isEn ? "Top (North)" : "Haut (Nord)",
      arrow: "▲",
      img1: "/images/guides/sanctuaire/enigmes/top.jpg",
      img2: "/images/guides/sanctuaire/enigmes/minitop.jpg",
    },
    {
      id: "bas",
      label: isEn ? "Bottom (South)" : "Bas (Sud)",
      arrow: "▼",
      img1: "/images/guides/sanctuaire/enigmes/bottom.jpg",
      img2: "/images/guides/sanctuaire/enigmes/minibottom.jpg",
    },
    {
      id: "gauche",
      label: isEn ? "Left (West)" : "Gauche (Ouest)",
      arrow: "◀",
      img1: "/images/guides/sanctuaire/enigmes/left.jpg",
      img2: "/images/guides/sanctuaire/enigmes/minileft.jpg",
    },
    {
      id: "droite",
      label: isEn ? "Right (East)" : "Droite (Est)",
      arrow: "▶",
      img1: "/images/guides/sanctuaire/enigmes/right.jpg",
      img2: "/images/guides/sanctuaire/enigmes/miniright.jpg",
    },
  ] as const;
}

function getStatuesTruthTable(isEn: boolean): Record<string, { pos: string; arrow: string; travel: string }> {
  return {
    orange_statue1: { pos: "[11, 19]", arrow: isEn ? "▲ North" : "▲ Nord", travel: "/travel 11,19" },
    orange_statue2: { pos: "[10, 20]", arrow: isEn ? "◀ West" : "◀ Ouest", travel: "/travel 10,20" },
    orange_statue3: { pos: "[12, 20]", arrow: isEn ? "▶ East" : "▶ Est", travel: "/travel 12,20" },
    orange_statue4: { pos: "[11, 21]", arrow: isEn ? "▼ South" : "▼ Sud", travel: "/travel 11,21" },
    bleu_statue1: { pos: "[11, 21]", arrow: isEn ? "▼ South" : "▼ Sud", travel: "/travel 11,21" },
    bleu_statue2: { pos: "[12, 20]", arrow: isEn ? "▶ East" : "▶ Est", travel: "/travel 12,20" },
    bleu_statue3: { pos: "[10, 20]", arrow: isEn ? "◀ West" : "◀ Ouest", travel: "/travel 10,20" },
    bleu_statue4: { pos: "[11, 19]", arrow: isEn ? "▲ North" : "▲ Nord", travel: "/travel 11,19" },
    rouge_statue1: { pos: "[12, 20]", arrow: isEn ? "▶ East" : "▶ Est", travel: "/travel 12,20" },
    rouge_statue2: { pos: "[11, 19]", arrow: isEn ? "▲ North" : "▲ Nord", travel: "/travel 11,19" },
    rouge_statue3: { pos: "[11, 21]", arrow: isEn ? "▼ South" : "▼ Sud", travel: "/travel 11,21" },
    rouge_statue4: { pos: "[10, 20]", arrow: isEn ? "◀ West" : "◀ Ouest", travel: "/travel 10,20" },
    vert_statue1: { pos: "[10, 20]", arrow: isEn ? "◀ West" : "◀ Ouest", travel: "/travel 10,20" },
    vert_statue2: { pos: "[11, 21]", arrow: isEn ? "▼ South" : "▼ Sud", travel: "/travel 11,21" },
    vert_statue3: { pos: "[11, 19]", arrow: isEn ? "▲ North" : "▲ Nord", travel: "/travel 11,19" },
    vert_statue4: { pos: "[12, 20]", arrow: isEn ? "▶ East" : "▶ Est", travel: "/travel 12,20" },
  };
}

export function JardinsEnigmaTracker({
  compact = false,
  defaultTab = "statues",
  onCopyTravel,
  syncedState = null,
  onSyncedStateChange,
}: JardinsEnigmaTrackerProps) {
  const [activeTab, setActiveTab] = useState<JardinsEnigmaTab>(defaultTab);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  // 1. Échecs State
  const [piecesPos, setPiecesPos] = useState<Record<string, string>>({});
  const [openPosPickerPieceId, setOpenPosPickerPieceId] = useState<string | null>(null);

  // 2. Objets State
  const [objetsSlots, setObjetsSlots] = useState<Record<string, [string | null, string | null]>>({
    I: [null, null],
    II: [null, null],
    III: [null, null],
    IV: [null, null],
  });
  const [fleursPerRomain, setFleursPerRomain] = useState<Record<string, number | null>>({
    I: null,
    II: null,
    III: null,
    IV: null,
  });
  const [selectedColor, setSelectedColor] = useState<string | null>("orange");
  const [openObjPicker, setOpenObjPicker] = useState<{ romain: string; slotIdx: number } | null>(null);

  // 3. Bateaux State (Bataille Navale)
  const [boatsMap1, setBoatsMap1] = useState<Record<string, boolean>>({});
  const [boatsMap2, setBoatsMap2] = useState<Record<string, boolean>>({});

  // 4. Statues State
  const [statueSelected, setStatueSelected] = useState<string | null>("statue1");
  const [activeDirection, setActiveDirection] = useState<"haut" | "bas" | "gauche" | "droite">("haut");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const onSyncedStateChangeRef = useRef(onSyncedStateChange);
  const lastSyncedJsonRef = useRef<string | null>(null);

  useEffect(() => {
    onSyncedStateChangeRef.current = onSyncedStateChange;
  }, [onSyncedStateChange]);

  // Hydratation client-only : état partagé (live) prioritaire, sinon localStorage validé.
  useEffect(() => {
    const saved = syncedState ? sanitizeJardinsEnigmaState(syncedState) : readPersistedEnigmaState();
    if (syncedState) lastSyncedJsonRef.current = JSON.stringify(saved);
    setPiecesPos(saved.piecesPos);
    setObjetsSlots(saved.objetsSlots);
    setFleursPerRomain(saved.fleursPerRomain);
    setSelectedColor(saved.selectedColor);
    setBoatsMap1(saved.boatsMap1);
    setBoatsMap2(saved.boatsMap2);
    setStatueSelected(saved.statueSelected);
    setActiveDirection(saved.activeDirection);
    setHydrated(true);
    // Hydratation unique au montage : les mises à jour live passent par l'effet dédié ci-dessous.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Adoption des modifications venues des coéquipiers (session live).
  useEffect(() => {
    if (!syncedState) return;
    const clean = sanitizeJardinsEnigmaState(syncedState);
    const json = JSON.stringify(clean);
    if (json === lastSyncedJsonRef.current) return;
    lastSyncedJsonRef.current = json;
    setPiecesPos(clean.piecesPos);
    setObjetsSlots(clean.objetsSlots);
    setFleursPerRomain(clean.fleursPerRomain);
    setSelectedColor(clean.selectedColor);
    setBoatsMap1(clean.boatsMap1);
    setBoatsMap2(clean.boatsMap2);
    setStatueSelected(clean.statueSelected);
    setActiveDirection(clean.activeDirection);
  }, [syncedState]);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const payload: JardinsEnigmaState = {
      piecesPos,
      objetsSlots,
      fleursPerRomain,
      selectedColor,
      boatsMap1,
      boatsMap2,
      statueSelected,
      activeDirection,
    };
    const json = JSON.stringify(payload);
    try {
      window.localStorage.setItem(ENIGMA_STORAGE_KEY, json);
    } catch {
      // mode privé / quota plein — silencieux
    }
    if (!onSyncedStateChangeRef.current || json === lastSyncedJsonRef.current) return;
    const timer = window.setTimeout(() => {
      lastSyncedJsonRef.current = json;
      onSyncedStateChangeRef.current?.(payload);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [hydrated, piecesPos, objetsSlots, fleursPerRomain, selectedColor, boatsMap1, boatsMap2, statueSelected, activeDirection]);

  // Handlers
  const handleCopy = async (cmd: string, key: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (onCopyTravel) {
      onCopyTravel(cmd);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
      return;
    }
    const doc = (e?.currentTarget as HTMLElement | undefined)?.ownerDocument || document;
    const ok = await copyToClipboard(cmd, doc);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const resetAll = () => {
    setPiecesPos({});
    setOpenPosPickerPieceId(null);
    setObjetsSlots({ I: [null, null], II: [null, null], III: [null, null], IV: [null, null] });
    setFleursPerRomain({ I: null, II: null, III: null, IV: null });
    setSelectedColor("orange");
    setOpenObjPicker(null);
    setBoatsMap1({});
    setBoatsMap2({});
    setStatueSelected("statue1");
    setActiveDirection("haut");
  };

  const getUsedObjects = (currentRomain: string, currentSlot: number) => {
    const used = new Set<string>();
    Object.entries(objetsSlots).forEach(([r, slots]) => {
      slots.forEach((item, idx) => {
        if (item && !(r === currentRomain && idx === currentSlot)) {
          used.add(item);
        }
      });
    });
    return used;
  };

  const toggleBoat = (mapId: 1 | 2, cell: string) => {
    const current = mapId === 1 ? boatsMap1 : boatsMap2;
    const count = Object.values(current).filter(Boolean).length;
    const isAlready = !!current[cell];
    if (!isAlready && count >= 3) return; // max 3 bateaux par carte
    const setter = mapId === 1 ? setBoatsMap1 : setBoatsMap2;
    setter((prev) => ({ ...prev, [cell]: !prev[cell] }));
  };

  const { locale } = useI18n();
  const isEn = locale === "en";

  const piecesEchecs = useMemo(() => getPiecesEchecs(isEn), [isEn]);
  const belladoneItems = useMemo(() => getBelladoneItems(isEn), [isEn]);
  const enigmaColors = useMemo(() => getEnigmaColors(isEn), [isEn]);
  const jardinsDirections = useMemo(() => getJardinsDirections(isEn), [isEn]);
  const statuesTruthTable = useMemo(() => getStatuesTruthTable(isEn), [isEn]);

  const currentStatueResult =
    selectedColor && statueSelected ? statuesTruthTable[`${selectedColor}_${statueSelected}`] : null;

  const currentDirectionData = jardinsDirections.find((d) => d.id === activeDirection) || jardinsDirections[0];

  return (
    <div className={cn("rounded-xl border border-border bg-surface text-foreground space-y-4", compact ? "p-3" : "p-5")}>
      {/* ── HEADER / NAVIGATION SUB-TABS ── */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-3 flex-wrap">
        <div className={cn("flex items-center gap-1.5", compact ? "flex-wrap" : "overflow-x-auto reg-scrollbar")}>
          {([
            { id: "statues", label: "Statues", icon: "🗿" },
            { id: "echecs", label: isEn ? "Chess" : "Échecs", icon: "♟️" },
            { id: "objets", label: isEn ? "Items" : "Objets", icon: "🏺" },
            { id: "bateaux", label: isEn ? "Boats" : "Bateaux", icon: "⛵" },
          ] as Array<{ id: JardinsEnigmaTab; label: string; icon: string }>).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setOpenPosPickerPieceId(null);
                setOpenObjPicker(null);
              }}
              className={cn(
                "px-2.5 py-1 rounded text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer select-none",
                activeTab === tab.id
                  ? "bg-success/15 text-success border border-success/40"
                  : "text-muted-foreground hover:text-foreground hover:bg-elevated border border-transparent"
              )}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={resetAll}
          title={isEn ? "Reset all 4 puzzles" : "Réinitialiser l'ensemble des 4 énigmes"}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-muted-foreground hover:text-danger hover:bg-danger/10 border border-transparent hover:border-danger/30 transition-all cursor-pointer"
        >
          <RotateCcw size={11} />
          <span>{isEn ? "Reset all" : "Tout reset"}</span>
        </button>
      </div>

      {/* ── 1. ÉNIGME DES STATUES ── */}
      {activeTab === "statues" && (
        <div className="space-y-4">
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {isEn ? (
              <>
                Compare the view from <strong>Protectors Enclosure</strong> to the miniature in <strong>Ephedra&apos;s Courtyard</strong>. Enter the statue that appeared at the center and the color obtained in the Work: the tool calculates the exact position of the monster.
              </>
            ) : (
              <>
                Comparez la vue du <strong>Clos des Protecteurs</strong> à la miniature de la <strong>Cour d&apos;Éphèdre</strong>. Renseignez la statue apparue au centre et la couleur obtenue dans l&apos;Ouvrage : l&apos;outil calcule la position exacte du monstre.
              </>
            )}
          </p>

          <div className={cn("grid gap-4 items-start", compact ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-12")}>
            {/* Visualisation Croix & Miniatures */}
            <div className={cn("space-y-3", compact ? "col-span-1" : "lg:col-span-7")}>
              {/* Croix directionnelle */}
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  {isEn ? "Viewing angle:" : "Angle de vue :"}
                </span>
                <div className="flex items-center gap-1">
                  {jardinsDirections.map((dir) => (
                    <button
                      key={dir.id}
                      type="button"
                      onClick={() => setActiveDirection(dir.id)}
                      className={cn(
                        "w-7 h-7 rounded flex items-center justify-center font-bold text-xs border transition-all cursor-pointer",
                        activeDirection === dir.id
                          ? "bg-success text-background border-success font-bold"
                          : "bg-surface border-border text-muted-foreground hover:text-foreground"
                      )}
                      title={dir.label}
                    >
                      {dir.arrow}
                    </button>
                  ))}
                </div>
              </div>

              {/* Photos comparatives */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-border bg-background/60 overflow-hidden">
                  <div className="px-2 py-1 bg-elevated/50 border-b border-border text-[10px] font-medium text-muted-foreground truncate">
                    {isEn ? "Protectors Enclosure" : "Clos des Protecteurs"}
                  </div>
                  <img
                    src={currentDirectionData.img1}
                    alt={isEn ? "Protectors Enclosure View" : "Vue Clos des Protecteurs"}
                    className="w-full h-32 sm:h-36 object-cover"
                  />
                </div>
                <div className="rounded-lg border border-border bg-background/60 overflow-hidden">
                  <div className="px-2 py-1 bg-elevated/50 border-b border-border text-[10px] font-medium text-muted-foreground truncate">
                    {isEn ? "Ephedra's Courtyard (Miniature)" : "Cour d'Éphèdre (Miniature)"}
                  </div>
                  <img
                    src={currentDirectionData.img2}
                    alt={isEn ? "Ephedra Courtyard View" : "Vue Cour d'Éphèdre"}
                    className="w-full h-32 sm:h-36 object-cover"
                  />
                </div>
              </div>
            </div>

            {/* Sélecteurs Statue & Couleur + Résultat */}
            <div className={cn("space-y-4", compact ? "col-span-1" : "lg:col-span-5")}>
              {/* Choix des 4 statues */}
              <div>
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">
                  {isEn ? "1. Statue appeared at center:" : "1. Statue apparue au centre :"}
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {STATUE_SPRITES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStatueSelected(st.id)}
                      className={cn(
                        "p-1.5 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer",
                        statueSelected === st.id
                          ? "bg-success/20 border-success text-success"
                          : "bg-surface border-border text-muted-foreground hover:text-foreground hover:bg-elevated/50"
                      )}
                      title={st.name}
                    >
                      <img src={st.sprite} alt={st.name} className="w-8 h-8 object-contain" />
                      <span className="text-[10px] font-semibold truncate w-full text-center">{st.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Choix de la couleur */}
              <div>
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">
                  {isEn ? "2. Color (Monochrome Work):" : "2. Couleur (Ouvrage Monochrome) :"}
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {enigmaColors.map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setSelectedColor(col.id)}
                      style={{
                        backgroundColor: selectedColor === col.id ? `${col.hex}33` : "transparent",
                        borderColor: selectedColor === col.id ? col.hex : "var(--border)",
                        color: selectedColor === col.id ? col.hex : "var(--muted-foreground)",
                      }}
                      className={cn(
                        "py-1.5 px-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      )}
                    >
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: col.hex }} />
                      <span className="truncate">{col.label.split(" ")[0]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Résultat Calculé */}
              <div className="p-3 rounded-lg border border-success/30 bg-success/5 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-success block">
                  {isEn ? "Calculated target to eliminate:" : "Cible calculée à éliminer :"}
                </span>
                {currentStatueResult ? (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <div className="text-xl font-mono font-bold text-foreground">
                        {currentStatueResult.pos}
                      </div>
                      <span className="text-[11px] text-success font-medium">
                        {isEn ? "Map:" : "Carte :"} {currentStatueResult.arrow}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleCopy(currentStatueResult.travel, "statue-target", e)}
                      className={cn(
                        "px-2.5 py-1.5 rounded font-mono text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1",
                        copiedKey === "statue-target"
                          ? "bg-success text-background border-success"
                          : "bg-success/20 hover:bg-success/30 text-success border-success/40"
                      )}
                    >
                      {copiedKey === "statue-target" ? <Check size={12} /> : <Copy size={11} />}
                      <span>{copiedKey === "statue-target" ? (isEn ? "Copied" : "Copié") : currentStatueResult.travel}</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground italic">
                    {isEn
                      ? "Select a statue and a color to display position."
                      : "Sélectionnez une statue et une couleur pour afficher la position."}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 2. ÉNIGME DES ÉCHECS ── */}
      {activeTab === "echecs" && (
        <div className="space-y-4">
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {isEn
              ? "Enter the coordinates of the 4 chess pieces (grid A1 to K11) observed in the Storehouse to place your characters on identical tiles during the fight in Ephedra Courtyard."
              : "Renseignez les coordonnées des 4 pièces d'échecs (grille A1 à K11) observées dans la Réserve pour placer vos personnages sur les cases identiques lors du combat en Cour d'Éphèdre."}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {piecesEchecs.map((piece) => {
              const pos = piecesPos[piece.id];
              const isOpen = openPosPickerPieceId === piece.id;

              return (
                <div key={piece.id} className="p-3 rounded-lg border border-border bg-surface/50 space-y-2 relative">
                  <div className="flex items-center gap-2">
                    <img src={piece.sprite} alt={piece.name} className="w-7 h-7 object-contain shrink-0" />
                    <span className="text-xs font-bold text-foreground truncate">{piece.name}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {pos ? (
                      <div className="flex-1 flex items-center justify-between px-2.5 py-1.5 rounded bg-success/15 border border-success/40 text-success font-mono font-bold text-xs">
                        <span>{isEn ? `Tile ${pos}` : `Case ${pos}`}</span>
                        <button
                          type="button"
                          onClick={() => setPiecesPos((prev) => ({ ...prev, [piece.id]: "" }))}
                          className="text-muted-foreground hover:text-foreground p-0.5"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setOpenPosPickerPieceId(isOpen ? null : piece.id)}
                        className="w-full py-1.5 px-2.5 rounded border border-dashed border-border hover:border-success text-muted-foreground hover:text-foreground text-xs font-medium transition-all text-center cursor-pointer"
                      >
                        {isEn ? "Choose a tile…" : "Choisir une case…"}
                      </button>
                    )}
                  </div>

                  {/* Popover Grid A1..K11 */}
                  {isOpen && (
                    <div className="absolute top-full left-0 mt-1 z-30 w-72 bg-elevated border border-border-strong rounded-lg p-2 space-y-1">
                      <div className="flex items-center justify-between border-b border-border pb-1 mb-1">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase">
                          {isEn ? `Grid A1..K11 (${piece.name})` : `Grille A1..K11 (${piece.name})`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOpenPosPickerPieceId(null)}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          <X size={12} />
                        </button>
                      </div>
                      <div className="space-y-0.5 max-h-56 overflow-y-auto reg-scrollbar pr-0.5">
                        {COLS_ECHECS.map((col) => (
                          <div key={col} className="flex items-center gap-0.5">
                            <span className="w-4 font-mono text-[10px] font-bold text-success shrink-0 text-center">
                              {col}
                            </span>
                            <div className="flex-1 grid grid-cols-11 gap-0.5">
                              {ROWS_ECHECS.map((row) => {
                                const fullCoord = `${col}${row}`;
                                const isCurrent = pos === fullCoord;
                                return (
                                  <button
                                    key={row}
                                    type="button"
                                    onClick={() => {
                                      setPiecesPos((prev) => ({ ...prev, [piece.id]: fullCoord }));
                                      setOpenPosPickerPieceId(null);
                                    }}
                                    className={cn(
                                      "h-5 rounded text-[9px] font-mono font-semibold transition-all cursor-pointer flex items-center justify-center",
                                      isCurrent
                                        ? "bg-success text-background font-bold"
                                        : "bg-elevated/60 hover:bg-success/30 text-foreground/80"
                                    )}
                                  >
                                    {row}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 3. ÉNIGME DES OBJETS (OUVRAGE MONOCHROME) ── */}
      {activeTab === "objets" && (
        <div className="space-y-4">
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {isEn
              ? "Indicate the 2 objects present on each pedestal (I to IV). Check the 🌸 button on the object associated with the paper flower found in the Work, then enter the color obtained."
              : "Indiquez les 2 objets présents sur chaque piédestal (I à IV). Cochez le bouton 🌸 sur l'objet associé à la fleur en papier découverte dans l'Ouvrage, puis renseignez la couleur obtenue."}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {ROMAINS.map((roman) => {
              const currentSlots = objetsSlots[roman];
              const fleurIdx = fleursPerRomain[roman];

              return (
                <div key={roman} className="p-3 rounded-lg border border-border bg-surface/50 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-border pb-1.5">
                    <span className="font-mono text-xs font-bold text-foreground">
                      {isEn ? `Stele ${roman}` : `Stèle ${roman}`}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {isEn ? "2 items" : "2 objets"}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {[0, 1].map((slotIdx) => {
                      const itemId = currentSlots[slotIdx];
                      const itemDef = itemId ? belladoneItems.find((b) => b.id === itemId) : null;
                      const hasFleur = fleurIdx === slotIdx;
                      const isPickerOpen =
                        openObjPicker?.romain === roman && openObjPicker?.slotIdx === slotIdx;
                      const used = getUsedObjects(roman, slotIdx);

                      return (
                        <div key={slotIdx} className="relative">
                          <div className="flex items-center gap-1.5">
                            {/* Bouton radio Fleur */}
                            <button
                              type="button"
                              onClick={() => {
                                if (!itemId) return;
                                setFleursPerRomain((prev) => ({
                                  ...prev,
                                  [roman]: prev[roman] === slotIdx ? null : slotIdx,
                                }));
                              }}
                              title={isEn ? "Mark as item carrying paper flower" : "Marquer comme objet portant la fleur en papier"}
                              className={cn(
                                "w-6 h-6 rounded flex items-center justify-center text-xs border transition-all cursor-pointer shrink-0",
                                hasFleur
                                  ? "bg-danger text-background border-danger font-bold"
                                  : "bg-surface border-border text-muted-foreground/60 hover:text-muted-foreground"
                              )}
                            >
                              🌸
                            </button>

                            {/* Slot Item */}
                            {itemDef ? (
                              <div className="flex-1 flex items-center justify-between px-2 py-1 rounded bg-elevated/60 border border-border text-xs">
                                <div className="flex items-center gap-1.5 truncate">
                                  <img src={itemDef.icon} alt={itemDef.name} className="w-5 h-5 object-contain" />
                                  <span className="truncate font-medium">{itemDef.name}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = [...currentSlots] as [string | null, string | null];
                                    next[slotIdx] = null;
                                    setObjetsSlots((prev) => ({ ...prev, [roman]: next }));
                                    if (fleurIdx === slotIdx) {
                                      setFleursPerRomain((prev) => ({ ...prev, [roman]: null }));
                                    }
                                  }}
                                  className="text-muted-foreground hover:text-foreground p-0.5 ml-1"
                                >
                                  <X size={11} />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenObjPicker(isPickerOpen ? null : { romain: roman, slotIdx })
                                }
                                className="flex-1 py-1 px-2 rounded border border-dashed border-border hover:border-success text-muted-foreground hover:text-foreground text-[11px] text-left truncate cursor-pointer"
                              >
                                {isEn ? "Choose item…" : "Choisir objet…"}
                              </button>
                            )}
                          </div>

                          {/* Popover Objets */}
                          {isPickerOpen && (
                            <div className="absolute top-full left-0 mt-1 z-30 w-56 bg-elevated border border-border-strong rounded-lg p-1.5 grid grid-cols-2 gap-1">
                              {belladoneItems.map((obj) => {
                                const isDis = used.has(obj.id);
                                return (
                                  <button
                                    key={obj.id}
                                    type="button"
                                    disabled={isDis}
                                    onClick={() => {
                                      const next = [...currentSlots] as [string | null, string | null];
                                      next[slotIdx] = obj.id;
                                      setObjetsSlots((prev) => ({ ...prev, [roman]: next }));
                                      setOpenObjPicker(null);
                                    }}
                                    className={cn(
                                      "flex items-center gap-1.5 p-1 rounded text-[11px] transition-all cursor-pointer text-left",
                                      isDis
                                        ? "opacity-30 cursor-not-allowed"
                                        : "hover:bg-elevated text-foreground/90"
                                    )}
                                  >
                                    <img src={obj.icon} alt={obj.name} className="w-4 h-4 object-contain" />
                                    <span className="truncate">{obj.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Couleur finale */}
          <div className="p-3 rounded-lg border border-border bg-surface/30 flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[11px] font-bold text-muted-foreground uppercase">
              {isEn ? "Final color obtained:" : "Couleur finale obtenue :"}
            </span>
            <div className="flex items-center gap-2">
              {enigmaColors.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => setSelectedColor(col.id)}
                  style={{
                    backgroundColor: selectedColor === col.id ? col.hex : `${col.hex}33`,
                    borderColor: col.hex,
                    color: selectedColor === col.id ? "var(--da-outline)" : col.hex,
                  }}
                  className={cn(
                    "px-2.5 py-1 rounded text-xs font-bold border transition-all cursor-pointer flex items-center gap-1",
                    selectedColor === col.id ? "scale-105" : "hover:opacity-100 opacity-80"
                  )}
                >
                  <span className="w-2 h-2 rounded-full bg-current" />
                  <span>{col.label.split(" ")[0]}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── 4. BATAILLE NAVALE (RÉSERVE DE BELLADONE) ── */}
      {activeTab === "bateaux" && (
        <div className="space-y-4">
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {isEn
              ? "Position the 3 paper boats on each of the 2 maps to coordinate firing between the two players in the Storehouse."
              : "Positionnez les 3 bateaux en papier sur chacune des 2 cartes pour coordonner les tirs entre les deux joueurs de la Réserve."}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { id: 1 as const, label: "Map [19, 15]", state: boatsMap1 },
              { id: 2 as const, label: "Map [21, 17]", state: boatsMap2 },
            ].map((map) => {
              const count = Object.values(map.state).filter(Boolean).length;
              const isFull = count >= 3;

              return (
                <div key={map.id} className="p-3.5 rounded-lg border border-border bg-surface/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Ship size={14} className="text-[var(--da-acc-ink)]" />
                      <span>{map.label}</span>
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-mono font-bold px-2 py-0.5 rounded",
                        isFull ? "bg-success/20 text-success" : "bg-elevated/60 text-muted-foreground"
                      )}
                    >
                      {count} / {isEn ? "3 boats" : "3 bateaux"}
                    </span>
                  </div>

                  {/* Grille 4x3 */}
                  <div className="grid grid-cols-5 gap-1 text-center font-mono">
                    <div className="h-6" />
                    {["A", "B", "C", "D"].map((c) => (
                      <div key={c} className="h-6 flex items-center justify-center text-[11px] font-bold text-[var(--da-acc-ink)]">
                        {c}
                      </div>
                    ))}

                    {["1", "2", "3"].map((row) => (
                      <React.Fragment key={row}>
                        <div className="h-10 flex items-center justify-center text-[11px] font-bold text-muted-foreground">
                          {row}
                        </div>
                        {["A", "B", "C", "D"].map((col) => {
                          const cellId = `${col}${row}`;
                          const isBoat = !!map.state[cellId];

                          return (
                            <button
                              key={cellId}
                              type="button"
                              onClick={() => toggleBoat(map.id, cellId)}
                              className={cn(
                                "h-10 rounded border font-mono text-xs font-bold transition-all cursor-pointer flex items-center justify-center select-none",
                                isBoat
                                  ? "bg-[var(--da-acc)] text-[var(--da-on)] border-[var(--da-acc2)] font-bold"
                                  : "bg-elevated hover:bg-background border-border text-muted-foreground hover:text-foreground"
                              )}
                              title={`${col}${row} : ${isEn ? (isBoat ? "click to remove a boat" : "click to place a boat") : (isBoat ? "cliquer pour retirer un bateau" : "cliquer pour placer un bateau")}`}
                            >
                              {isBoat ? "⛵" : `${col}${row}`}
                            </button>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
