'use client'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Star, Users, User as UserIcon, Loader2 } from "lucide-react";
import { MissionInterest, UserProfile, User } from "@prisma/client";
import { cn } from "@/lib/utils";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleMissionInterest } from "@/server/actions/mission-actions";
import { toast } from "sonner";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

// --- Props ---

interface InterestModalProps {
    isOpen: boolean;
    onClose: () => void;
    missionTitle: string;
    missionId: string;
    interests: (MissionInterest & {
        profile: UserProfile & {
            user: User | null
        }
    })[];
    currentUserId: string;
}

// --- Component ---

export function InterestModal({
    isOpen,
    onClose,
    missionTitle,
    missionId,
    interests,
    currentUserId
}: InterestModalProps) {
    const [isPending, startTransition] = useTransition();
    const router = useRouter();

    const isCurrentUserInterested = interests.some(i => i.profile.userId === currentUserId);

    const handleToggleInterest = () => {
        startTransition(async () => {
            const result = await toggleMissionInterest(missionId);
            if (result.success) {
                toast.success(isCurrentUserInterested ? "Intérêt retiré" : "Intérêt ajouté !");
                router.refresh(); // Force refresh to update the interest list
            } else {
                toast.error(result.error || "Erreur");
            }
        });
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal w-[min(95vw,28rem)] gap-0 border-border bg-surface text-foreground sm:max-w-md"
            >
                <div className="da-modal-head">
                    <DialogHeader>
                        <DialogTitle className="da-modal-title flex items-center gap-2">
                            <Users className="w-5 h-5 text-info" />
                            Intéressés
                        </DialogTitle>
                        <p className="text-sm text-muted-foreground mt-1">
                            {missionTitle}
                        </p>
                    </DialogHeader>
                </div>

                <div className="da-modal-body">
                    {interests.length === 0 ? (
                        <div className="text-center py-8 text-muted-foreground">
                            <Users className="w-10 h-10 mx-auto mb-2 opacity-30" />
                            <p className="text-sm">Personne n'est intéressé pour le moment.</p>
                            <p className="text-xs mt-1">Sois le premier !</p>
                        </div>
                    ) : (
                        <ScrollArea className="max-h-64">
                            <div className="space-y-2 pr-4">
                                {interests.map((interest) => (
                                    <div
                                        key={interest.id}
                                        className={cn(
                                            "flex items-center gap-3 p-3 rounded-lg border transition-colors",
                                            interest.profile.userId === currentUserId
                                                ? "bg-info/10 border-info/30"
                                                : "bg-elevated/50 border-border/50"
                                        )}
                                    >
                                        {/* Avatar Placeholder */}
                                        <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center border border-border overflow-hidden">
                                            {interest.profile.user?.image ? (
                                                <img
                                                    src={interest.profile.user.image}
                                                    alt={interest.profile.user.name || "User"}
                                                    className="w-full h-full object-cover"
                                                />
                                            ) : (
                                                <UserIcon className="w-5 h-5 text-muted-foreground" />
                                            )}
                                        </div>

                                        {/* User Info */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-medium text-foreground truncate">
                                                    {interest.profile.discordNickname || interest.profile.user?.name || interest.profile.pseudoDofus || "Agent Anonyme"}
                                                </span>
                                                {interest.profile.userId === currentUserId && (
                                                    <span className="text-caption bg-info/20 text-info px-1.5 py-0.5 rounded">
                                                        Toi
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-xs text-muted-foreground">
                                                {interest.profile.classe || "Classe inconnue"}
                                            </div>
                                        </div>

                                        {/* Star indicator */}
                                        <Star className="w-4 h-4 text-info" />
                                    </div>
                                ))}
                            </div>
                        </ScrollArea>
                    )}
                </div>

                {/* Action buttons */}
                <div className="da-modal-foot flex gap-2 border-t border-border">
                    <Button
                        variant="ghost"
                        className="flex-1 text-muted-foreground hover:text-foreground"
                        onClick={onClose}
                    >
                        Fermer
                    </Button>
                    <Button
                        className={cn(
                            "flex-1 gap-2 transition-all",
                            isCurrentUserInterested
                                ? "bg-danger/20 text-danger hover:bg-danger/30 border border-danger/30"
                                : "bg-info hover:bg-info text-info-foreground"
                        )}
                        onClick={handleToggleInterest}
                        disabled={isPending}
                    >
                        {isPending ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <Star className={cn(
                                "w-4 h-4",
                                isCurrentUserInterested ? "" : "fill-current"
                            )} />
                        )}
                        {isCurrentUserInterested ? "Retirer" : "Je suis intéressé"}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
