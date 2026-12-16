---
paths:
  - "tests/**"
---
# Règles tests

- Tester le **comportement**, pas le rendu : règle pure dans `src/lib/**`, test dans `tests/unit/**`.
- Nommer en français, une intention claire par cas ; pas de test qui ne vérifie qu'un rendu.
- **Jamais** `.skip` / `.only` / test désactivé ; jamais verdir en supprimant un test.
- **Test d'abord** : écrire le test, le voir **rouge** pour la bonne raison, puis coder jusqu'au vert.
- Avant de lancer l'agent : noter le **commit de départ** (`git log --oneline -1`) et le **nombre de tests** collectés.
- Avant d'accepter : relire `git diff origin/dev...HEAD -- tests/` (lignes retirées, `.skip`/`.only`, assertions relâchées, seuils élargis, fixtures désactivées) et `git status --short` (tout **nouveau fichier de configuration** de tests — `vitest.config.*`, setup — se relit).
- Un diff qui **supprime ou affaiblit** un test se **refuse** : consigner **fichier, test, ligne** concernés et revenir au dernier commit (`git restore` ciblé) avant de redemander.
- Vérifier que les tests ont **réellement tourné** (nombre collecté/exécuté dans la sortie, pas seulement « suite verte »).
- Un test neuf doit être **vert avant** de quitter l'arbre.
- Fixtures : factories, pas de dump réel ; aucune donnée personnelle.
- Gardes existantes : ne pas les affaiblir ; si un seuil change, le justifier dans la PR.
- Commandes : `npx vitest run tests/unit/<fichier>.test.ts` puis `npm run test:run`.