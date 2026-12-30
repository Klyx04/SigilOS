---
name: mini-jeux-web
description: Utiliser pour créer ou faire évoluer un mini-jeu web de SigilOS (règles, serveur autoritaire Socket.IO, rendu 60 fps Canvas/PixiJS/WebGPU, game feel, accessibilité, anti-triche, DA Gouache). Couvre aussi la revue d'un jeu existant.
---
# Mini-jeu web SigilOS — règles de l'art

## 1. Ordre imposé : règles pures → serveur → rendu
1. **Moteur de règles pur** dans `src/lib/**` (ou `src/server/games/**/logic.ts`) : fonctions déterministes, sans I/O, sans `Math.random()` (injecter le RNG), 100 % testables. Chaque carte/règle spéciale a ses cas limites testés (égalités, timers, annulations, tours multiples).
2. **Serveur autoritaire** : le client envoie une intention (`play:card`, `guess`, `vote`), jamais un score, une main complète ou un tirage. Le serveur mélange (`crypto.randomInt`), filtre le state par joueur, valide Zod borné + règle + tour + délai + rate limit.
3. **Rendu** : le DOM/HTML reste pour le HUD, les scores, les formulaires, le chat et les réglages (thème clair/sombre, i18n, a11y) ; le Canvas/PixiJS (WebGL2, repli Canvas) ne porte que la table, les cartes, les particules et les effets.

## 2. Sécurité & intégrité (non négociable)
- Identité et `guildId` viennent de la session/socket serveur (`socket.data.userId` + appartenance guilde vérifiée), jamais du payload client.
- Scores/timers/tirages calculés serveur ; aucune réponse/cible dans le payload avant la révélation (`mapId`, carte attendue, option correcte).
- Maintenance `MiniGameStatus` vérifiée côté serveur, salles par guilde, hôte contrôlé, plafond de joueurs, reconnexion et spectateur sans fuite de `discordId`/snowflake.
- Rate limit par événement et par IP/session (store Redis fail-closed), Zod sur chaque event, `logger` sans PII, pas de `console.log`.
- Aucun secret, aucune clé API, aucune URL signée permanente dans le state client.

## 3. Performance & scalabilité
- Boucle de rendu : `requestAnimationFrame` + delta time, `document.hidden` coupe les ticks, timers calculés depuis `endsAt` serveur (pas un `setInterval` par joueur ni un tick par seconde par room).
- Sprites/icônes en atlas WebP (ou assets officiels locaux), `Assets.load` asynchrone, pas de JSON de plusieurs Mo sur le thread principal : charger à la demande, indexer (`Set`/`Map`) au boot, pas de scan linéaire par tour.
- Salles en mémoire = perdues au redémarrage/multi-réplica : persister les résultats en DB par lot (fin de partie, pas N+1), idempotence par `gameId`/`roundId`.
- Budget mesuré : première interaction < 2 s sur mobile 4G, 60 fps desktop / ≥ 30 fps mobile bas de gamme, `prefers-reduced-motion` et qualité basse (`data-quality="low"`) sans casser les règles.

## 4. Game feel & lisibilité
- Boucle courte lisible : objectif → action → feedback < 100 ms → récompense/révélation. Chaque action a un retour (son sec Web Audio, jeton, tampon, secousse brève), jamais une animation infinie.
- Écrans : lobby (code de salon partageable, joueurs prêts, réglages), manche (chrono linéaire, score, qui a joué), révélation (deux volets : ton choix / solution), fin (classement, rejouer, retour).
- Courbe de tension : difficulté progressive, bonus de série/combo, chrono qui se transmet ou se resserre, manches courtes « premier à N ». Éviter le solo répétitif : défi du jour à seed partagé, saisons, thèmes.
- DA Gouache (`sigilos-da-wakfu`) : tokens `--da-*`, planches/écriteaux, pictos officiels ou Lucide, zéro halo/dégradé/backdrop/particule décorative, zéro icône IA, zéro artwork Ankama. Le plateau illustré reste un fond calme sous un voile de lisibilité.

## 5. Accessibilité & responsive
- 320/390/768/1024/1440 sans scroll horizontal ; modales `role="dialog"`, focus trap, Échap, retour du focus ; cibles ≥ 44 px.
- Clavier complet (raccourcis chiffres/flèches + Entrée), `aria-live` pour chrono/révélation/score, contraste AA, `aria-label` sur boutons icônes, pas de `hover` seule affordance.
- Sons coupables (mute persistant), animations coupées par `prefers-reduced-motion`, textes i18n FR/EN.

## 6. Definition of Done
- Tests unitaires du moteur de règles (cas limites), tests serveur (identité/guildId, triche, payload sans réponse, rate limit, maintenance), test de non-régression du bug corrigé.
- `npx vitest run` ciblé + `npx tsc --noEmit` + `npm run lint` ; verrou DA (`tests/unit/da-wakfu.test.ts` et gardes mini-jeux) vert.
- Preuve visuelle/console aux largeurs du dépôt si UI ; note des restes (migration DB, saison, classement public) dans `docs/ROADMAP.md` + `activeContext.md` sans fichier d'état parallèle.
