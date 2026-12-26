/**
 * Erreur de publication Discord du calendrier — règle pure.
 *
 * Un salon Discord non configuré est une **config utilisateur**, pas une panne :
 * `createEvent` réussit (l'événement est créé) et renvoie `discordError` au client.
 * Le logguer en `error` créait une Issue Sentry à chaque création d'événement
 * (mesure du 26/12/2026 : `[Calendar] Auto-publish failed` → « Canal Discord raid
 * non configuré »). On le trace en `warn`, hors Issue ; les vraies erreurs Discord
 * restent en `error`.
 */
export function isCalendarChannelMissingError(error: string | null | undefined): boolean {
    return (
        typeof error === "string" &&
        error.startsWith("Canal Discord") &&
        error.includes("non configuré")
    );
}
