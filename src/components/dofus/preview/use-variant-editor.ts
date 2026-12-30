import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import type { DofusbookItem, DofusbookPreviewData } from "@/lib/dofusbook-utils";
import {
    clearLocalVariant,
    readLocalVariant,
    writeLocalVariant,
} from "@/lib/dofus-variant-storage";
import {
    hasSavedVariant,
    normalizeSavedVariants,
    sameSavedVariant,
    type SavedVariant,
    type VariantItemSets,
} from "@/lib/dofus-variant-utils";
import { getVariantItemSets, saveBuildVariant } from "@/server/actions/gallery-actions";

export function usePreviewVariantEditor({
    variantBuildId,
    savedVariants,
    canPersistVariant,
    guildId,
    variantView,
    onVariantViewChange,
    itemSets,
    data,
}: {
    variantBuildId?: string;
    savedVariants?: Record<string, DofusbookItem>;
    canPersistVariant: boolean;
    guildId?: string;
    variantView?: "base" | "variant";
    onVariantViewChange?: (next: "base" | "variant") => void;
    itemSets: VariantItemSets | null;
    data: DofusbookPreviewData | null;
}) {
    // Système de variantes d'équipement interactives (0 synchro Dofusbook destructive)
    const [variants, setVariants] = useState<Record<string, DofusbookItem>>(
        () => normalizeSavedVariants(savedVariants),
    );
    const [variantModalSlot, setVariantModalSlot] = useState<string | null>(null);
    /**
     * Affichage : `false` = stuff Dofusbook d'origine, `true` = variante proposée par le joueur.
     * Le basculement ne modifie **rien** côté Dofusbook : seule la donnée affichée change.
     */
    const [showVariant, setShowVariant] = useState(false);
    const [savingVariant, setSavingVariant] = useState(false);
    /** État de publication affiché : rien / en cours / publié / brouillon local. */
    const [variantStatus, setVariantStatus] = useState<"idle" | "saving" | "saved" | "local">("idle");
    /** Dernière version **publiée** (ou reçue du serveur) — évite de rejouer une écriture inutile. */
    const persistedVariantRef = useRef<SavedVariant>(normalizeSavedVariants(savedVariants));
    /** Build dont la variante a été restaurée : un refetch de la page ne doit pas écraser une édition. */
    const restoredVariantBuildRef = useRef<string | null>(null);
    /** Vrai dès que le membre touche un slot : une **restauration** ne doit jamais publier d'office. */
    const variantEditedRef = useRef(false);

    // 1. Restauration — le serveur d'abord, sinon le **brouillon local**. Ne s'applique qu'au
    //    changement de build : avant le 23/10/2026 cet effet dépendait de l'identité du prop, donc
    //    un simple rafraîchissement de la galerie effaçait la variante en cours d'édition.
    useEffect(() => {
        if (!variantBuildId || restoredVariantBuildRef.current === variantBuildId) return;
        restoredVariantBuildRef.current = variantBuildId;

        const fromServer = normalizeSavedVariants(savedVariants);
        persistedVariantRef.current = fromServer;
        if (hasSavedVariant(fromServer)) {
            setVariants(fromServer);
            setShowVariant(true);
            setVariantStatus("saved");
            return;
        }
        // 🔒 Lecture seule (stuff d'un autre membre) : **aucun** brouillon local n'est relu. Sinon
        // l'édition d'un visiteur se superposerait à la variante affichée de l'auteur.
        const draft = canPersistVariant ? readLocalVariant(variantBuildId) : {};
        if (hasSavedVariant(draft)) {
            setVariants(draft);
            setShowVariant(true);
            setVariantStatus("local");
        }
    }, [variantBuildId, savedVariants, canPersistVariant]);

    // 2. Le serveur a changé (republication) et aucune édition n'est en cours : on s'aligne.
    useEffect(() => {
        if (!variantBuildId || restoredVariantBuildRef.current !== variantBuildId) return;
        const fromServer = normalizeSavedVariants(savedVariants);
        if (sameSavedVariant(fromServer, persistedVariantRef.current)) return;
        if (!sameSavedVariant(variants, persistedVariantRef.current)) return; // édition en cours
        persistedVariantRef.current = fromServer;
        setVariants(fromServer);
    }, [savedVariants, variantBuildId, variants]);

    // 3. Persistance : **auto-enregistrement** (auteur) après 800 ms d'inactivité, et brouillon
    //    local systématique tant que la variante n'est pas publiée. Rien ne se perd en quittant
    //    la modale, l'écran ou en rechargeant la page.
    useEffect(() => {
        if (!variantBuildId || restoredVariantBuildRef.current !== variantBuildId) return;
        // 🔒 Un visiteur ne modifie **rien** : ni brouillon local, ni publication. Le stuff d'un
        // autre membre reste en lecture seule (la bascule d'affichage, elle, reste disponible).
        if (!canPersistVariant) return;
        const unchanged = sameSavedVariant(variants, persistedVariantRef.current);
        if (unchanged) return;

        writeLocalVariant(variantBuildId, variants);

        // Une simple **restauration** (brouillon local retrouvé) ne publie rien : il faut une
        // édition explicite du membre.
        if (!variantEditedRef.current) {
            setVariantStatus("local");
            return;
        }

        const canPublish = !!guildId;
        const timer = setTimeout(async () => {
            if (!canPublish) {
                setVariantStatus("local");
                return;
            }
            const snapshot = variants;
            setSavingVariant(true);
            setVariantStatus("saving");
            try {
                const res = await saveBuildVariant(guildId!, variantBuildId, snapshot);
                if (res.success) {
                    persistedVariantRef.current = normalizeSavedVariants(snapshot);
                    clearLocalVariant(variantBuildId);
                    setVariantStatus("saved");
                } else {
                    setVariantStatus("local");
                }
            } catch {
                setVariantStatus("local");
            } finally {
                setSavingVariant(false);
            }
        }, 800);

        return () => clearTimeout(timer);
    }, [variants, variantBuildId, canPersistVariant, guildId]);

    const hasVariant = Object.keys(variants).length > 0;

    /** Affichage piloté par la surface (galerie) ou par l'état interne (profil, fiche). */
    const controlledVariantView = variantView !== undefined;
    const variantShown = controlledVariantView ? variantView === "variant" : showVariant;
    /**
     * Ouvre l'éditeur de variante d'un slot — **réservé à l'auteur**. `undefined` ⇒ le bouton
     * n'est pas rendu (un visiteur ne peut pas éditer le stuff d'un autre membre).
     */
    const openVariantSlot = canPersistVariant ? setVariantModalSlot : undefined;
    const setVariantView = (next: boolean) => {
        if (controlledVariantView) onVariantViewChange?.(next ? "variant" : "base");
        else setShowVariant(next);
    };

    /**
     * Contexte de panoplies **rattrapé côté serveur** quand la page a été rendue avant la
     * synchronisation (cas réel du 26/10/2026) : la variante redevient calculable sans
     * rechargement, au lieu d'afficher un refus transitoire.
     */
    const [resolvedItemSets, setResolvedItemSets] = useState<VariantItemSets | null>(itemSets ?? null);
    useEffect(() => {
        setResolvedItemSets(itemSets ?? null);
    }, [itemSets]);

    const contextRequestedRef = useRef(false);
    useEffect(() => {
        if (itemSets || resolvedItemSets || contextRequestedRef.current) return;
        if (!guildId || !hasVariant || !data?.items) return;
        const ids = [...new Set(
            Object.values(variants)
                .map((item) => Number(item?.official || item?.id || 0))
                .filter((id) => Number.isInteger(id) && id > 0),
        )].slice(0, 64);
        if (ids.length === 0) return;

        contextRequestedRef.current = true;
        let cancelled = false;
        getVariantItemSets(guildId, ids)
            .then((response) => {
                if (!cancelled && response.success && response.data) setResolvedItemSets(response.data);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [itemSets, resolvedItemSets, guildId, hasVariant, data?.items, variants]);

    /**
     * Publie la variante dans la galerie (champ `variants` du build, JSON).
     * ⚠️ Le stuff Dofusbook (`url`, `previewData`) n'est **jamais** réécrit : la synchro reste intacte.
     */
    const persistVariant = async () => {
        if (!guildId || !variantBuildId || savingVariant) return;
        setSavingVariant(true);
        setVariantStatus("saving");
        try {
            const res = await saveBuildVariant(guildId, variantBuildId, variants);
            if (res.success) {
                persistedVariantRef.current = normalizeSavedVariants(variants);
                clearLocalVariant(variantBuildId);
                setVariantStatus("saved");
                toast.success("Variante enregistrée — visible par la guilde dans la galerie.");
            } else {
                writeLocalVariant(variantBuildId, variants);
                setVariantStatus("local");
                toast.error(res.error || "Impossible d'enregistrer la variante.");
            }
        } catch {
            writeLocalVariant(variantBuildId, variants);
            setVariantStatus("local");
            toast.error("Erreur réseau : la variante n'a pas été enregistrée.");
        } finally {
            setSavingVariant(false);
        }
    };

    /** La variante affichée diffère-t-elle de la version publiée (bouton « Publier » utile) ? */
    const variantDirty = hasVariant && !sameSavedVariant(variants, persistedVariantRef.current);

    /** État lisible de la variante : plus de couple ambigu « Enregistré / Enregistrer ». */
    const variantStatusLabel = savingVariant || variantStatus === "saving"
        ? "Publication en cours…"
        : variantStatus === "saved" && !variantDirty
            ? "Publiée dans la galerie"
            : "Brouillon local — non publié";
    const variantStatusTone = savingVariant || variantStatus === "saving"
        ? "border-warning/30 bg-warning/10 text-warning"
        : variantStatus === "saved" && !variantDirty
            ? "border-success/30 bg-success/10 text-success"
            : "border-border bg-background text-muted-foreground";

    /** Retire tous les objets variés et revient au stuff Dofusbook d'origine. */
    const resetVariant = () => {
        variantEditedRef.current = true;
        setVariants({});
        setVariantView(false);
    };

    return {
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
    };
}
