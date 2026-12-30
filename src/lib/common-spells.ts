/**
 * Catalogue des Sorts Communs de Dofus (sorts universels débloqués par tous les personnages).
 *
 * ⚠️ Fichier PUR (aucun IO / aucun fetch) : utilisable côté client et serveur.
 * Intégrable dans l'onglet Sorts (`src/components/dofus/dofus-spells-tab.tsx`) et la Simulation
 * tactique.
 *
 * 📦 **Source unique : `src/data/common-spells.json`**, fichier statique versionné généré par
 * `npx tsx scripts/siphon-common-spells.ts --apply` depuis DofusDB (prod, `/spells` +
 * `/spell-levels`). Il porte, pour les 9 sorts communs officiels, **tous les grades**, les jets
 * normaux **et** critiques, PA, portée, crit, lancers, zone, description et URL d'icône amont
 * (`sort_<iconId>.png`, réécrite vers le proxy interne par `resolveDofusAssetImageUrl`).
 *
 * 🧨 **Zéro dépendance DofusDB à l'exécution** : rien n'est téléchargé au rendu ; le JSON est
 * embarqué dans le dépôt et validé fail-closed par `parseCommonSpellsFile`. Pour rafraîchir les
 * données après une mise à jour du jeu, relancer le script (dry-run par défaut) puis committer
 * le JSON régénéré.
 *
 * ⚠️ « Foudroiement » reste **retiré** : `GET /spells?name.fr=Foudroiement` renvoie **0**
 * résultat (mesure du 26/10/2026). On ne garde pas une entrée inventée.
 *
 * ⚠️ `id` reste un identifiant **local stable** (clé d'état React pour les grades/paliers) :
 * il ne doit jamais entrer en collision avec un id de sort de classe dans la liste fusionnée.
 * L'id officiel DofusDB est conservé dans `dofusdbId`.
 */

import type { ClassSpellDamage } from "@/lib/class-spells-siphon";
import { parseCommonSpellsFile } from "@/lib/common-spells-siphon";
import commonSpellsFile from "@/data/common-spells.json";

export const COMMON_SPELLS: ClassSpellDamage[] = parseCommonSpellsFile(commonSpellsFile);
