/**
 * Lien vers la page **quêtes Dofus** d'une guilde — une seule règle, testée.
 *
 * 🐛 Défaut mesuré le 30/10/2026 : la fiche boss interne construisait
 * `/dashboard/<guild>/quetes-dofus/guide/<slug>` — la page `/quetes-dofus/<slug>` existe, le
 * segment `/guide/` **non** ⇒ **404** sur chaque Dofus lié (constat user : « du-cauchemar »).
 * La cause racine : `du-cauchemar` est un **DofusItem**, pas un `OptimizedGuide` (seuls
 * `progression-complete` et `rush-sylvestre` existent sous `/guide/`). On ne fabrique donc plus
 * de chemin : on vise la page Dofus, qui existe par construction.
 *
 * Module **pur** (aucune IO) : importable par les composants client et les tests.
 */
export function dofusQuestHref(guildId: string, dofusSlug: string | null | undefined): string {
    const base = `/dashboard/${guildId}/quetes-dofus`;
    const slug = String(dofusSlug ?? "").trim();
    return slug ? `${base}/${encodeURIComponent(slug)}` : base;
}

/**
 * Lien vers une **quête précise** de la fiche Dofus (`?entry=<id>` lu par la page et
 * `DofusFicheTrame`, qui déplie les blocs parents et fait défiler jusqu'à l'entrée).
 * Sans slug ou sans entrée, retombe sur la page Dofus simple.
 */
export function dofusQuestTargetHref(
    guildId: string,
    dofusSlug: string | null | undefined,
    entryId: string | null | undefined,
    questDbId?: number | null
): string {
    const base = dofusQuestHref(guildId, dofusSlug);
    const slug = String(dofusSlug ?? "").trim();
    const entry = String(entryId ?? "").trim();
    if (!slug || !entry) return base;
    const params = new URLSearchParams({ entry });
    // L'id local d'une quête liée (ancienne chaîne) peut différer de l'entrée rendue dans
    // la trame officielle du Dofus : l'id client (`dofusdbId`) sert de clé de résolution.
    if (questDbId != null && Number.isFinite(Number(questDbId)) && Number(questDbId) > 0) {
        params.set("qid", String(Math.trunc(Number(questDbId))));
    }
    return `${base}?${params.toString()}`;
}
