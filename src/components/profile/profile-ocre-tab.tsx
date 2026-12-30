"use client";

import { useEffect, useState, useCallback } from "react";
import { Crown, Loader2 } from "lucide-react";
import { MetamobLink } from "./metamob-link";
import { OcreDashboard } from "@/components/ocre/ocre-dashboard";
import { NotLinkedState } from "@/components/ocre/not-linked-state";
import { OcreSyncButton } from "@/components/ocre/ocre-sync-button";
import { OcreSoulStonesCard } from "@/components/ocre/OcreSoulStonesPanel";
import { toOcrePanelData } from "@/lib/ocre-soul-stones";
import { getMyOcreProgress, type OcreProgressData } from "@/server/actions/ocre-actions";

interface ProfileOcreTabProps {
    guildId: string;
    readOnly?: boolean;
    isAdmin?: boolean;
    metamobPseudo?: string | null;
    metamobVerified?: boolean;
    metamobLastSync?: Date | null;
    hasOcreChannel?: boolean;
    initialSearch?: string;
}

/**
 * Onglet « Quête Ocre » du profil personnel.
 *
 * La gestion de la Quête Ocre et le registre Metamob vivent désormais **ici**
 * (plus de module de guilde dédié) : vue synthétique du compte Metamob (pseudo,
 * vérification, dernière synchro, progression archimonstres/gardiens, pierres),
 * actions essentielles, puis progression et échanges entre membres de la guilde.
 */
export function ProfileOcreTab({
    guildId,
    readOnly = false,
    isAdmin = false,
    metamobPseudo,
    metamobVerified,
    metamobLastSync,
    hasOcreChannel = false,
    initialSearch,
}: ProfileOcreTabProps) {
    const [loading, setLoading] = useState(!readOnly && Boolean(metamobPseudo && metamobVerified));
    const [progress, setProgress] = useState<OcreProgressData | null>(null);
    const [error, setError] = useState<string | undefined>(undefined);
    const [reloadToken, setReloadToken] = useState(0);

    const load = useCallback(async () => {
        if (readOnly) return;
        if (!metamobPseudo || !metamobVerified) {
            setProgress(null);
            setError("Compte non lié");
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(undefined);
        try {
            const result = await getMyOcreProgress(guildId);
            if (result.success && result.data) {
                setProgress(result.data);
                setError(undefined);
            } else {
                setProgress(null);
                setError(result.error || "Erreur de chargement");
            }
        } catch {
            setProgress(null);
            setError("Metamob indisponible.");
        } finally {
            setLoading(false);
        }
    }, [guildId, metamobPseudo, metamobVerified, readOnly]);

    useEffect(() => {
        void load();
    }, [load, reloadToken]);

    // Profil d'un autre membre : lecture seule du registre Metamob.
    if (readOnly) {
        return (
            <div className="da-profil-panel p-4 sm:p-5 space-y-4">
                <div className="flex items-start gap-3">
                    <div className="da-profil-iconbox">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/assets/dofus/modules/dofus_ocre.png" alt="" className="h-5 w-5 object-contain" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="da-profil-subtitle">Quête Ocre</h3>
                        <p className="text-xs text-muted-foreground">
                            Registre Metamob de ce membre. La progression et les échanges se gèrent depuis son propre profil.
                        </p>
                    </div>
                </div>
                <MetamobLink
                    guildId={guildId}
                    metamobPseudo={metamobPseudo}
                    metamobVerified={metamobVerified}
                    metamobLastSync={metamobLastSync}
                    readOnly
                />
            </div>
        );
    }

    const linked = Boolean(metamobPseudo && metamobVerified);
    const panelData = progress ? toOcrePanelData(progress) : null;

    return (
        <div className="space-y-4">
            <section className="da-profil-panel p-4 sm:p-5 space-y-4" data-tour="ocre-header">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                        <div className="da-profil-iconbox">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/assets/dofus/modules/dofus_ocre.png" alt="" className="h-5 w-5 object-contain" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="da-profil-subtitle flex items-center gap-2">
                                Quête Ocre
                                <Crown className="h-4 w-4 text-warning" aria-hidden="true" />
                            </h3>
                            <p className="text-xs text-muted-foreground">
                                Ton registre Metamob, ta progression sur l&apos;Éternelle Moisson et les échanges entre membres de la guilde.
                            </p>
                        </div>
                    </div>
                    {linked && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <OcreSyncButton guildId={guildId} lastSync={progress?.lastSync ?? metamobLastSync} />
                        </div>
                    )}
                </div>

                <div data-tour="ocre-metamob">
                    <MetamobLink
                        guildId={guildId}
                        metamobPseudo={metamobPseudo}
                        metamobVerified={metamobVerified}
                        metamobLastSync={metamobLastSync}
                        isAdmin={isAdmin}
                        progressData={progress ?? undefined}
                        onChanged={() => setReloadToken((n) => n + 1)}
                    />
                </div>
            </section>

            {loading && !progress ? (
                <div className="space-y-4" aria-busy="true" aria-live="polite">
                    <div className="da-profil-skeleton h-28 w-full" />
                    <div className="da-profil-skeleton h-64 w-full" />
                    <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Chargement de ta progression Metamob…
                    </p>
                </div>
            ) : progress && panelData ? (
                <div className="space-y-4" data-tour="ocre-dashboard">
                    <OcreSoulStonesCard data={panelData} />
                    <OcreDashboard
                        data={JSON.parse(JSON.stringify(progress))}
                        guildId={guildId}
                        hasOcreChannel={hasOcreChannel}
                        initialSearch={initialSearch}
                    />
                </div>
            ) : (
                <div data-tour="ocre-dashboard">
                    <NotLinkedState
                        guildId={guildId}
                        error={error}
                        metamobPseudo={metamobPseudo}
                        metamobVerified={metamobVerified}
                        metamobLastSync={metamobLastSync}
                    />
                    {linked && (
                        <div className="mt-4 text-center">
                            <button
                                type="button"
                                onClick={() => setReloadToken((n) => n + 1)}
                                className="da-profil-btn"
                            >
                                Réessayer
                            </button>
                        </div>
                    )}
                </div>
            )}

        </div>
    );
}
