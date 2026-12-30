"use client";

import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { RunCard } from "./RunCard";
import { PostDatePollSection } from "@/components/sondages/post-date-poll-section";
import type { DreamRun, DreamRunMember, DreamWaitlist } from "@prisma/client";

type RunWithRelations = DreamRun & {
    members: DreamRunMember[];
    waitlist: DreamWaitlist[];
    joinRequests?: { id: string; userId: string; message: string | null; classe: string; status?: string }[];
    _count: { floors: number; bonuses: number };
};

interface SongesRunDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    run: RunWithRelations;
    guildId: string;
    currentUserId?: string;
    canJoinSonges?: boolean;
    isAdmin?: boolean;
    canManageSonges?: boolean;
    isDiscordConfigured?: boolean;
    onRefresh?: () => void;
}

export function SongesRunDetailModal({
    isOpen,
    onClose,
    run,
    guildId,
    currentUserId,
    canJoinSonges = true,
    isAdmin = false,
    canManageSonges = false,
    isDiscordConfigured = false,
    onRefresh,
}: SongesRunDetailModalProps) {
    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal da-songes-modal max-w-2xl max-h-[92dvh] overflow-y-auto p-0"
            >
                <DialogTitle className="sr-only">Détails de la run Songes</DialogTitle>
                <DialogDescription className="sr-only">Progression et membres de la run Songes</DialogDescription>
                <RunCard
                    run={run}
                    guildId={guildId}
                    currentUserId={currentUserId}
                    canJoinSonges={canJoinSonges}
                    isAdmin={isAdmin}
                    canManageSonges={canManageSonges}
                    isDiscordConfigured={isDiscordConfigured}
                    onRefresh={onRefresh}
                />
                <div className="px-4 pb-4">
                    <PostDatePollSection guildId={guildId} sourceType="DREAM_RUN" sourceId={run.id} />
                </div>
            </DialogContent>
        </Dialog>
    );
}
