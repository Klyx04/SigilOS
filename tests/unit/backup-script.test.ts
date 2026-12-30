/**
 * Garde du script de sauvegarde — **un « réussi » doit être prouvé**.
 *
 * 🔎 Mesures du 29/10/2026 (panne R2 : abonnement Cloudflare supprimé) :
 *  ① `docker exec … pg_dumpall | gzip > f` puis `if [ $? -ne 0 ]` testait le code
 *    de `gzip`, jamais celui de `pg_dumpall` : conteneur arrêté = `.gpg` de
 *    ~20 octets annoncé « Réussi » ;
 *  ② après un échec d upload, le script sortait en **code 0** — le crontab ne
 *    voyait rien, seule la notification God le signalait ;
 *  ③ aucun contrôle après upload (objet absent ou tronqué jamais détecté) ;
 *  ④ `restore_db.sh` annonçait « ✅ Restore completed » sans tester le code de
 *    `psql` (une restauration à moitié faite passait pour un succès) ;
 *  ⑤ la procédure « Jour J » documentait une bascule beta → prod que le script
 *    ne savait pas faire (il filtrait la cible, pas la source) ;
 *  ⑥ rétention locale `-mtime +3` à l aveugle et rétention R2 déléguée à une
 *    Lifecycle Rule **externe** (perdue avec l abonnement) : aucune borne en
 *    octets alors que le compte est sur le plan gratuit (10 Go).
 *
 * 🔒 Verrouillé ici : chaque garde ci-dessous correspond à un de ces défauts.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

const backup = () => read("scripts/backup_db.sh");
const restore = () => read("scripts/restore_db.sh");

describe("Sauvegarde R2 — un succès se prouve", () => {
    it("① le dump échoue vraiment quand pg_dumpall échoue (pipefail)", () => {
        const source = backup();
        expect(source).toMatch(/^set -euo pipefail$/m);
        // Le pipe est dans un `if !` : le code de sortie testé est celui de la
        // commande qui produit les octets, pas celui du compresseur.
        expect(source).toMatch(/if ! docker exec "\$DB_CONTAINER" pg_dumpall --lock-wait-timeout=300000 -c --if-exists -U "\$DB_USER" \| gzip/);
        // Conteneur arrêté = échec explicite, avant même le dump.
        expect(source).toMatch(/docker inspect -f '\{\{\.State\.Running\}\}'/);
    });

    it("valide strictement TARGET_ENV et borne le verrou pg_dumpall", () => {
        const source = backup();
        expect(source).toMatch(/case "\$TARGET_ENV" in\s*\n\s*beta\|prod\) ;;/);
        expect(source).toMatch(/\*\)\s*\n\s*echo "❌ Usage: \$0 \{beta\|prod\}"/);
        expect(source).toMatch(/--lock-wait-timeout=300000/);
    });

    it("protège les fichiers locaux (umask 077, chmod 600) et nettoie le clair en trap", () => {
        const source = backup();
        expect(source).toMatch(/^umask 077$/m);
        expect(source).toMatch(/chmod 600 "\$RAW_PATH"/);
        expect(source).toMatch(/chmod 600 "\$FILENAME_ENC_PATH"/);
        expect(source).toMatch(/trap cleanup EXIT/);
        expect(source).toMatch(/RAW_PATH=""/);
        expect(source).toMatch(/rm -f "\$RAW_PATH"/);
    });

    it("① un dump vide ou tronqué est refusé (taille, gzip, marqueur de fin)", () => {
        const source = backup();
        expect(source).toMatch(/BACKUP_MIN_KB/);
        expect(source).toMatch(/gzip -t/);
        expect(source).toMatch(/PostgreSQL database dump complete/);
        // `--list-packets` est INTERDIT : sur un fichier symétrique il ouvre un
        // pinentry et échoue en --batch (mesuré le 29/10/2026) → faux négatif.
        expect(source).not.toMatch(/gpg [^\n]*--list-packets/);
        expect(source).toMatch(/"\$DEC_BYTES" -ne "\$RAW_BYTES"/);
    });

    it("③ l objet téléversé est vérifié sur R2 (taille identique)", () => {
        const source = backup();
        expect(source).toMatch(/head-object[\s\S]{0,200}ContentLength/);
        expect(source).toMatch(/REMOTE_BYTES[\s\S]{0,120}ENC_BYTES/);
    });

    it("②④ tout échec sort en code 1 (le crontab le voit)", () => {
        const source = backup();
        // L upload est gardé, et le garde mène à un `exit 1`.
        expect(source).toMatch(/if ! aws s3 cp[\s\S]{0,400}?exit 1/);
        expect(source).toMatch(/missing_r2_config[\s\S]{0,80}exit 1/);
    });

    it("⑥ la rotation R2 est bornée en nombre ET en octets", () => {
        const source = backup();
        expect(source).toMatch(/BACKUP_KEEP_DAILY/);
        expect(source).toMatch(/BACKUP_KEEP_MONTHLY/);
        expect(source).toMatch(/BACKUP_R2_MAX_MB/);
        expect(source).toMatch(/plan_r2_rotation/);
        expect(source).toMatch(/aws s3api delete-object/);
        // La rétention R2 ne dépend plus de la Lifecycle Rule de Cloudflare.
        expect(source).not.toMatch(/-mtime/);
        // Un objet hors préfixe de l'environnement n'est jamais compté ni supprimé.
        expect(source).toMatch(/prefix = "sigilos_" env_name "_"/);
        expect(source).toMatch(/index\(\$1, prefix\) != 1\) next/);
        // Rotation locale filtrée par environnement : beta ne peut pas évincer prod.
        expect(source).toMatch(/ls -1t "\$BACKUP_DIR"\/sigilos_\$\{TARGET_ENV\}_\*\.sql\.gz\.gpg/);
    });

    it("la rotation R2 ne soustrait qu'après suppression confirmée et échoue si elle échoue", () => {
        const source = backup();
        expect(source).toMatch(/plan_r2_rotation "\$BACKUP_KEEP_DAILY" "\$BACKUP_KEEP_MONTHLY" "\$R2_MAX_BYTES" "\$TARGET_ENV"/);
        // Boucle sans pipe (pas de sous-shell) et compteur mis à jour seulement au succès.
        expect(source).not.toMatch(/printf '%s\\n' "\$PLAN" \| while/);
        expect(source).toMatch(/if aws s3api delete-object[\s\S]{0,400}?R2_PRUNED=\$\(\(R2_PRUNED \+ 1\)\)/);
        expect(source).toMatch(/R2_TOTAL_BYTES=\$\(\(R2_TOTAL_BYTES - SIZE\)\)/);
        expect(source).toMatch(/ROTATION_STATE="delete_failed"/);
        expect(source).toMatch(/delete_failed[\s\S]{0,600}?exit 1/);
    });

    it("la phrase secrète GPG reste compatible avec les archives existantes", () => {
        // `echo` ajoute un saut de ligne qui fait partie de la phrase secrète :
        // passer à `printf` rendrait illisibles tous les dumps déjà déposés.
        expect(backup()).toMatch(/echo "\$BACKUP_ENCRYPTION_KEY" \| gpg/);
    });

    it("GPG ne demande jamais la phrase secrète (loopback, pas d agent)", () => {
        // Depuis GPG 2.1, `--passphrase-fd` seul est ignoré : gpg-agent ouvre une
        // boîte de saisie (mesuré le 29/10/2026). En cron, sans terminal → échec
        // du chiffrement, donc plus aucune sauvegarde.
        for (const source of [backup(), restore(), read("scripts/restore-drill.sh")]) {
            expect(source).toMatch(/gpg --batch --pinentry-mode loopback/);
            expect(source).not.toMatch(/gpg --batch --yes --passphrase-fd/);
        }
    });
});

describe("Restauration — elle ne ment plus sur son résultat", () => {
    it("④ la restauration durcie : ON_ERROR_STOP=1, PIPESTATUS, legacy ciblé, tables critiques", () => {
        const source = restore();
        // `ON_ERROR_STOP=1` : toute erreur non tolérée arrête la restauration.
        expect(source).toMatch(/psql -v ON_ERROR_STOP=1 -U "\$DB_USER" postgres/);
        expect(source).toMatch(/PIPE_STATUS=\("\$\{PIPESTATUS\[@\]\}"\)/);
        // Seule l'erreur legacy `database "..." does not exist` est tolérée,
        // jamais un `does not exist` générique.
        expect(source).not.toMatch(/grep -v 'does not exist'/);
        expect(source).toMatch(/LEGACY_PATTERN='\(\^\|: \)ERROR:  database "\[\^"\]\+" does not exist\$'/);
        expect(source).toMatch(/grep -E '\(\^\|: \)\(ERROR\|FATAL\):'/);
        expect(source).toMatch(/Restauration ÉCHOUÉE/);
        // Les dumps antérieurs à --if-exists sont normalisés en DROP DATABASE IF EXISTS.
        expect(source).toMatch(/DROP DATABASE \(IF EXISTS \)\?\(\[\^;\]\+\);[\s\S]{0,120}DROP DATABASE IF EXISTS/);
        // Contrôle des volumes sur plusieurs tables critiques, pas seulement User.
        expect(source).toMatch(/CRITICAL_TABLES=\(/);
        expect(source).toMatch(/select 'UserProfile', count\(\*\) from "UserProfile"/);
        expect(source).toMatch(/select 'PlayerDofusProgress', count\(\*\) from "PlayerDofusProgress"/);
        expect(source).toMatch(/REQUIRED_NON_EMPTY=\("User" "UserProfile" "GuildConfig" "GameItem" "DofusItem"\)/);
    });

    it("nettoie le dump déchiffré en trap même en échec et refuse si les apps tournent", () => {
        const source = restore();
        expect(source).toMatch(/trap cleanup EXIT/);
        expect(source).toMatch(/rm -f "\$DECRYPTED_FILE"/);
        expect(source).toMatch(/RESTORE_ALLOW_RUNNING_APPS/);
        expect(source).toMatch(/APP_CONTAINERS=\(/);
        expect(source).toMatch(/"sigilos-\$\{TARGET_ENV\}"/);
        expect(source).toMatch(/"sigilos-worker-\$\{TARGET_ENV\}"/);
        expect(source).toMatch(/"sigilos-postgres-exporter"/);
        // L'ancien message promettait de conserver le dump en clair en cas d'échec.
        expect(source).not.toMatch(/conservé pour rejouer/);
    });

    it("⑤ la bascule Jour J lit la source, pas la cible", () => {
        const source = restore();
        expect(source).toMatch(/--from/);
        expect(source).toMatch(/grep "sigilos_\$\{FROM_ENV\}_"/);
    });

    it("le téléchargement R2 échoue proprement et un nom nu est résolu", () => {
        const source = restore();
        expect(source).toMatch(/if ! aws s3 cp/);
        expect(source).toMatch(/"\$BACKUP_DIR\/\$ACTION"/);
    });
});

describe("Répétition de restauration — aucun risque pour la prod", () => {
    it("le conteneur jetable est isolé sur la boucle locale et toujours détruit", () => {
        const source = read("scripts/restore-drill.sh");
        expect(source).toMatch(/sigilos-restore-drill/);
        // Jamais exposé au réseau : le port n'écoute que sur 127.0.0.1.
        expect(source).toMatch(/-p "127\.0\.0\.1:\$\{DRILL_PORT\}:5432"/);
        // Nettoyage garanti, y compris sur erreur ou Ctrl-C.
        expect(source).toMatch(/trap cleanup EXIT/);
        // Le dump déchiffré ne part que dans le conteneur jetable.
        expect(source).toMatch(/gunzip -c "\$DRILL_DEC" \| docker exec -i "\$DRILL_CONTAINER"/);
        expect(source).not.toMatch(/gunzip -c "\$DRILL_DEC" \| docker exec -i "\$DB_CONTAINER"/);
    });

    it("la répétition notifie God sans écraser la télémétrie de sauvegarde", () => {
        const source = read("scripts/restore-drill.sh");
        // Type SYSTEM : `/api/god/notify` ne consigne `backup_db` que pour `BACKUP`.
        // Une répétition ne doit jamais faire passer la carte « Sauvegarde » pour elle.
        expect(source).toMatch(/\\"type\\": \\"SYSTEM\\"/);
        expect(source).not.toMatch(/\\"type\\": \\"BACKUP\\"/);
        expect(source).toMatch(/Répétition de restauration ÉCHOUÉE/);
        expect(source).toMatch(/Répétition de restauration réussie/);
    });

    it("refuse un dernier dump R2 trop vieux (RESTORE_DRILL_MAX_AGE_HOURS, défaut 36 h)", () => {
        const source = read("scripts/restore-drill.sh");
        expect(source).toMatch(/RESTORE_DRILL_MAX_AGE_HOURS:-36/);
        expect(source).toMatch(/AGE_HOURS=\$\(\( \(NOW_EPOCH - LATEST_EPOCH\) \/ 3600 \)\)/);
        expect(source).toMatch(/AGE_HOURS" -gt "\$MAX_AGE_HOURS/);
        expect(source).toMatch(/Dernier dump \$TARGET_ENV trop ancien/);
    });

    it("ne tolère que l'unique erreur legacy database does not exist et vérifie PIPESTATUS", () => {
        const source = read("scripts/restore-drill.sh");
        expect(source).not.toMatch(/grep -v 'does not exist'/);
        expect(source).toMatch(/LEGACY_PATTERN='\(\^\|: \)ERROR:  database "\[\^"\]\+" does not exist\$'/);
        expect(source).toMatch(/PIPE_STATUS=\("\$\{PIPESTATUS\[@\]\}"\)/);
        expect(source).toMatch(/grep -E '\(\^\|: \)\(ERROR\|FATAL\):'/);
    });

    it("supprime le dump déchiffré même avec DRILL_KEEP=1 et notifie tout échec", () => {
        const source = read("scripts/restore-drill.sh");
        const cleanupBlock = source.slice(source.indexOf("cleanup() {"), source.indexOf("trap cleanup EXIT"));
        // Le retour anticipé DRILL_KEEP=1 ne doit plus court-circuiter le nettoyage
        // du dump déchiffré ni la notification d'échec.
        expect(cleanupBlock).not.toMatch(/return\s*\n?\s*fi/);
        expect(cleanupBlock).toMatch(/DRILL_KEEP[\s\S]*?else[\s\S]*?docker rm -f/);
        expect(cleanupBlock).toMatch(/rm -f "\$DRILL_DEC"/);
        expect(cleanupBlock).toMatch(/if \[ "\$rc" -ne 0 \]; then[\s\S]*?send_god_notif/);
        expect(cleanupBlock).toMatch(/return "\$rc"/);
    });

    it("fait échouer la répétition sur copie vide/incohérente ou écart anormal", () => {
        const source = read("scripts/restore-drill.sh");
        expect(source).toMatch(/RESTORE_DRILL_MAX_GAP_PCT:-20/);
        expect(source).toMatch(/CRITICAL_TABLES=\(/);
        expect(source).toMatch(/select 'GuildConfig', count\(\*\) from "GuildConfig"/);
        expect(source).toMatch(/absente ou illisible dans la copie restaurée/);
        expect(source).toMatch(/0 restauré\(s\) alors que la source en a \$source_count/);
        expect(source).toMatch(/écart > \$\{MAX_GAP_PCT\}%/);
        expect(source).toMatch(/if \[ -n "\$ANOMALIES" \]; then[\s\S]{0,300}?exit 1/);
    });
});

describe("PRA — la doc décrit ce que le script sait faire", () => {
    it("la procédure de bascule cite --from beta", () => {
        const doc = read("docs/agents/disaster-recovery.md");
        expect(doc).toMatch(/--download-latest --from beta/);
    });

    it("la clé de chiffrement est décrite comme un prérequis hors site", () => {
        const doc = read("docs/agents/disaster-recovery.md");
        expect(doc).toMatch(/BACKUP_ENCRYPTION_KEY/);
        expect(doc).toMatch(/hors (du )?VPS|gestionnaire de mots de passe/i);
    });
});
