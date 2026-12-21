# 🎁 Module Bonus — refonte visuelle & sélecteur de rôles

> **Statut** : demande du 20/12/2026 (session 1), non commencée. L'ordre vit dans `docs/ROADMAP.md` (rang 74).
> **Dernière mesure** : 21/12/2026, `dev` `5cee8e2e0`.

---

## 1. Demande

- Le visuel admin du choix des rôles est jugé « cata » : pas de recherche de rôle sur le sélecteur de ping live, style « IA » (noir, `font-black`, `uppercase`, `tracking-widest`, `rounded-xl`, `shadow-2xl`), aucune DA Gouache sur le module Bonus.
- Refonte visuelle **habillage seul** : aucun déplacement de logique métier, aucun changement de comportement.

## 2. Mesures code

- `src/app/dashboard/[guildId]/admin/_components/system-settings-client.tsx` : `livePingRoleIds` affiché en grille de chips (max 5) sans recherche.
- `src/components/admin/role-selector.tsx` : possède déjà une recherche (`CommandInput`) mais style hors DA (noir, `font-black`, `uppercase`, `tracking-widest`, `rounded-xl`, `shadow-2xl`) ; utilisé par `mission-settings-client.tsx` et `kama-settings-client.tsx`.
- `src/components/admin/bonus-settings-client.tsx` : configuration du salon de notification Bonus, ancien style (cartes, icônes, `Loader2`, `bg-info/15`, etc.).
- `src/components/admin/ActiveBonusBar.tsx`, `BonusCard.tsx`, `BonusMenuButton.tsx`, `DreamBonusManager.tsx` : composants du module à aligner (le manager a déjà une recherche et des `confirm()` natifs).
- `src/server/actions/bonus-actions.ts` : source des rôles (`getGuildRoles`) et actions à ne pas toucher.

## 3. Lot proposé

1. **Sélecteur de rôles** : composant partagé en DA Gouache avec recherche, tri, icônes/couleurs de rôle, état sélectionné, clavier/aria ; remplacer la grille de chips de `system-settings-client.tsx` et harmoniser `RoleSelector`.
2. **Module Bonus** : `BonusSettingsClient`, barre Bonus active, cartes, manager de bonus de rêve — tokens DA uniquement, clair/sombre, rayon ≤ 12 px, zéro `backdrop-blur`/`font-black`/`shadow-2xl`, modales propres à la place des `confirm()`.
3. **Vérifications** : `da-wakfu`/garde deslop, responsive 390/768/1024/1440, clair/sombre, tests de non-régression sur les actions et limites (5 rôles max, sauvegarde salon).

## 4. Fichiers pivots

`src/app/dashboard/[guildId]/admin/_components/system-settings-client.tsx`, `src/components/admin/role-selector.tsx`, `src/components/admin/bonus-settings-client.tsx`, `src/components/admin/ActiveBonusBar.tsx`, `BonusCard.tsx`, `BonusMenuButton.tsx`, `DreamBonusManager.tsx`, `.agents/skills/sigilos-da-wakfu/`.
