import type { ReactNode } from "react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

/**
 * Portée DA « Gouache Wakfu » commune à toutes les pages du module Staff (`admin/*`).
 * Pose les jetons `--da-*`, les polices (Barlow Condensed / Source Sans 3) et la
 * conversion douce des surfaces produit sans déplacer aucun bouton ni logique métier.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-admin-page">
            {children}
        </div>
    );
}
