/**
 * Prix libre d'un service de guilde :
 * - nombre nu (`200`, `12,5`) → affiché en kamas (`200 K`) ;
 * - libellé libre (`Prestations Tutorat`, `Gratuit`, `200k`) → conservé tel quel ;
 * - vide/null → pas de badge.
 */
export function formatServicePrice(price: string | null | undefined): string | null {
    const raw = (price ?? "").trim();
    if (!raw) return null;
    if (/^\d+(?:[.,]\d+)?$/.test(raw)) {
        return `${Number(raw.replace(",", ".")).toLocaleString("fr-FR")} K`;
    }
    return raw;
}
