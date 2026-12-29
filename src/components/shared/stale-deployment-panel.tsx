"use client";

import { useEffect } from "react";
import { RefreshCw, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reloadForStaleDeployment } from "@/lib/stale-deployment";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

/**
 * Panneau de **décalage de build** — rendu par les frontières d'erreur
 * (`dashboard/[guildId]/error.tsx`, `god/error.tsx`, `global-error.tsx`) quand l'échec vient
 * d'un onglet resté ouvert pendant un déploiement (voir `src/lib/stale-deployment.ts`).
 *
 * Pourquoi un écran dédié plutôt que « Section Indisponible » : ce n'est **pas** une panne du
 * produit, et « Réessayer » est ici **inopérant** (le bundle en mémoire est périmé). On recharge
 * donc l'onglet automatiquement, une seule fois par fenêtre de garde ; au-delà, le bouton reste
 * à disposition (jamais de boucle de rechargement).
 */
export function StaleDeploymentPanel() {
    useEffect(() => {
        reloadForStaleDeployment();
    }, []);

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-stale-panel flex min-h-[70dvh] flex-col items-center justify-center p-4">
            <div className="relative z-10 mt-8 w-full max-w-lg animate-in fade-in duration-300">
                <div className="da-notif-panel p-6 text-center md:p-10">
                    <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-xl border border-border bg-surface">
                        <Rocket className="h-8 w-8 text-foreground" aria-hidden="true" />
                    </div>

                    <h2 className="da-title mb-4 text-2xl md:text-3xl">
                        Nouvelle version déployée
                    </h2>
                    <p className="mx-auto mb-8 max-w-[95%] text-sm leading-relaxed text-muted-foreground">
                        Cet onglet utilise encore la version précédente de SigilOS (mise à jour ou
                        redémarrage en cours). Le rechargement est automatique ; s&apos;il ne part
                        pas, lancez-le ci-dessous.
                    </p>

                    <Button
                        onClick={() => reloadForStaleDeployment() || window.location.reload()}
                        variant="sigil-destructive"
                        className="min-h-11 w-full px-8 sm:w-auto"
                    >
                        <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
                        <span>Recharger la page</span>
                    </Button>
                </div>
            </div>

            <div className="mt-8 text-center opacity-60">
                <span className="text-caption text-muted-foreground">
                    SigilOS • Mise à jour en attente
                </span>
            </div>
        </div>
    );
}
