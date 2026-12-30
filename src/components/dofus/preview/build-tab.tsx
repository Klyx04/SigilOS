import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SourceLinkIcon } from "@/components/ui/source-link-icon";
import { toast } from "sonner";
import type { DofusbookCharacteristicRow, DofusbookItem, DofusbookPreviewData } from "@/lib/dofusbook-utils";
import type { CappedPoints } from "@/lib/dofus-caps";
import { BuildStatsColumn } from "@/components/dofus/preview/build-stats-panel";
import { BuildPaperdoll } from "@/components/dofus/preview/paperdoll";
import { SetBonusesPanel } from "@/components/dofus/preview/set-bonuses";
import { ForgePanel } from "@/components/dofus/preview/forge-panel";
import type { SelectedBuildItem } from "@/components/dofus/preview/types";

/** Onglet « Build » : colonnes stats / personnage / panoplies-forge-actions. */
export function BuildTab({
    url,
    title,
    data,
    effectiveData,
    variants,
    characteristicRows,
    paCapped,
    pmCapped,
    poCapped,
    invoCapped,
    paHint,
    pmHint,
    poHint,
    invoHint,
    resolvedClassName,
    classSpriteSlug,
    modalGouache,
    setSelected,
    openVariantSlot,
}: {
    url: string;
    title?: string;
    data: DofusbookPreviewData;
    effectiveData: DofusbookPreviewData | null;
    variants: Record<string, DofusbookItem>;
    characteristicRows: DofusbookCharacteristicRow[];
    paCapped: CappedPoints;
    pmCapped: CappedPoints;
    poCapped: CappedPoints;
    invoCapped: CappedPoints;
    paHint?: string;
    pmHint?: string;
    poHint?: string;
    invoHint?: string;
    resolvedClassName: string;
    classSpriteSlug: string | null;
    modalGouache: boolean;
    setSelected: (sel: SelectedBuildItem) => void;
    openVariantSlot?: (slot: string) => void;
}) {
    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">

            {/* ─── COLONNE GAUCHE (4 cols) : Caractéristiques & Éléments & Résistances ─── */}
            <BuildStatsColumn
                data={data}
                effectiveData={effectiveData}
                characteristicRows={characteristicRows}
                paCapped={paCapped}
                pmCapped={pmCapped}
                poCapped={poCapped}
                invoCapped={invoCapped}
                paHint={paHint}
                pmHint={pmHint}
                poHint={poHint}
                invoHint={invoHint}
            />

            {/* ─── COLONNE CENTRALE (4 cols) : Personnage, Slots Symétriques & Vitals ─── */}
            <BuildPaperdoll
                title={title}
                data={data}
                effectiveData={effectiveData}
                resolvedClassName={resolvedClassName}
                classSpriteSlug={classSpriteSlug}
                variants={variants}
                modalGouache={modalGouache}
                paCapped={paCapped}
                pmCapped={pmCapped}
                poCapped={poCapped}
                setSelected={setSelected}
                openVariantSlot={openVariantSlot}
            />

            {/* ─── COLONNE DROITE (4 cols) : Panoplies, Forgemagie & Actions ─── */}
            <div className="lg:col-span-4 flex flex-col gap-3 min-w-0">

                {/* 1. Carte Panoplies & Bonus de sets */}
                <SetBonusesPanel data={data} setSelected={setSelected} />

                {/* 2. Carte Forgemagie (Exo / Over, compacte avec vraies runes) */}
                <ForgePanel data={data} setSelected={setSelected} />

                {/* 3. Boutons d'Action */}
                <div className="flex flex-col gap-2 pt-1">
                    <Button
                        variant="outline"
                        onClick={() => {
                            navigator.clipboard.writeText(url);
                            toast.success("Lien copié !");
                        }}
                        aria-label="Copier le lien du build"
                        className="w-full h-10 rounded-[4px] bg-surface/80 border-border text-label font-semibold text-foreground hover:bg-elevated"
                    >
                        <Copy className="w-4 h-4 text-muted-foreground" /> Copier le lien du build
                    </Button>
                    <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full h-10 bg-surface/80 text-foreground hover:bg-elevated rounded-[4px] text-center text-label font-semibold transition-colors flex items-center justify-center gap-2 border border-border"
                    >
                        <SourceLinkIcon url={url} className="w-4 h-4 object-contain" fallbackClassName="w-4 h-4 text-muted-foreground" /> Ouvrir sur Dofusbook
                    </a>
                </div>

            </div>

        </div>
    );
}
