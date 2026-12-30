"use client";

import { useState, useEffect, useMemo, memo } from "react";
import { getClassName, processDofusbookRawData, dofusbookCharacteristicRows, type DofusbookPreviewData, type DofusbookItem } from "@/lib/dofusbook-utils";
import { resolveDofusClassId } from "@/lib/dofus-assets";
import { bakeDofusbookFromBrowser } from "@/lib/dofusbook-client-bake";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { TooltipProvider } from "@/components/ui/tooltip";
import { toast } from "sonner";
import { DofusSpellsTab } from "@/components/dofus/dofus-spells-tab";
import { DofusWeaponTab } from "@/components/dofus/dofus-weapon-tab";
import { ItemVariantModal } from "@/components/dofus/item-variant-modal";
import { applyDofusbookDracorune } from "@/lib/market/dofusbook-dracorunes";
import { effectiveSlotIds } from "@/lib/dofus-variant-rules";
import { describeSavedVariants, type VariantItemSets } from "@/lib/dofus-variant-utils";
import { capActionPoints, capMovementPoints, capRange, capSummons, MAX_AP, MAX_MP, MAX_RANGE, MAX_SUMMONS } from "@/lib/dofus-caps";
import { applyVariantOverlay, parseDofusbookSmithmagic, spellsBuild } from "@/lib/dofus-preview-build";
import { usePreviewVariantEditor } from "@/components/dofus/preview/use-variant-editor";
import { PreviewCard } from "@/components/dofus/preview/preview-card";
import { PreviewToolbar } from "@/components/dofus/preview/preview-toolbar";
import { BuildTab } from "@/components/dofus/preview/build-tab";
import { EquipmentGrid } from "@/components/dofus/preview/equipment-tab";
import { ItemDetailModal } from "@/components/dofus/preview/item-detail-modal";
import type { BuildTabId } from "@/components/dofus/preview/preview-constants";
import type { SelectedBuildItem } from "@/components/dofus/preview/types";

export type { SelectedBuildItem } from "@/components/dofus/preview/types";

