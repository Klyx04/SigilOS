/**
 * Détecteur d'abus anti-API (Lot B) — **pur, en mémoire bornée**.
 *
 * Compte les événements par (type, IP) dans une fenêtre glissante simple, n'alerte
 * qu'au franchissement d'un seuil, puis déduplique par (type, IP) pendant un délai
 * de grâce (1 h par défaut). Sert à la fois au proxy (429/403) et aux routes
 * coûteuses (cache-miss d'assets, plafond disque).
 *
 * Une alerte est un fait borné et lisible pour God : jamais de jeton/cookie/secret.
 */

export type AbuseKind =
    | "quota_exceeded"
    | "cross_site_blocked"
    | "asset_miss_limit"
    | "asset_disk_cap";

export interface AbuseEvent {
    kind: AbuseKind;
    ip: string;
    path?: string;
    detail?: string;
}

export interface AbuseAlert {
    kind: AbuseKind;
    ip: string;
    count: number;
    windowMs: number;
    firstAt: number;
    lastAt: number;
    samplePath?: string;
    sampleDetail?: string;
}

export interface AbuseRule {
    count: number;
    windowMs: number;
}

export interface AbuseDetectorOptions {
    rules?: Partial<Record<AbuseKind, AbuseRule>>;
    cooldownMs?: number;
    maxKeys?: number;
    /** Plafond global d'alertes par type et par fenêtre (toutes IP confondues). */
    maxAlertsPerKindPerWindow?: number;
    globalAlertWindowMs?: number;
    now?: () => number;
}

export interface AbuseDetector {
    record(event: AbuseEvent): AbuseAlert | null;
    readonly size: number;
}

const DEFAULT_RULES: Record<AbuseKind, AbuseRule> = {
    quota_exceeded: { count: 10, windowMs: 5 * 60_000 },
    cross_site_blocked: { count: 20, windowMs: 5 * 60_000 },
    asset_miss_limit: { count: 5, windowMs: 5 * 60_000 },
    asset_disk_cap: { count: 3, windowMs: 10 * 60_000 },
};
const DEFAULT_COOLDOWN_MS = 60 * 60_000;
const DEFAULT_MAX_KEYS = 2000;
const DEFAULT_MAX_ALERTS_PER_KIND = 5;
const DEFAULT_GLOBAL_ALERT_WINDOW_MS = 60 * 60_000;

interface EntryState {
    count: number;
    windowStart: number;
    firstAt: number;
    lastAt: number;
    lastAlertAt: number;
    samplePath?: string;
    sampleDetail?: string;
}

export function createAbuseDetector(options: AbuseDetectorOptions = {}): AbuseDetector {
    const rules: Record<AbuseKind, AbuseRule> = { ...DEFAULT_RULES, ...options.rules };
    const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    const maxKeys = Math.max(1, options.maxKeys ?? DEFAULT_MAX_KEYS);
    const maxAlertsPerKind = Math.max(1, options.maxAlertsPerKindPerWindow ?? DEFAULT_MAX_ALERTS_PER_KIND);
    const globalWindowMs = options.globalAlertWindowMs ?? DEFAULT_GLOBAL_ALERT_WINDOW_MS;
    const now = options.now ?? (() => Date.now());
    const entries = new Map<string, EntryState>();
    const globalAlerts = new Map<AbuseKind, { windowStart: number; count: number }>();

    return {
        record(event) {
            const rule = rules[event.kind];
            if (!rule) return null;
            const current = now();
            const key = `${event.kind}:${event.ip}`;
            const previous = entries.get(key);
            let state = previous;
            if (!state || current - state.windowStart > rule.windowMs) {
                if (!previous && entries.size >= maxKeys) {
                    const oldest = entries.keys().next().value;
                    if (oldest !== undefined) entries.delete(oldest);
                }
                state = {
                    count: 0,
                    windowStart: current,
                    firstAt: current,
                    lastAt: current,
                    // La dédup 1 h survit au changement de fenêtre : sans ça, un attaquant
                    // continu alertait à chaque nouvelle fenêtre (toutes les 5 min).
                    lastAlertAt: previous?.lastAlertAt ?? 0,
                    samplePath: event.path,
                    sampleDetail: event.detail,
                };
                if (previous) entries.delete(key);
                entries.set(key, state);
            }
            state.count += 1;
            state.lastAt = current;
            if (event.path) state.samplePath = event.path;
            if (event.detail) state.sampleDetail = event.detail;

            if (state.count < rule.count) return null;
            if (state.lastAlertAt > 0 && current - state.lastAlertAt < cooldownMs) return null;

            // Plafond global par type (toutes IP confondues) : une botnet ne peut pas
            // déclencher 2 000 alertes/pings Discord par heure.
            let global = globalAlerts.get(event.kind);
            if (!global || current - global.windowStart > globalWindowMs) {
                global = { windowStart: current, count: 0 };
                globalAlerts.set(event.kind, global);
            }
            if (global.count >= maxAlertsPerKind) {
                state.lastAlertAt = current;
                return null;
            }
            global.count += 1;

            state.lastAlertAt = current;
            return {
                kind: event.kind,
                ip: event.ip,
                count: state.count,
                windowMs: rule.windowMs,
                firstAt: state.firstAt,
                lastAt: state.lastAt,
                samplePath: state.samplePath,
                sampleDetail: state.sampleDetail,
            };
        },
        get size() {
            return entries.size;
        },
    };
}

