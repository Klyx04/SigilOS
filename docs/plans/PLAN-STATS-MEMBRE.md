# 📊 Statistiques membre, présences, vocal, entraide et essai

> **Statut** : en cours — **livré le 28/12/2026 sur bêta `2094c90`** : Lot 1 staff intégré dans `Activité Discord` et filtré par modules actifs (#1784/#1785), Lot 2 présences étendues staff + créateur sans point 4 sanctions auto (#1785), Lot 3 bot vocal fiabilisé (#1781) ; **restent** : Lot 2 pt 4 (exclu), Lot 4 co-présence, entraide E1→E3, onglet membre `Bilan`. L'ordre et le rang vivent dans `docs/ROADMAP.md` (rang 72).
> **Dernière mesure** : 28/12/2026, `dev` `2094c90b6`.

---

## 1. Principes

- **Un agrégateur unique** `src/lib/member-stats.ts` (périodes 7/30/90/tout, résolution des identifiants, libellés, états vides) + deux lectures serveur : `getMemberActivityReport` (staff, tout le détail) et `getMyActivityReport` (membre, ses propres données). Aucun calcul dupliqué entre écrans.
- **Trois espaces d'identifiants** à résoudre une seule fois dans l'agrégateur : `User.id` (événements, participations, `RaidPresence`, Songes, `HelpCredit`), `UserProfile.id` (DJ, sondages, services, ocre, prêts, kamas, welcome, succès, DofusDex), `discordId` (`GuildatonRecord`, `DiscordMemberActivity`).
- Agrégats uniquement côté affichage ; aucun snowflake/nom dans le dépôt public ; toute migration est **additive** et soumise à accord explicite.
- Entraide = **reconnaissance seule** : pas de boutique, pas de conversion en guildatons, pas de fusion dans `contributionPoints` ; besoins d'aide plus tard.

---

## 2. État mesuré

### Déjà là
- `DiscordMemberActivity` (cumuls messages/vocal pour tous les membres, purge 365 j après départ), `UserProfile.discord*` (fenêtres hebdo/mensuel/total pour les profils liés), `lastSeen`, `lastActivityAt`.
- `RaidPresence` (`PRESENT/PREVENU/EXCUSE/NO_SHOW`, rétention 90 j, staff seul), `src/lib/raid-presence.ts`, clôture raid avec motif obligatoire, correction auditée, onglet fiche membre « Présences ».
- Sources rétroactives : `DjSearchPost`/`DjSearchParticipant`, `GuildEvent`/`EventParticipant`, `DreamRun*`, `Poll`/`PollVote`, `BuildVote`/`SkinVote`, `ServiceListing`/`ServiceRequest`/`ServiceFeedback`, `OcreTradeRequest`, `GuildLoan`, `KamaDonation`, `VaultEntry`, `MarketListing`, `MemberWelcome`, `Guildaton*`, `Mission*`, `AchievementSubmission`, `UserDungeon*`, `PlayerDofus*`, `PlayerGuide*`, `HelpCredit`.
- **Sondages créés le 26/12/2026 (à compter au Lot 1)** : `PostDatePoll`/`PostDatePollOption`/`PostDatePollVote` (sondages de dates des posts) et `DiscordPoll`/`DiscordPollOption`/`DiscordPollVote` (commande `/poll`) — votes rattachés à `UserProfile.id` ; à intégrer dans les sections « sondages » du rapport membre et du bilan.
- Bot : `VoiceStateUpdate` déjà écouté, salons d'un bot tiers captables s'ils sont visibles (`VIEW_CHANNEL`, vérifier l'obfuscation Discord du 16/11/2026).
- `HelpCredit` + `entraidePoints` + `help-actions.ts` existent mais **sans appelant UI** ; badges automatiques existants (`badge-triggers.ts`).

### Manquant / dettes mesurées
- Aucun agrégateur, aucun onglet staff « Statistiques », aucun onglet membre « Bilan ».
- `completeRaidEvent` ne prend que `REGISTERED` (pas `CONFIRMED`) ; `completeEvent` ne suit aucune présence.
- `DjSearchParticipant` ne persiste pas la présence honorée (`validatedAt` absent).
- `voiceSessions` du bot : Map en mémoire, clé `userId` seule (pas `guildId`), arrondi minute, pas de filtre `selfDeaf`/`serverDeaf`/AFK/bots, `DiscordMemberActivity` non mis à jour au changement de salon.
- Compteurs sans historique (`contributionPoints`, `guildatons`, `xp`, `achievementPoints`, `entraidePoints`) : cumul seulement ; les guildatons ne se dépensent nulle part mais la boutique est volontairement abandonnée.
- Libellé Ladder Contribution promet l'entraide sans la compter ; `revalidate = 3600` inerte (déjà connu).

---

## 3. Lots

### Lot 1 — Cadre & stats rétroactives (0 migration)
- `src/lib/member-stats.ts` (périodes, mapping IDs, définitions, états vides).
- `getMemberActivityReport` + onglet staff **« Statistiques »** dans `member-detail-dialog.tsx` (`isAdmin || canManageMembers`, + `canManageRaid` pour présences) : connexion/dernière activité/ancienneté/essai ; DJ (posts créés/rejoints/taux de remplissage) ; raids (créés, présences, no-shows 90 j) ; événements ; Songes ; sondages (classiques + sondages de dates de post + `/poll`) ; votes builds/skins ; services ; ocre ; prêts/retards ; kamas ; remerciements ; coffre ; marché ; guildatons/missions ; DofusDex ; succès ; Rush ; profil ; Discord existant (messages/vocal/stream).
- `getMyActivityReport` + onglet **« Bilan »** dans `ProfileBentoGrid` (`?tab=activite`), mêmes sections limitées à ses propres données.

### Lot 2 — Présences étendues & politique no-show (migration additive)
- `GuildEvent.metadata.attendanceTracked` (toggle par événement, obligatoire pour `RAID_OFFICIAL`, 0 migration) ; à la clôture, même modale que le raid (présents + motif `PREVENU`/`EXCUSE`/`NO_SHOW` obligatoire) en réutilisant `RaidPresence`/`buildRaidPresenceRows` ; pré-remplir `EXCUSE` si `vacationStart/End` couvre la date ; inclure `REGISTERED + CONFIRMED`.
- Le membre voit son propre relevé de présences dans son onglet « Bilan ».
- `GuildConfig.attendancePolicy Json?` (Zod, désactivé par défaut) : `enabled`, `windowDays` 1–90, `threshold` (défaut 2), `action` = `warn` / `reserve` / `block` (glissant : réinscription quand le plus ancien no-show sort de la fenêtre), `scope` = `raids` / `all`, `exemptTrials`, `exemptVacation`.
- Règles pures `src/lib/attendance-policy.ts` : seuls les `NO_SHOW` comptent ; correction d'officier = recalcul immédiat ; aucune autre sanction (pas de kick, XP, rétrogradation).
- Application unique dans `processRegistration` (`src/server/calendar-service.ts`, couvre web + Discord + organisateur), message explicite, audit `SIGNUP_POLICY_APPLIED`, RBAC admin/`canManageCalendar`, rate-limit.

### Lot 3 — Collecte manquante (migration additive + bot)
- Buckets quotidiens : `DiscordMemberDailyStat`, `VoiceMemberDaily(guildId, discordId, day, activeSeconds, deafSeconds, streamSeconds, sessions)` ; snapshots des compteurs (`contributionPoints`, `guildatons`, `xp`, `achievementPoints`, `entraidePoints`).
- `DjSearchParticipant.validatedAt` (présence honorée DJ) ; réveil de `HelpCredit`.
- Bot : clé `(guildId, userId)`, persistance/heartbeat au redémarrage, secondes exactes, mise à jour `DiscordMemberActivity` au changement de salon, filtres sourd/AFK/bots, `channelId`/`parentId`.

### Lot 4 — Co-présence vocale (migration additive)
- `VoiceCoPresenceDaily(guildId, userA < userB, day, togetherSeconds, sessions, lastTogetherAt)`.
- Tick 60 s + résidu aux transitions ; salons de **2 à 8 humains** hors AFK/sourds/bots (seuil configurable) ; buffer en mémoire, flush batch 30–60 s.
- Rétention proposée : paires 180 j, totaux membre 365 j ; purge via `account-retention` ; rien d'exposé publiquement.
- UI staff : onglet « Vocal & co-présence » (temps actif/sourd/stream, salons, heatmap, partenaires détaillés, % du temps, sessions communes, membres distincts croisés) ; membre : section dans « Bilan » (partenaires, concentration, évolution).

### Entraide — E1 → E3 (migration additive)
- **Lieu** : route dédiée `/dashboard/[guildId]/entraide` dans le module Services, accessible à tout membre (module `services` actif), distincte des prestations payantes ; pas de nouveau module système.
- **E1** : taxonomie pure `src/lib/help-taxonomy.ts` (8 domaines : Donjons & combats · Quêtes/dalles/ouvertures · Métiers/craft/ressources · Ocre & archimonstres · Transmission & conseil · Organisation & animation · Accueil & intégration · Outils & vie de guilde + « Autre » à 0 pt) ; extension `HelpCredit` (`categoryKey`, `domainKey`, `contextType/Id/Label`, `status` PENDING/CONFIRMED/DISPUTED/CANCELLED, `confirmedAt/By`, `visibility`) ; `GuildConfig.helpConfig` (barème 0–5 par catégorie, catégories activées/custom bornées, seuil de confirmation, visibilité, caps) ; action de déclaration par le **bénéficiaire** (qui → quoi → contexte avec pickers existants → récap), crédit direct sous seuil sinon confirmation helper/staff ; anti-abus (pas d'auto-merci, 3 mercis/24 h, 1 fois même aidant+catégorie+contexte/24 h, « Autre » 0 pt, pas de points négatifs, rate-limit, audit) ; route `Remercier · Journal · Mes remerciements`, notification, config admin.
- **E2** : reconnaissance seule — section Entraide du Bilan membre, onglet Statistiques staff, **onglet Ladder Entraide** (total et 30 j, filtrable par domaine), badges auto (`HELP_COUNT`, `HELP_DOMAIN_COUNT`, `HELP_DISTINCT_RECEIVERS`), carte « Top entraide » éventuelle. Ne pas toucher `contributionPoints` ni `guildatons`.
- **E3** : entrées contextuelles (clôture DJ/raid/Songes/service, fiche quête/Dofus) + confirmation enrichie.

### Checklist d'essai en guilde (à cadrer après les lots 1–2)
- Cycle de vie existant : `trialEnabled`, `trialDurationDays`, rôles, fin d'essai, `MemberRegistryEntry`.
- Manque : bibliothèque de critères configurables (auto/manuels), validation par critère (qui/quand/note), critères auto dérivés des stats/présences, avis staff, obligations guilde, bilan intermédiaire — migration additive, RBAC, audit.

---

## 4. Décisions ouvertes

1. Rétention des agrégats vocaux : 180 j paires / 365 j membre ?
2. Le membre voit-il les **noms** de ses partenaires dans son Bilan ? (hypothèse : oui, opt-in)
3. Ordre de démarrage : stats → entraide → présences/no-show → collecte/vocal (recommandé).
4. Entraide : barème par défaut par catégorie, seuil de confirmation helper, catégories activées par défaut.
5. Checklist d'essai : périmètre, critères auto vs manuels, avis staff.

---

## 5. Références

- `prisma/schema.prisma` (`DiscordMemberActivity`, `UserProfile`, `RaidPresence`, `HelpCredit`, `DjSearchPost`, `GuildEvent`, `DreamRun`, `Poll`, `Service*`, `GuildLoan`, `KamaDonation`, `PlayerDofus*`, `PlayerGuide*`).
- `src/server/actions/help-actions.ts`, `src/server/badge-triggers.ts`, `src/server/calendar-service.ts`, `src/lib/raid-presence.ts`.
- `services/discord-bot/index.ts` (`VoiceStateUpdate`), `src/server/discord.ts`.
- `src/components/admin/members/member-detail-dialog.tsx`, `src/components/profile/profile-bento-grid.tsx`.
- `docs/plans/PLAN-REFONTE-PROFIL-DASHBOARD.md`, `docs/plans/PLAN-RAID.md`.
