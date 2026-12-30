---
description: API Metamob — routes, auth, erreurs, pagination, matches et veille (mesuré le 21/12/2026)
---

# 🔗 API Metamob — référence mesurée

> **Rôle unique.** Ce fichier dit ce que l'API Metamob expose **aujourd'hui** et comment le
> vérifier. Source de vérité amont : `https://www.metamob.fr/help/api` et les changelogs
> `https://www.metamob.fr/posts/<date>-changelog`. **Ne jamais coder de mémoire** : une route,
> un champ ou une borne se mesure avant d'être affirmé.
>
> Dernière mesure : **21/12/2026** (doc officielle `help/api` — bornes des réglages/quantités/
> trades, `official_id`, `features`, propositions d'échange ; mesures précédentes 20/12/2026,
> 11/11/2026 + changelogs 04/11 et 09/11).
>
> **Vérification 30/12/2026** : doc `help/api` et changelogs (28/11, 30/11, 09/12) relus ; le
> script local `scripts/check-metamob-api.mjs` a répondu **401** (la clé du `.env` local est
> invalide/expirée — clé de compte périmée, non bloquante côté produit ; aucune mesure live fiable). Vérification statique + tests mockés ;
> écarts code↔doc corrigés le même jour : `creator` / `username` Kralove **nullable**,
> pagination complète des quêtes (max 200/page), `limit` max **50** sur matches/conversations,
> `status=all` non envoyé (seules `wanted`/`offered` sont documentées, l'absence = tout),
> clés stockées **déchiffrées** avant tout appel, repli privé avec réglages de quête,
> détection Ocre par `quest_type.slug`, clé API traitée comme **opaque** (pas de format 64-hex).

## 1. Base, auth, erreurs

- Base : `https://www.metamob.fr/api`
- Auth : `Authorization: Bearer <clé>` sur **toutes** les requêtes.
- Clé : `Settings → API Key` (`https://www.metamob.fr/settings#api`), **opaque** (aucun format
  64-hex imposé), jamais loguée. Toute lecture d'une quête d'un autre membre se fait avec une clé
  déchiffrée (clé propriétaire, ou clé du demandeur en repli pour la route publique).
- Erreurs (format unifié depuis le 04/11/2026) :
  `{ "status": 404, "error": 404, "messages": { "error": "..." } }`
  400 · 401 · 403 · 404 · 429 · 500 · 503.
- Limite : **60 requêtes/minute par clé** ; `Retry-After` sur 429.
- Pagination : `limit` (défaut 50, max 200 selon la route), `offset` ; un `limit` hors bornes
  est ramené dans les bornes **sans erreur**. Les dates sont ISO 8601 UTC (`Z`).

## 2. Routes utilisées par SigilOS

| Besoin | Route | Notes |
|---|---|---|
| Compte de la clé | `GET /v1/me` | `username`, avatar (`official_id`), `last_active`, `features` (`messages_send`, `trade_proposals_create`) |
| Ses quêtes | `GET /v1/quests` | **toutes** (masquées comprises), favorites d'abord |
| Réglages d'une quête | `GET /v1/quests/{slug}` | `show_trades`, `trade_mode`, seuils |
| Monstres d'une quête | `GET /v1/quests/{slug}/monsters` | privé |
| Partenaires d'échange | `GET /v1/quests/{slug}/matches` | **privé**, doc §3 |
| Progression par zones | `GET /v1/quests/{slug}/zones` | privé |
| Quête publique | `GET /v1/users/{username}/quests/{slug}` | lecture publique |
| Événements Kralove | `GET /v1/kralove` | `server` (id) et `from` au format **`YYYY-MM-DD`** (`400` sinon ; défaut aujourd'hui) |
| Détail Kralove | `GET /v1/kralove/{id}` | participants + messages (usernames peuvent être `null`) |
| Référentiels | `/v1/quest-types`, `/v1/quest-templates`, `/v1/zones` | lecture publique |

⚠️ **Kralove — format de `from`** : la doc officielle impose `YYYY-MM-DD` (pas d'heure ni de
`Z`). Envoyer un ISO complet (`toISOString()`) produit un **400** systématique — mesuré en bêta
le 20/12/2026 et corrigé par `toKralamoureDateOnly` (`src/lib/metamob-client.ts`).

Les routes `/v1/quests…` ne fonctionnent que pour **ses propres** quêtes ; le slug d'un autre
utilisateur renvoie 404. Le slug se trouve dans `GET /v1/quests` (la route publique ne liste
que les quêtes visibles).

## 3. Matches — `GET /v1/quests/{slug}/matches`

Paramètres mesurés le 11/11/2026 :

| Paramètre | Valeur |
|---|---|
| `limit` | défaut 20, **max 50** |
| `offset` | défaut 0 |
| `min_parallel_quests` | défaut 1 (pas de filtre) |
| `only_possible_trades` | `1` = exclut les échanges à sens unique ; défaut 0 |

⚠️ **`direction` et `active_within_days` sont acceptés mais ignorés.** Ne plus les envoyer :
ils donnent une fausse impression de filtre.

Filtres appliqués **par l'API** (identiques à la page Communauté) :
- même serveur que **votre** quête ;
- `show_trades` activé chez le partenaire ;
- comptes non bannis, profil non masqué, actifs sous 2 mois ;
- blocages exclus dans les deux sens ;
- pool plafonné à **500** candidats (les plus récemment actifs).

Tri : `min(donner, recevoir)` décroissant, puis somme décroissante. `match_score` est la
somme des types de monstres échangeables dans les deux sens — il ne pilote pas le tri.

Réponse (forme) :
```json
{ "data": [ { "user": { "username": "trader42", "avatar": {}, "last_active": "..." },
  "quest": { "slug": "...", "character_name": "...", "parallel_quests": 8 },
  "matches": { "they_have_you_want": [ { "id": 123, "name": {}, "available": 3, "needed": 2, "covers_need": true } ],
               "you_have_they_want": [] },
  "match_score": 2 } ],
  "pagination": { "total": 15, "limit": 20, "offset": 0 } }
```

## 4. Quêtes — `GET /v1/quests`

- Liste **toutes** les quêtes du compte (y compris masquées et privées).
- Champs utiles : `slug`, `character_name`, `current_step`, `parallel_quests`, `show_trades`,
  `server { id, name }`, `quest_template { id, monster_count, step_count, quest_type { slug } }`.
- `quest_type.slug` (`ocre`, `eternelle-moisson`…) est le moyen le plus fiable d'identifier
  la quête d'échange ; les heuristiques historiques (`monster_count > 200`, template 1/2)
  restent en repli.
- `show_trades: false` = quête non visible sur le profil public ; les autres joueurs ne
  peuvent pas proposer d'échange dessus.
- `official_id` (DofusDB pour Unity, `null` si inconnu) est présent sur tous les objets
  monstre, avatar et zone ; il est absent des listes compactes `{ monster_id, quantity }`
  des propositions d'échange.

### Réglages et bornes (doc 21/12/2026)

- `GET /v1/quests/{slug}` renvoie les **réglages complets** de la quête (les endpoints publics
  ne les exposent pas) : `slug`, `character_name`, `current_step`, `parallel_quests`,
  `show_trades`, `is_favorite`, `trade_mode`, seuils, `type_filters` (objet indexé par id de
  type `"1"`/`"2"`/`"3"`, booléens `never_offer`/`never_want`).
- `PATCH /v1/quests/{slug}` — champs modifiables : `character_name` (max **50** car.),
  `parallel_quests` (entier **≥ 1**, maximum fixé par la configuration du site — ne pas
  supposer 10 ou 20), `current_step` (de 1 au nombre d'étapes + 1), `show_trades`,
  `trade_mode` (`0` automatique / `1` expert), `trade_offer_threshold` et
  `trade_want_threshold` (`int|null`, **0–99**, validés dans tous les modes mais enregistrés
  seulement en mode expert ; un seuil hors bornes est rejeté en `400`), `never_*` et
  `type_filters`.
- `trade_offer` / `trade_want` (override manuel, `PATCH .../monsters/{monsterId}/trade`) :
  `trade_offer` **0 à `owned`** (plafonné par `owned`), `trade_want` **0–99** ; `null` =
  calcul automatique, **différent de `0`** (qui verrouille un override manuel). Envoyer
  toujours les deux clés en conservant `null` tel quel.
- Quantités (`PATCH .../monsters/{monsterId}` et `PATCH .../monsters`) : `quantity`
  **0–99**, **200 monstres max** par lot. `status` mesure l'écart possédé/quêtes parallèles ;
  `want`/`offer` reflètent ce qui est réellement offert/cherché après mode, seuils, overrides
  et filtres de type.
- `GET .../matches` : le partenaire expose `quest.parallel_quests` (exemple doc : 8) ;
  `min_parallel_quests` filtre côté partenaire (défaut 1). `limit` max **50** (défaut 20).
- `GET /v1/users/{username}/quests/{slug}` et `/v1/quests/{slug}/monsters` : `limit` max **200** ;
  une quête Ocre dépasse ce seuil → **paginer toutes les pages** (`offset`) avant de compter
  possédés/manquants. `GET /v1/quests/{slug}` donne les réglages complets (mêmes bornes) et sert
  de repli quand la quête est privée (`show_trades: false`).
- Kralove : `creator`, `participants[].username` et `messages[].username` peuvent être `null`
  (compte banni, bloqué ou supprimé) ; le schéma client les accepte.

## 5. Changements récents à connaître

- **04/11/2026** : envoi de messages et de propositions d'échange possible **sur demande**
  (activation du compte), sinon 403 ; format d'erreur unifié ; recherche < 3 caractères = 400.
- **09/11/2026** : acceptation/annulation/refus d'une proposition par l'API ; le détail d'une
  proposition expose le stock dans un bloc `viewer` (changement de format pour les outils).
  **SigilOS n'envoie aucune proposition dans le chantier « Échanges »** : lecture seule.
- **21/12/2026** : doc officielle `help/api` — `official_id` sur monstres/avatars/zones ;
  `features` dans `/v1/me` (toujours `true` aujourd'hui, ouvert à tous) ; propositions
  d'échange enrichies (`server`, `quest_template`, `sender_quest`, `recipient_quest`,
  `cancelled_by`, `updated_at`, `expires_at`, `read_at` ; `server_id` et `quest_type`
  dépréciés) ; `is_priority` sur les messages ; `has_priority_unread` sur les conversations ;
  bornes ci-dessus (seuils 0–99, quantités 0–99, `trade_offer` 0..owned, `null` = auto).
  **SigilOS** : lecture tolérante des nouveaux champs, seuils/quantités bornés à 0–99,
  sélecteur « quêtes en parallèle » 1–10 (6–8 disponibles), `trade_offer`/`trade_want`
  envoyés avec `null` préservé.
- **28–30/11 et 09/12/2026** : `GET /v1/me/unread`, `updated_since` sur `/v1/trade-proposals`,
  `updated_at` par proposition, envoi de messages/propositions limité aux conversations existantes
  (doc à jour). SigilOS reste en **lecture seule** côté propositions ; le client tolère les
  champs actuels et dépréciés.

## 6. Veille (une fois par mois, sans hook)

```powershell
# Clé obligatoire : l'API Metamob exige une clé sur toutes les routes.
$env:METAMOB_API_KEY = "..."
node scripts/check-metamob-api.mjs
```

Le script est **GET seulement**, attend 1,1 s entre deux appels (60/min) et ne journalise
jamais la clé. Il sort en erreur si une forme attendue a changé : `/v1/me` (+ `features`),
`/v1/quests`, `/v1/quests/{slug}` (réglages + bornes 0–99), matches, quêtes publiques. Pour
explorer toutes les routes : `node src/temp/metamob-api-siphon.mjs` (fichier volatile, non
commité).

**Procédure** : lire `https://www.metamob.fr/help/api`, comparer avec ce fichier, lancer le
contrôle, puis corriger **ici** et dans le client (`src/lib/metamob-client.ts`) le même jour.

