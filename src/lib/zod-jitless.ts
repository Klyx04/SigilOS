/**
 * 🛡️ Zod v4 — désactivation du sondage `Function("")` sous CSP strict.
 *
 * Au chargement de ses schémas, Zod v4 vérifie s'il peut compiler des validateurs
 * JIT en testant `Function("")`. Sous notre CSP (`script-src` sans `'unsafe-eval'`),
 * l'exception est bien attrapée par Zod, **mais le navigateur émet quand même un
 * rapport `securitypolicyviolation`** (`blockedUri: "eval"`) à chaque page qui
 * embarque Zod côté client (`/god`, `/modules`, `/carte-du-monde`, `/visiteurs`…).
 *
 * Zod lit son réglage dans `globalThis.__zod_globalConfig` (`zod/v4/core/core.js`) :
 * on le pose en tête de `<body>` via un script inline porteur du nonce CSP, donc
 * **avant** l'évaluation des chunks Next. Résultat : le sondage est sauté, aucun
 * rapport CSP, et Zod utilise déjà le chemin non-JIT (puisque `eval` est bloqué).
 */
export const ZOD_JITLESS_BOOTSTRAP =
    "try{(globalThis.__zod_globalConfig=globalThis.__zod_globalConfig||{}).jitless=true}catch(e){}";
