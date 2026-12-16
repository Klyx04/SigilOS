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
| Calendrier (événements & raids) | `registerMemberByOrganizer` | créateur, admin ou `canManageCalendar` — **y compris sur un raid officiel** | `processRegistration` : places `REGISTERED`/`CONFIRMED`, file `RESERVE`, contrôle `RAID_MEMBER`/rôles/kamas, cible active de la guilde | embed Discord (dans `processRegistration`), miroir refusé (lecture seule) |
| Songes | `addDreamRunMemberByLeader` | leader de la run ou admin | run en `RECRUITING`, premier slot libre 1..4, sinon `DreamWaitlist`, pas de doublon, demande `PENDING` de la cible consommée | notification cible, embed Discord, miroir agenda |

**Admin partout** : un admin peut inscrire sur le post d'un autre membre (DJ, calendrier/raid,
songes), en plus du créateur/leader. L'UI affiche le sélecteur à partir de `isOwner || isAdmin`
(DJ), `isCreator || isAdmin || canManage` (calendrier) et `isLeader || isAdmin` (songes).

## Inscription dès la création

Les modales de **création** proposent aussi `MemberMultiPicker` (recherche + cases, cible ≥ 44 px) :

- **Donjons & Quêtes** : `memberProfileIds` dans `createDjPost` (modes Donjon/Quête/Défi/Titan) et
  par donjon dans `createDjPosts` (multi-donjons, modale `DjMultiDungeonModal`).
- **Calendrier** : `memberProfileIds` dans `createCalendarEvent` (événements et raids) ;
  capacité `REGISTERED` puis `RESERVE`, créateur position 1.
- **Songes** : `memberProfileIds` dans `createDreamRun` ; slots 2..4 puis `DreamWaitlist`.

Les profils sont résolus côté serveur (actifs de la guilde uniquement, ordre conservé, créateur
ignoré, fail-closed si un id manque), inscrits dès la publication (embed Discord et miroir agenda
les incluent), et notifiés après le commit.

## Garde-fous

- **Auth + RBAC fail-closed** dans chaque action serveur ; la condition d'affichage UI
  n'est qu'une aide (le serveur reste seul juge).
- **Isolation de guilde** : l'événement/post/run est lu par son `guildId` ET le profil
  cible doit être `ACTIVE` dans la même guilde (`UserProfile.guildId`).
- **Zod borné** (identifiants ≤ 64, index de donjons bornés, classe ≤ 30) et **rate limit
  Redis** (20 ajouts/min par organisateur, clés `dj-creator-add`, `event-organizer-add`,
  `dream-organizer-add`).
- **UI partagée** : `src/components/shared/quick-add-member.tsx` (post existant) et
  `src/components/shared/member-multi-picker.tsx` (création) — largeur fluide, cible ≥ 44 px,
  `min-w-0`, aucune largeur fixe.
- **Aucune migration**.

## Preuves

- `tests/unit/dj-preset-members.test.ts` (capacité post simple/multi, doublons).
- `tests/unit/creator-registrations-dj.test.ts` (créateur/admin, capacité/file, multi,
  isolation, quota, création simple/multi avec `memberProfileIds`).
- `tests/unit/creator-registrations-calendar.test.ts` (créateur/gestionnaire/admin raid,
  miroir refusé, quota, liste membres, création avec capacité/file et notifications).
- `tests/unit/creator-registrations-songes.test.ts` (leader/admin, slot/file, statut,
  isolation, quota, création avec slots 2..4 et file d'attente).
- `tests/unit/creator-registrations-wiring.test.ts` (branchement des 3 surfaces, création et UI).
