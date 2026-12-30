/**
 * Client HTTP pur du copilote de recherche (navigateur → route API).
 *
 * Aucun état React, aucun stockage : un appel `fetch` borné, typé par le
 * contrat partagé, qui traduit chaque échec en état discriminé. Ne lève jamais.
 */
import {
    COPILOT_ENDPOINT,
    COPILOT_LIMITS,
    isCopilotErrorResponse,
    type CopilotApiResponse,
    type CopilotErrorCode,
    type CopilotResponse,
} from "./contract";

export type CopilotClientFailureReason =
    | "aborted"
    | "invalid-query"
    | "unauthenticated"
    | "forbidden"
    | "rate-limited"
    | "server"
    | "network"
    | "invalid-response";

export type CopilotClientResult =
    | { ok: true; response: CopilotResponse }
    | { ok: false; reason: CopilotClientFailureReason; status?: number };

export type RequestCopilotOptions = {
    query: string;
    guildId: string;
    signal?: AbortSignal;
};

function isAbortError(error: unknown): boolean {
    if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") {
        return true;
    }
    return (
        typeof error === "object" &&
        error !== null &&
        "name" in error &&
        (error as { name?: unknown }).name === "AbortError"
    );
}

function isCopilotResponse(value: unknown): value is CopilotResponse {
    if (typeof value !== "object" || value === null) return false;
    const candidate = value as Record<string, unknown>;
    return (
        typeof candidate.query === "string" &&
        typeof candidate.answer === "string" &&
        Array.isArray(candidate.cards) &&
        Array.isArray(candidate.sources) &&
        Array.isArray(candidate.suggestions) &&
        typeof candidate.degraded === "boolean"
    );
}

function reasonFromErrorCode(code: CopilotErrorCode | string): CopilotClientFailureReason {
    switch (code) {
        case "INVALID_QUERY":
            return "invalid-query";
        case "UNAUTHENTICATED":
            return "unauthenticated";
        case "FORBIDDEN":
            return "forbidden";
        case "RATE_LIMITED":
            return "rate-limited";
        case "INTERNAL":
            return "server";
        default:
            return "invalid-response";
    }
}

function reasonFromStatus(status: number): CopilotClientFailureReason {
    switch (status) {
        case 400:
            return "invalid-query";
        case 401:
            return "unauthenticated";
        case 403:
            return "forbidden";
        case 429:
            return "rate-limited";
        default:
            return "server";
    }
}

export async function requestCopilot(options: RequestCopilotOptions): Promise<CopilotClientResult> {
    const query = options.query.trim();
    if (query.length < COPILOT_LIMITS.minQueryLength || query.length > COPILOT_LIMITS.maxQueryLength) {
        return { ok: false, reason: "invalid-query" };
    }
    if (options.signal?.aborted) {
        return { ok: false, reason: "aborted" };
    }

    let response: Response;
    try {
        response = await fetch(COPILOT_ENDPOINT, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query, guildId: options.guildId }),
            signal: options.signal,
        });
    } catch (error) {
        if (options.signal?.aborted || isAbortError(error)) {
            return { ok: false, reason: "aborted" };
        }
        return { ok: false, reason: "network" };
    }

    if (options.signal?.aborted) {
        return { ok: false, reason: "aborted" };
    }

    if (!response.ok) {
        return { ok: false, reason: reasonFromStatus(response.status), status: response.status };
    }

    let payload: unknown;
    try {
        payload = await response.json();
    } catch (error) {
        if (options.signal?.aborted || isAbortError(error)) {
            return { ok: false, reason: "aborted" };
        }
        return { ok: false, reason: "invalid-response", status: response.status };
    }

    if (options.signal?.aborted) {
        return { ok: false, reason: "aborted" };
    }

    const parsed = payload as CopilotApiResponse;
    if (isCopilotErrorResponse(parsed)) {
        if (typeof parsed.error === "string") {
            return { ok: false, reason: reasonFromErrorCode(parsed.error), status: response.status };
        }
        return { ok: false, reason: "invalid-response", status: response.status };
    }
    if (isCopilotResponse(parsed)) {
        return { ok: true, response: parsed };
    }
    return { ok: false, reason: "invalid-response", status: response.status };
}
