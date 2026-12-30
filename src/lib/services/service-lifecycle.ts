/**
 * Machine d'état pure des demandes de service.
 * Statuts DB : PENDING (envoyée) → REPLIED (le passeur a répondu/accepté) → CLOSED (terminée) → avis.
 * CANCELLED est terminal. REPLIED n'est posé que par une réponse du passeur.
 */
export type ServiceRequestLifecycleStatus = "PENDING" | "REPLIED" | "CLOSED" | "CANCELLED";

export function canProviderReplyToRequest(status: string): boolean {
    return status === "PENDING" || status === "REPLIED";
}

export function canClientReplyToRequest(status: string): boolean {
    return status === "PENDING" || status === "REPLIED";
}

export function nextStatusAfterProviderReply(status: string): ServiceRequestLifecycleStatus | null {
    if (status === "PENDING") return "REPLIED";
    if (status === "REPLIED") return "REPLIED";
    return null;
}

export function canCloseServiceRequest(status: string): boolean {
    return status === "PENDING" || status === "REPLIED";
}

export function canCancelServiceRequest(status: string): boolean {
    return status === "PENDING" || status === "REPLIED";
}

export function canSubmitFeedbackForRequest(status: string): boolean {
    return status === "CLOSED";
}