interface DofusbookPreviewProps {
    url: string;
    title?: string;
    className?: string;
    tags?: string[];
    classId?: number;
    initialData?: DofusbookPreviewData;
    /** Guilde courante : permet d'**enregistrer** les données récupérées par le navigateur. */
    guildId?: string;
    /**
     * **Variante proposée par le joueur** (assainie côté serveur). Le stuff Dofusbook d'origine
     * reste la référence : la variante s'affiche par-dessus (`applyVariantsToBuild`), et le JSON
     * du build n'est jamais réécrit.
     */
    savedVariants?: Record<string, DofusbookItem>;
    /**
     * **Panoplies du build** (paliers complets + `objet → panoplie`), résolues côté serveur.
     *
     * Indispensables : le payload Dofusbook ne porte que le palier **actif** d'une panoplie,
     * donc sans elles une variante qui change une pièce ne peut pas être recalculée. Absent
     * ou incomplet ⇒ la variante n'est **pas** calculée et l'UI l'affiche (fail-closed),
     * jamais un total faux.
     */
    itemSets?: VariantItemSets | null;
    /** Id du build (dans `dofusBookLinks`) — requis pour enregistrer la variante. */
    variantBuildId?: string;
    /** Vrai pour l'auteur du build : affiche « Enregistrer la variante ». */
    canPersistVariant?: boolean;
    /**
     * Affichage **contrôlé** de la variante (`base` = stuff Dofusbook, `variant` = variante).
     * Utile aux surfaces qui portent leur propre bouton (galerie) : le badge interne est alors
     * masqué pour éviter un doublon.
     */
    variantView?: "base" | "variant";
    /** Appelé quand le membre bascule (mode contrôlé). */
    onVariantViewChange?: (next: "base" | "variant") => void;
    /**
     * Mode **modale seule** : ne rend pas la carte déclencheuse (la galerie affine
     * une carte légère à côté et ne monte ce composant complet qu'à l'ouverture).
     */
    modalOnly?: boolean;
    /** Ouvre/ferme la modale en mode contrôlé (`modalOnly`). */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** Porte la modale sous la DA Gouache (portail Radix hors de l'arbre `data-da`). */
    modalGouache?: boolean;
}

export const DofusbookPreview = memo(function DofusbookPreview({ url, title, className, tags = [], classId, initialData, guildId, savedVariants, itemSets = null, variantBuildId, canPersistVariant = false, variantView, onVariantViewChange, modalOnly = false, open, onOpenChange, modalGouache = false }: DofusbookPreviewProps) {
    const [data, setData] = useState<DofusbookPreviewData | null>(initialData || null);
    const [loading, setLoading] = useState(!initialData);
    const [lastRefresh, setLastRefresh] = useState(0);
    const [activeTab, setActiveTab] = useState<BuildTabId>("build");
    // Item sélectionné pour la modale interne (aucun appel réseau : données du build).
    const [selected, setSelected] = useState<SelectedBuildItem | null>(null);

    const {
        variants,
        setVariants,
        variantModalSlot,
        setVariantModalSlot,
        variantEditedRef,
        hasVariant,
        variantShown,
        controlledVariantView,
        openVariantSlot,
        setVariantView,
        resolvedItemSets,
        savingVariant,
        persistVariant,
        variantDirty,
        variantStatusLabel,
        variantStatusTone,
        resetVariant,
    } = usePreviewVariantEditor({
        variantBuildId,
        savedVariants,
        canPersistVariant,
        guildId,
        variantView,
        onVariantViewChange,
        itemSets,
        data,
    });

    /**
     * Dracorune 3.8 déclarée sur le build (source unique : module pur
     * `dofusbook-dracorunes`). Appliquée **avant** les variantes et les sorts ;
     * sans déclaration exploitable, `baseData === data` (stats inchangées).
     */
    const baseData = useMemo(() => applyDofusbookDracorune(data).data, [data]);

    /** Build effectif avec les variantes appliquées (données Dofusbook d'origine préservées). */
    const variantResult = useMemo(
        // `resolvedItemSets` = panoplies du build : sans elles, un changement de pièce ne peut pas
        // recalculer les bonus ⇒ refus **motivé** (jamais un total faux, jamais un badge muet).
        () => applyVariantOverlay(baseData, variants, resolvedItemSets),
        [baseData, variants, resolvedItemSets],
    );

    const effectiveData = variantShown ? variantResult.data : baseData;

    /**
     * Stats du build pour les sorts — recalculées instantanément avec les variantes.
     */
    const buildForSpells = useMemo(() => spellsBuild((effectiveData ?? {}) as DofusbookPreviewData), [effectiveData]);

    const idMatch = url.match(/(?:equipement\/(?:[a-z]+\/)?([\d]+)|d-bk\.net\/(?:fr\/)?d\/([a-zA-Z0-9]+))/i);
    const buildId = idMatch ? (idMatch[1] || idMatch[2]) : null;

    const fetchBuild = async (force: boolean = false, silent: boolean = false) => {
        if (!buildId) return;

        if (force) {
            const now = Date.now();
            const cooldown = 30000; // 30s
            if (now - lastRefresh < cooldown) {
                const remaining = Math.ceil((cooldown - (now - lastRefresh)) / 1000);
                toast.error(`Veuillez attendre ${remaining}s avant de rafraîchir à nouveau`);
                return;
            }
            setLastRefresh(now);
        }

        if (!silent) setLoading(true);
        try {
            // 1) Bake « navigateur » : Dofusbook (Cloudflare) refuse les clients serveur
            //    → seul un vrai navigateur passe. Il appelle le worker CF via une URL
            //    signée, puis les données sont enregistrées côté serveur (profil propriétaire).
            const baked = await bakeDofusbookFromBrowser(url, guildId, { force });
            if (baked.ok) {
                setData(baked.data);
                if (force && !silent) {
                    // `changed === false` = le relais a rendu un payload **identique**. Ce n'est
                    // PAS la preuve que rien n'a bougé sur Dofusbook : mesuré le 26/10/2026, un
                    // relais obsolète ignore `force=1` et sert son cache 24 h (même payload, aucun
                    // en-tête `X-Cache`). On le dit, avec l'action — sans annoncer une fausse MAJ.
                    if (baked.changed === false) {
                        toast.warning("Rien de neuf reçu du relais Dofusbook — s'il sert encore son cache, réessaie plus tard (ou fais redéployer le relais).");
                    } else {
                        toast.success(baked.persisted ? "Données actualisées" : "Données actualisées (affichage seul)");
                    }
                }
                return;
            }

            if (baked.status === 404 || baked.status === 410) {
                toast.error(
                    baked.removed
                        ? "Ce build n'existe plus sur Dofusbook — il a été retiré de la galerie."
                        : "Ce build n'existe plus sur Dofusbook — il sera retiré au prochain contrôle.",
                );
                if (modalOnly && baked.removed) onOpenChange?.(false);
                return;
            }

            // 2) Repli : proxy serveur (cache Redis 24 h / données « stale »)
            const response = await fetch(`/api/dofusbook/proxy/${buildId}`, {
                headers: force ? { "Cache-Control": "no-cache" } : {}
            });

            if (response.headers.get("X-Throttled") === "true") {
                toast.info("Données déjà à jour (cache récent)");
            }

            if (response.ok) {
                const raw = await response.json();
                if (raw) {
                    setData(processDofusbookRawData(buildId, raw));
                    if (force && response.headers.get("X-Throttled") !== "true" && !silent) {
                        toast.success("Données actualisées");
                    }
                }
            } else if (force && !silent) {
                // 403 / 429 / 5xx = Dofusbook refuse l'appel serveur (challenge anti-bot) :
                // on conserve les dernières données connues.
                toast.warning(baked.error || "Dofusbook bloque temporairement les requêtes — dernières données connues conservées.");
            }
        } catch (err) {
            if (force && !silent) toast.error("Erreur réseau");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!buildId) { setLoading(false); return; }
        if (!initialData) {
            fetchBuild(false);
            return;
        }
        // Données au vieux format (sans effets d'items pour la modale) :
        // refresh silencieux via le cache brut (aucun appel Dofusbook).
        if ((initialData as { v?: number }).v !== 2) {
            fetchBuild(false, true);
        } else {
            setLoading(false);
        }
    }, [buildId, initialData]);

    /**
     * Détail Total / ⚡ / Base / Parcho par caractéristique primaire (colonnes du panneau
     * Dofusbook). Vide pour une préview au format antérieur (sans `characteristics`) :
     * aucun tableau plutôt que des zéros inventés — « Actualiser » régénère le détail.
     */
    const characteristicRows = useMemo(() => dofusbookCharacteristicRows(effectiveData), [effectiveData]);

    const hasData = !!data;

    const { guessedClassId } = useMemo(() => {
        const searchString = `${title} ${url.split('/').pop()} ${tags.join(' ')}`.toLowerCase();
        const classesMap: Record<string, number> = {
            "feca": 1, "osamodas": 2, "osa": 2, "enutrof": 3, "enu": 3, "sram": 4, "xelor": 5, "xel": 5,
            "ecaflip": 6, "eca": 6, "eniripsa": 7, "eni": 7, "iop": 8, "cra": 9, "sadida": 10, "sadi": 10,
            "sacrieur": 11, "sacri": 11, "pandawa": 12, "panda": 12, "roublard": 13, "roub": 13,
            "zobal": 14, "steamer": 15, "steam": 15, "eliotrope": 16, "elio": 16,
            "huppermage": 17, "hupper": 17, "ouginak": 18, "ougi": 18, "forgelance": 19, "forg": 19,
            "bellaphone": 20, "bella": 20
        };

        let gId = classId || data?.classId || 0;
        if (!gId) {
            for (const [key, id] of Object.entries(classesMap)) {
                if (searchString.includes(key)) {
                    gId = id;
                    break;
                }
            }
        }

        return { guessedClassId: gId };
    }, [title, url, tags, classId, data?.classId]);

    const resolvedClassName = data?.className && data.className !== "Inconnu"
        ? data.className
        : (getClassName(guessedClassId) || "Classe inconnue");

    /** Slug du sprite entier animé (même rendu que la carte galerie, profil et modale). */
    const classSpriteSlug = resolveDofusClassId(resolvedClassName)
        ?? (guessedClassId ? resolveDofusClassId(getClassName(guessedClassId)) : null);

    if (loading) {
        return (
            <div className={cn("flex items-center justify-center bg-surface/50 rounded-[2.5rem] border border-border min-h-[300px]", className)}>
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
        );
    }

    // Stats affichées sur la miniature : celles du stuff d'origine (Dracorune comprise), ou celles
    // de la variante quand la bascule est active (les calculs sont déjà faits par `applyVariantsToBuild`).
    // ⚠️ `variantShown` (et non `showVariant`) : en galerie l'affichage est piloté par la carte,
    // sinon les stats resteraient celles de la variante alors que la bascule est sur « Stuff ».
    // Le repli sur `effectiveData` couvre le stuff d'origine (Dracorune déjà appliquée).
    const cardStats = (variantShown && effectiveData ? effectiveData.stats : null) ?? effectiveData?.stats ?? data?.stats ?? null;

    /**
     * Objets **affichés** dans la miniature : ceux de la variante quand la bascule est active.
     * Avant, la grille lisait `data.items` en dur ⇒ cliquer « Variante » ne changeait que les
     * stats, jamais les icônes (constat user du 25/10/2026).
     */
    const cardItems = variantShown && effectiveData ? effectiveData.items : data?.items;

    /** Récapitulatif des objets remplacés, affiché sous la grille quand la variante est active. */
    const variantDescriptions = describeSavedVariants(variants, data?.items);

    /**
     * 🔒 **Plafonds du jeu** (12 PA / 6 PM — Dofus Wiki § Action Point / Movement Point) :
     * au-delà, le bonus d'**équipement** n'est pas compté. On affiche donc la valeur plafonnée
     * et on **dit** ce qui est ignoré (constat user du 26/10/2026 : « 13 PA, c'est impossible »).
     */
    const paCapped = capActionPoints(effectiveData?.stats?.pa ?? data?.stats?.pa);
    const pmCapped = capMovementPoints(effectiveData?.stats?.pm ?? data?.stats?.pm);
    /**
     * Portée et invocations sont plafonnées **aussi** (Dofus Wiki, même page) :
     * « You can only have a maximum of **6 Range** » et « a maximum of **6 Summons** » — au-delà,
     * le bonus d'équipement n'est pas compté. Même traitement : on affiche la valeur plafonnée
     * et on dit le point ignoré.
     */
    const poCapped = capRange(effectiveData?.stats?.po ?? data?.stats?.po);
    const invoCapped = capSummons(effectiveData?.stats?.invo ?? data?.stats?.invo);
    const paHint = paCapped.ignored > 0 ? `+${paCapped.ignored} ignoré (plafond ${MAX_AP})` : undefined;
    const pmHint = pmCapped.ignored > 0 ? `+${pmCapped.ignored} ignoré (plafond ${MAX_MP})` : undefined;
    const poHint = poCapped.ignored > 0 ? `+${poCapped.ignored} ignoré (plafond ${MAX_RANGE})` : undefined;
    const invoHint = invoCapped.ignored > 0 ? `+${invoCapped.ignored} ignoré (plafond ${MAX_SUMMONS})` : undefined;

    /**
     * Contexte d'évaluation des **conditions d'objet** d'une variante (valeurs du build effectif).
     * `activeSets` = panoplies déjà actives (≥ 2 pièces) — la règle `pk` (Dofus 3.7) se base
     * dessus. Le candidat retire ensuite son propre apport PA/PM (cf. `ItemVariantModal`).
     */
    const conditionContext = {
        // ⚠️ Valeurs **plafonnées** (12 PA / 6 PM) : une condition « PA < 12 » se juge sur le
        // total réel du personnage, pas sur un cumul au-delà du plafond du jeu.
        pa: paCapped.value,
        pm: pmCapped.value,
        vit: Number(effectiveData?.stats?.vit ?? data?.stats?.vit ?? 0),
        sa: Number(effectiveData?.elements?.sa ?? data?.elements?.sa ?? 0),
        fo: Number(effectiveData?.elements?.fo ?? data?.elements?.fo ?? 0),
        in: Number(effectiveData?.elements?.in ?? data?.elements?.in ?? 0),
        ch: Number(effectiveData?.elements?.ch ?? data?.elements?.ch ?? 0),
        ag: Number(effectiveData?.elements?.ag ?? data?.elements?.ag ?? 0),
        activeSets: Array.isArray(effectiveData?.cloths) ? effectiveData.cloths.length : 0,
        level: Number(data?.level ?? 200),
    };

    const cardContent = (
        <PreviewCard
            title={title}
            url={url}
            className={className}
            tags={tags}
            data={data}
            hasData={hasData}
            guessedClassId={guessedClassId}
            resolvedClassName={resolvedClassName}
            classSpriteSlug={classSpriteSlug}
            hasVariant={hasVariant}
            controlledVariantView={controlledVariantView}
            variantShown={variantShown}
            variants={variants}
            variantResult={variantResult}
            setVariantView={setVariantView}
            cardStats={cardStats}
            cardItems={cardItems}
            variantDescriptions={variantDescriptions}
            paCapped={paCapped}
            pmCapped={pmCapped}
            poCapped={poCapped}
        />
    );

    const modalContent = (
            <DialogContent
                {...(modalGouache ? DA_DASHBOARD_SCOPE : {})}
                className={cn(
                    "flex max-h-[96dvh] w-[96vw] max-w-[1600px] flex-col overflow-hidden rounded-[4px] border-border bg-background p-0",
                    modalGouache && "da-portal da-modal",
                )}
            >
                <TooltipProvider>
                    {/* Seul corps défilant : `.da-modal` impose `overflow: hidden` (modale flex) ;
                        le scroll doit vivre ici pour Build / Sorts / Équipement sur toutes les tailles. */}
                    <div className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5 custom-scrollbar sm:p-6 lg:p-8">
                        {/* Navigation des Onglets : Build / Sorts / Équipement */}
                        <PreviewToolbar
                            activeTab={activeTab}
                            setActiveTab={setActiveTab}
                            hasVariant={hasVariant}
                            variantShown={variantShown}
                            variants={variants}
                            variantResult={variantResult}
                            setVariantView={setVariantView}
                            variantStatusTone={variantStatusTone}
                            variantStatusLabel={variantStatusLabel}
                            canPersistVariant={canPersistVariant}
                            variantBuildId={variantBuildId}
                            guildId={guildId}
                            variantDirty={variantDirty}
                            persistVariant={persistVariant}
                            savingVariant={savingVariant}
                            resetVariant={resetVariant}
                            fetchBuild={fetchBuild}
                            loading={loading}
                        />

                        {/* Contenu de l'onglet actif */}
                        <div className="relative z-10 w-full">
                            {activeTab === "build" && data ? (
                                <BuildTab
                                    url={url}
                                    title={title}
                                    data={data}
                                    effectiveData={effectiveData}
                                    variants={variants}
                                    characteristicRows={characteristicRows}
                                    paCapped={paCapped}
                                    pmCapped={pmCapped}
                                    poCapped={poCapped}
                                    invoCapped={invoCapped}
                                    paHint={paHint}
                                    pmHint={pmHint}
                                    poHint={poHint}
                                    invoHint={invoHint}
                                    resolvedClassName={resolvedClassName}
                                    classSpriteSlug={classSpriteSlug}
                                    modalGouache={modalGouache}
                                    setSelected={setSelected}
                                    openVariantSlot={openVariantSlot}
                                />
                            ) : activeTab === "arme" ? (
                                <DofusWeaponTab
                                    weapon={effectiveData?.items?.["ar"] ?? null}
                                    stats={buildForSpells}
                                />
                            ) : activeTab === "sorts" ? (
                                <div className="flex flex-col gap-4">
                                    <div className="flex items-center justify-between border-b border-border pb-4">
                                        <div>
                                            <h3 className="text-xl font-black text-foreground uppercase tracking-tight">Sorts de classe & Variantes</h3>
                                            <p className="text-caption text-muted-foreground">
                                                Dégâts réels calculés selon les statistiques élémentaires, la puissance et les dommages fixes du stuff.
                                            </p>
                                        </div>
                                    </div>
                                    <DofusSpellsTab
                                        classId={data?.classId || guessedClassId}
                                        level={data?.level || 200}
                                        build={buildForSpells}
                                    />
                                </div>
                            ) : (
                                <div className="flex flex-col gap-4">
                                    <div className="flex items-center justify-between border-b border-border pb-4">
                                        <div>
                                            <h3 className="text-xl font-bold text-foreground uppercase tracking-tight">Inventaire d'équipement</h3>
                                            <p className="text-caption text-muted-foreground">
                                                Détail de tous les équipements — cliquez sur un objet pour voir sa fiche.
                                            </p>
                                        </div>
                                    </div>
                                    <EquipmentGrid
                                        items={effectiveData?.items}
                                        variants={variants}
                                        smithmagic={data?.smithmagic}
                                        onSelect={setSelected}
                                        // 🔒 Seul l'auteur peut changer une variante : la fiche d'un
                                        // autre membre s'ouvre en lecture seule (galerie, profil visité).
                                        onOpenVariant={canPersistVariant ? setVariantModalSlot : undefined}
                                    />
                                </div>
                            )}
                        </div>

                    </div>
                    {selected && data && (() => {
                        const fmEntries = parseDofusbookSmithmagic(data.smithmagic, data.items);
                        const fmLines = fmEntries.filter((fm) => fm.itemName === selected.item.name).map((fm) => ({ stat: fm.stat, value: fm.value }));
                        const clothName = data.cloths?.find((c) => c.clothItems?.some((ci) => ci.id === selected.item.id))?.name ?? null;
                        return (
                            <ItemDetailModal
                                selection={selected}
                                clothName={clothName}
                                fmLines={fmLines}
                                onClose={() => setSelected(null)}
                            />
                        );
                    })()}

                    {/* Modale de sélection de variante interactive (style Duffus) —
                        réservée à l'auteur du build : aucune édition sur le stuff d'un autre membre. */}
                    {canPersistVariant && (
                        <ItemVariantModal
                            slot={variantModalSlot}
                            currentVariant={variantModalSlot ? variants[variantModalSlot] : null}
                            originalItem={variantModalSlot ? data?.items?.[variantModalSlot] : null}
                            buildLevel={data?.level || 200}
                            unavailableIds={effectiveSlotIds(effectiveData?.items, variants)
                                .filter((entry) => entry.slot !== variantModalSlot)
                                .map((entry) => entry.id)}
                            conditionContext={conditionContext}
                            hasShield={!!effectiveData?.items?.br}
                            onSelect={(s, it) => {
                                variantEditedRef.current = true;
                                setVariants((prev) => ({ ...prev, [s]: it }));
                                toast.success(`Variante appliquée : ${it.name} — Caractéristiques & dégâts recalculés en direct !`);
                            }}
                            onRemoveVariant={(s) => {
                                variantEditedRef.current = true;
                                setVariants((prev) => {
                                    const next = { ...prev };
                                    delete next[s];
                                    return next;
                                });
                                toast.info("Variante retirée : objet d'origine restauré.");
                            }}
                            onClose={() => setVariantModalSlot(null)}
                        />
                    )}
                </TooltipProvider>
            </DialogContent>
    );

    if (modalOnly) {
        return (
            <Dialog open={open} onOpenChange={onOpenChange}>
                {modalContent}
            </Dialog>
        );
    }

    return (
        <Dialog>
            <DialogTrigger asChild>
                {cardContent}
            </DialogTrigger>
            {modalContent}
        </Dialog>
    );
});
