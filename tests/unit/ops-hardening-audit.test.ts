/**
 * 🔐 Garde d'audit infra/sécurité — verrouille les correctifs de durcissement VPS.
 *
 * Les scripts et le compose ne sont pas exécutés dans Vitest : on verrouille ici
 * leurs invariants critiques (périmètre, ordre sûr, absence de commande destructive)
 * pour éviter qu'un futur lot ne réintroduise un prune de volumes, un curl sans borne,
 * un SSH non validé ou des dépendances applicatives sans healthcheck.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (relative: string) =>
    fs.readFileSync(path.join(ROOT, relative), "utf8").replace(/\r\n/g, "\n");

const MAINTENANCE = read("scripts/maintenance.sh");
const COMPOSE = read("docker-compose.prod.yml");
const SECURE_VPS = read("scripts/secure_vps.sh");
const SETUP_UPDATES = read("scripts/setup_security_updates.sh");
const INIT_VPS = read("scripts/init-vps.sh");
const CHECK_HARDENING = read("scripts/check-hardening.sh");

/** Bloc YAML d'un service du compose (indentation de 2 espaces). */
function serviceBlock(name: string): string | null {
    const lines = COMPOSE.split("\n");
    const start = lines.findIndex((line) => line.trimEnd() === `  ${name}:`);
    if (start < 0) return null;
    let end = start + 1;
    while (end < lines.length && (lines[end].trim() === "" || /^ {3,}\S|^ {2}#/.test(lines[end]))) {
        end++;
    }
    return lines.slice(start + 1, end).join("\n");
}

describe("maintenance.sh — hygiène, verrou et bornes réseau", () => {
    it("ne supprime jamais les volumes Docker (db/uploads/redis/caddy préservés)", () => {
        expect(MAINTENANCE).not.toMatch(/docker\s+volume\s+prune/);
    });

    it("verrouille par environnement dans /run/lock ou /var/lock, jamais dans /tmp", () => {
        expect(MAINTENANCE).toContain("/run/lock");
        expect(MAINTENANCE).toContain("/var/lock");
        expect(MAINTENANCE).toContain("sigilos-maintenance-${TARGET_SUFFIX}.lock");
        expect(MAINTENANCE).not.toContain("/tmp/sigilos-maintenance");
        expect(MAINTENANCE).toContain("chmod 700");
        expect(MAINTENANCE).toContain("flock -n 9");
        // Le calcul de l'environnement (donc du nom de verrou) précède la prise de verrou.
        expect(MAINTENANCE.indexOf("TARGET_SUFFIX=")).toBeLessThan(MAINTENANCE.indexOf("LOCK_FILE="));
    });

    it("avertit clairement lorsqu'une maintenance du même environnement est déjà en cours", () => {
        expect(MAINTENANCE).toContain("Maintenance ${TARGET_SUFFIX} déjà en cours");
        expect(MAINTENANCE).toMatch(/if ! flock -n 9; then[\s\S]*?exit 0/);
    });

    it("borne tous les appels curl avec -m (aucun blocage silencieux du cron)", () => {
        const curlLines = MAINTENANCE.split("\n").filter((line) => /\bcurl\s+/.test(line));
        expect(curlLines.length).toBeGreaterThan(5);
        for (const line of curlLines) {
            expect(line, `curl sans timeout : ${line}`).toMatch(/\bcurl\b[^\n]*\s-m\s+\d+/);
        }
    });

    it("alerte sur RAM/swap/load/OOM, conteneurs dégradés et fraîcheur des sauvegardes", () => {
        for (const needle of [
            "RAM_ALERT_PCT",
            "SWAP_ALERT_PCT",
            "LOAD_ALERT_FACTOR",
            "OOM_COUNT",
            "unhealthy|restarting",
            "BACKUP_MAX_AGE_HOURS",
            "sigilos_*.sql.gz.gpg",
        ]) {
            expect(MAINTENANCE, needle).toContain(needle);
        }
    });
});

describe("docker-compose.prod.yml — santé, dépendances et bornes", () => {
    it("sonde Redis sans exposer le mot de passe et sans relire /proc/1/cmdline", () => {
        const start = COMPOSE.indexOf("redis-healthcheck: &redis-healthcheck");
        const end = COMPOSE.indexOf("services:");
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const healthcheck = COMPOSE.slice(start, end);
        expect(healthcheck).toContain("redis-cli --no-auth-warning ping");
        expect(healthcheck).toContain("PONG|NOAUTH");
        expect(healthcheck).not.toMatch(/--requirepass \$\{REDIS_PASSWORD/);
        // redis-server réécrit son argv : /proc/1/cmdline ne contient plus --requirepass.
        expect(healthcheck).not.toContain("/proc/1/cmdline");
        expect((COMPOSE.match(/healthcheck: \*redis-healthcheck/g) ?? []).length).toBe(2);
    });

    it("les services applicatifs attendent db/redis en service_healthy", () => {
        const expected: Record<string, string[]> = {
            "app-prod": ["db-prod", "redis"],
            "worker-prod": ["db-prod", "redis"],
            "ws-prod": ["redis"],
            "discord-bot-prod": ["db-prod"],
            "app-beta": ["db-beta", "redis-beta"],
            "worker-beta": ["db-beta", "redis-beta"],
            "ws-beta": ["redis-beta"],
            "discord-bot-beta": ["db-beta"],
            "postgres-exporter": ["db-prod"],
        };
        for (const [service, deps] of Object.entries(expected)) {
            const block = serviceBlock(service);
            expect(block, `service ${service} absent`).not.toBeNull();
            expect(block, `${service} : depends_on manquant`).toContain("depends_on:");
            for (const dep of deps) {
                expect(block, `${service} → ${dep} doit être service_healthy`).toMatch(
                    new RegExp(`^\\s{6}${dep}:\\n\\s{8}condition: service_healthy`, "m")
                );
            }
        }
    });

    it("plafonne Caddy et borne PostgreSQL (1 Go) avec stop_grace_period", () => {
        const caddy = serviceBlock("caddy");
        expect(caddy).toContain("cpus: '0.5'");
        expect(caddy).toContain("memory: 256M");

        for (const db of ["db-prod", "db-beta"]) {
            const block = serviceBlock(db);
            expect(block).not.toBeNull();
            expect(block).toContain("stop_grace_period: 60s");
            expect(block).toContain("shm_size: 256m");
            for (const setting of [
                "shared_buffers=256MB",
                "effective_cache_size=768MB",
                "work_mem=4MB",
                "maintenance_work_mem=64MB",
                "max_connections=100",
                "wal_compression=on",
                "checkpoint_completion_target=0.9",
            ]) {
                expect(block, `${db} : ${setting}`).toContain(setting);
            }
        }
        for (const app of ["app-prod", "worker-prod", "app-beta", "worker-beta"]) {
            expect(serviceBlock(app), `${app} : stop_grace_period`).toContain("stop_grace_period: 30s");
        }
    });
});

describe("secure_vps.sh — SSH, UFW, fail2ban et CVE MPTCP", () => {
    it("pose un drop-in sshd validé avant reload et vérifie sshd -T", () => {
        expect(SECURE_VPS).toContain("SSHD_HARDENING_DROPIN=\"/etc/ssh/sshd_config.d/10-sigilos-hardening.conf\"");
        for (const directive of [
            "Port $SSH_PORT",
            "PermitRootLogin no",
            "PasswordAuthentication no",
            "PubkeyAuthentication yes",
        ]) {
            expect(SECURE_VPS).toContain(directive);
        }
        expect(SECURE_VPS).toMatch(/if ! sshd -t; then/);
        expect(SECURE_VPS).toContain("SSHD_EFFECTIVE=\"$(sshd -T)\"");
        expect(SECURE_VPS).toContain("systemctl reload ssh");
    });

    it("ouvre 2222 avant reload SSH, prouve l'écoute puis active UFW", () => {
        const allowIdx = SECURE_VPS.indexOf('ufw allow "$SSH_PORT/tcp"');
        const reloadIdx = SECURE_VPS.indexOf("systemctl reload ssh");
        const enableIdx = SECURE_VPS.indexOf("ufw --force enable");
        expect(allowIdx).toBeGreaterThan(-1);
        expect(reloadIdx).toBeGreaterThan(allowIdx);
        expect(enableIdx).toBeGreaterThan(reloadIdx);
        expect(SECURE_VPS).toContain("SSH_LISTENING=1");
        expect(SECURE_VPS).toContain("[:.]${SSH_PORT}$");
    });

    it("configure une jail fail2ban sur 2222 et le sysctl tcp_migrate_req persistant", () => {
        expect(SECURE_VPS).toContain("/etc/fail2ban/jail.d/sigilos-sshd.local");
        expect(SECURE_VPS).toContain("port = $SSH_PORT");
        expect(SECURE_VPS).toContain("fail2ban-client -t");
        expect(SECURE_VPS).toContain("fail2ban-client status sshd");
        expect(SECURE_VPS).toMatch(/net\.ipv4\.tcp_migrate_req\s*=\s*0/);
        expect(SECURE_VPS).toMatch(/net\.mptcp\.enabled\s*=\s*0/);
        expect(SECURE_VPS).toContain("sysctl -p \"$SYSCTL_CONF\"");
    });
});

describe("setup_security_updates.sh / init-vps.sh — non interactif et socle commun", () => {
    it("configure unattended-upgrades sans dialogue et vérifie la configuration", () => {
        expect(SETUP_UPDATES).toContain("set -euo pipefail");
        expect(SETUP_UPDATES).toContain("DEBIAN_FRONTEND=noninteractive");
        expect(SETUP_UPDATES).not.toContain("dpkg-reconfigure");
        expect(SETUP_UPDATES).not.toContain("-plow");
        expect(SETUP_UPDATES).toContain("apt-config dump");
        expect(SETUP_UPDATES).toContain("20auto-upgrades");
        expect(SETUP_UPDATES).toContain("50unattended-upgrades-custom");
        expect(SETUP_UPDATES).toContain('Automatic-Reboot "false"');
        expect(SETUP_UPDATES).toMatch(/distro_codename\}-security/);
    });

    it("init-vps appelle setup_security_updates.sh et pose le même socle sysctl", () => {
        expect(INIT_VPS).toContain("./scripts/setup_security_updates.sh");
        expect(INIT_VPS).not.toContain("dpkg-reconfigure -plow");
        expect(INIT_VPS).toMatch(/net\.ipv4\.tcp_migrate_req=0/);
        expect(INIT_VPS).toMatch(/net\.mptcp\.enabled=0/);
    });
});

describe("check-hardening.sh — véritables assertions et code de sortie", () => {
    it("compte les échecs et sort en code 1", () => {
        expect(CHECK_HARDENING).toContain("FAILURES=0");
        expect(CHECK_HARDENING).toMatch(/FAILURES=\$\(\(FAILURES \+ 1\)\)/);
        expect(CHECK_HARDENING).toMatch(/if \[ "\$FAILURES" -gt 0 \]; then[\s\S]*?exit 1/);
        expect(CHECK_HARDENING).toContain("exit 0");
    });

    it("couvre sshd -T, drop-in, UFW, fail2ban, ports Docker, MPTCP, MAJ auto et reboot", () => {
        for (const needle of [
            "sshd -T",
            "10-sigilos-hardening.conf",
            "ufw status verbose",
            "fail2ban-client status sshd",
            "docker ps",
            "5432",
            "net.mptcp.enabled",
            "net.ipv4.tcp_migrate_req",
            "unattended-upgrades",
            "/var/run/reboot-required",
            "docker system df",
        ]) {
            expect(CHECK_HARDENING, `contrôle manquant : ${needle}`).toContain(needle);
        }
    });
});