const KIND_LABELS: Record<AbuseKind, string> = {
    quota_exceeded: "Quota API publique dépassé",
    cross_site_blocked: "Site tiers bloqué (hotlink / appel navigateur)",
    asset_miss_limit: "Quota d'images à fabriquer dépassé",
    asset_disk_cap: "Plafond disque des assets atteint",
};

function truncate(value: string, max: number): string {
    return value.length <= max ? value : value.slice(0, max - 1) + "…";
}

export interface AbuseGodPayload {
    title: string;
    message: string;
    type: "SECURITY_ALERT";
    success: false;
    metadata: Record<string, string | number | boolean>;
    fields: { name: string; value: string; inline?: boolean }[];
}

/**
 * Payload prêt pour `POST /api/god/notify` / `notifyGod` : borné (titre ≤ 200,
 * message ≤ 4000, champs ≤ 1000 caractères, ≤ 20 clés de métadonnées scalaires).
 */
export function buildAbuseGodPayload(input: {
    alert: AbuseAlert;
    method: string;
    pathname: string;
    userAgent: string | null;
    action: string;
}): AbuseGodPayload {
    const { alert, method, pathname, userAgent, action } = input;
    const label = KIND_LABELS[alert.kind] ?? alert.kind;
    const minutes = Math.max(1, Math.round(alert.windowMs / 60_000));
    const path = truncate(pathname || alert.samplePath || "/api", 200);
    const ua = truncate(userAgent || "—", 200);
    const detail = alert.sampleDetail ? truncate(alert.sampleDetail, 200) : "—";

    const title = truncate(`[Anti-abus] ${label}`, 200);
    const message = truncate(
        `${label} depuis ${alert.ip} sur ${method} ${path} — ${alert.count} événement(s) en ${minutes} min. Action : ${action}.`,
        4000,
    );

    return {
        title,
        message,
        type: "SECURITY_ALERT",
        success: false,
        metadata: {
            kind: alert.kind,
            ip: alert.ip,
            method,
            path,
            count: alert.count,
            window_seconds: Math.round(alert.windowMs / 1000),
            action: truncate(action, 200),
            user_agent: ua,
            detail,
        },
        fields: [
            { name: "Route", value: truncate(`${method} ${path}`, 1000) },
            { name: "Type d'abus", value: label },
            { name: "Origine", value: truncate(alert.ip, 1000), inline: true },
            { name: "Volume", value: `${alert.count} événement(s) en ${minutes} min`, inline: true },
            { name: "Action", value: truncate(action, 1000), inline: true },
            { name: "User-Agent", value: ua },
            { name: "Détail", value: detail },
        ],
    };
}
