/**
 * Classification des erreurs Redis **transitoires** (connexion fermée, coupure
 * réseau, redémarrage du conteneur). Pur (aucune I/O) → testable unitairement.
 *
 * ⚠️ `captureConsoleIntegration({ levels: ["error"] })` transforme chaque
 * `console.error` serveur en Issue Sentry : une indisponibilité Redis déjà
 * constatée par la santé (statut DEGRADED, télémétrie non fatale) ne doit pas
 * produire une Issue à chaque tick de cron.
 */
export function isRedisUnavailableError(error: unknown): boolean {
    const name = error instanceof Error ? error.name : "";
    const message = error instanceof Error
        ? error.message
        : typeof error === "string"
            ? error
            : "";
    const code = typeof error === "object" && error !== null
        ? String((error as { code?: unknown }).code ?? "")
        : "";

    if (name === "ConnectionClosedError") return true;
    if (/connection is closed/i.test(message) || /connection is closed/i.test(code)) return true;

    return (
        code === "ECONNRESET" ||
        code === "ECONNREFUSED" ||
        code === "ENOTFOUND" ||
        code === "ETIMEDOUT" ||
        code === "EPIPE" ||
        code === "EHOSTUNREACH" ||
        code === "ENETUNREACH" ||
        code === "EAI_AGAIN"
    );
}
