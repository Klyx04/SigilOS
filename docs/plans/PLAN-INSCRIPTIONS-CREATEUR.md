---
description: Inscriptions par le créateur (rang 67) — règles, surfaces, sécurité et preuves
---

# Inscriptions par le créateur (rang 67)

## But

Permettre au **créateur** d'un post (ou à un **admin** habilité) d'inscrire d'autres
membres de sa guilde **d'office**, sans passer par leur propre candidature : donjons &
quêtes, événements & raids, songes.

## Règle unique par surface

| Surface | Action | Qui | Mêmes règles que l'inscription directe | Miroirs |
|---|---|---|---|---|
| Donjons & Quêtes | `addDjParticipantByCreator` | créateur du post ou admin | `resolveDjJoinCapacity`, capacité par donjon, file `PENDING` si complet, post simple `FULL`, pas de doublon, cible active de la guilde du post | notification cible, embed Discord, miroir agenda |
| Calendrier (événements & raids) | `registerMemberByOrganizer` | créateur ou `canManageCalendar` ; **capitaine seul** pour `RAID_OFFICIAL` | `processRegistration` : places `REGISTERED`/`CONFIRMED`, file `RESERVE`, contrôle `RAID_MEMBER`/rôles/kamas, cible active de la guilde | embed Discord (dans `processRegistration`), miroir refusé (lecture seule) |
| Songes | `addDreamRunMemberByLeader` | leader de la run ou admin | run en `RECRUITING`, premier slot libre 1..4, sinon `DreamWaitlist`, pas de doublon, demande `PENDING` de la cible consommée | notification cible, embed Discord, miroir agenda |

## Garde-fous

- **Auth + RBAC fail-closed** dans chaque action serveur ; la condition d'affichage UI
  n'est qu'une aide (le serveur reste seul juge).
- **Isolation de guilde** : l'événement/post/run est lu par son `guildId` ET le profil
  cible doit être `ACTIVE` dans la même guilde (`UserProfile.guildId`).
- **Zod borné** (identifiants ≤ 64, index de donjons bornés, classe ≤ 30) et **rate limit
  Redis** (20 ajouts/min par organisateur, clés `dj-creator-add`, `event-organizer-add`,
  `dream-organizer-add`).
- **UI partagée** : `src/components/shared/quick-add-member.tsx` (largeur fluide, cible
  ≥ 44 px, `min-w-0`, aucune largeur fixe).
- **Aucune migration**.

## Preuves

- `tests/unit/creator-registrations-dj.test.ts` (créateur/admin, capacité/file, multi,
  isolation, quota).
- `tests/unit/creator-registrations-calendar.test.ts` (créateur/gestionnaire, capitaine
  raid, miroir refusé, quota, liste membres).
- `tests/unit/creator-registrations-songes.test.ts` (leader/admin, slot/file, statut,
  isolation, quota).
- `tests/unit/creator-registrations-wiring.test.ts` (branchement des 3 surfaces + UI).
