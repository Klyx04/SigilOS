"use client";

import { useState, useEffect } from "react";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog";
import { ChevronRight, X, Sparkles, Rocket, Shield, Zap, BookOpen, Bug } from "lucide-react";
import { checkChangelogVisibility, markChangelogAsSeen } from "@/server/actions/changelog-actions";
import { ChangelogContent } from "@/components/changelog/changelog-content";
import { ChangelogCategory } from "@prisma/client";
import { logger } from "@/lib/logger";
import { CHANGELOG_CATEGORY_LABELS } from "@/lib/changelog-meta";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

const categoryConfig: Record<ChangelogCategory, { label: string; icon: typeof Rocket }> = {
    FEATURE: { label: CHANGELOG_CATEGORY_LABELS.FEATURE, icon: Rocket },
    BUGFIX: { label: CHANGELOG_CATEGORY_LABELS.BUGFIX, icon: Bug },
    SECURITY: { label: CHANGELOG_CATEGORY_LABELS.SECURITY, icon: Shield },
    PERFORMANCE: { label: CHANGELOG_CATEGORY_LABELS.PERFORMANCE, icon: Zap },
    DOCUMENTATION: { label: CHANGELOG_CATEGORY_LABELS.DOCUMENTATION, icon: BookOpen },
};

export function ChangelogModal() {
    const [isOpen, setIsOpen] = useState(false);
    const [changelog, setChangelog] = useState<any>(null);

    useEffect(() => {
        const checkVisibility = async () => {
            try {
                const res = await checkChangelogVisibility();
                if (res.show && res.changelog) {
                    setChangelog(res.changelog);
                    setIsOpen(true);
                } else if (res.markSeen) {
                    // Nouvel utilisateur : on marque silencieusement la dernière release
                    // comme vue — pas de popup changelog pendant l'onboarding/tour.
                    await markChangelogAsSeen(res.markSeen);
                }
            } catch (err) {
                logger.error("[Changelog] Failed to check changelog visibility:", err);
            }
        };
        checkVisibility();
    }, []);

    const handleClose = async () => {
        if (changelog?.id) {
            try {
                await markChangelogAsSeen(changelog.id);
            } catch (err) {
                logger.error("[Changelog] Failed to mark changelog as seen:", err);
            }
        }
        setIsOpen(false);
    };

    if (!changelog) return null;

    const cat = categoryConfig[changelog.category as ChangelogCategory] || {
        label: changelog.category || "Mise à jour",
        icon: Sparkles,
    };
    const CatIcon = cat.icon;

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                className="da-modal da-portal flex max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),42rem)] flex-col overflow-hidden p-0 [&>button:first-of-type]:hidden"
            >
                {/* Header */}
                <div className="da-modal-head relative shrink-0 pr-12">
                    {/* Close Button */}
                    <button
                        type="button"
                        onClick={handleClose}
                        aria-label="Fermer"
                        title="Fermer"
                        className="absolute right-3 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-border-strong bg-surface px-2 py-0.5 text-caption font-semibold text-foreground">
                            <Sparkles className="h-3 w-3" aria-hidden="true" /> Version {changelog.version}
                        </span>
                        {changelog.category && (
                            <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-border bg-surface px-2 py-0.5 text-caption font-semibold text-muted-foreground">
                                <CatIcon className="h-3 w-3" aria-hidden="true" /> {cat.label}
                            </span>
                        )}
                    </div>

                    <DialogHeader className="mt-2 text-left">
                        <DialogTitle className="da-modal-title text-xl sm:text-2xl">
                            {changelog.title}
                        </DialogTitle>
                        <DialogDescription className="sr-only">
                            Nouveautés SigilOS {changelog.version}
                        </DialogDescription>
                    </DialogHeader>
                </div>

                {/* Single Scrollable Content Container (Prevents Double Scrollbars) */}
                <div className="da-modal-body min-h-0 flex-1 overflow-y-auto">
                    <ChangelogContent content={changelog.content} />
                </div>

                {/* Footer Controls */}
                <div className="da-modal-foot flex shrink-0 flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                        <span className="text-caption font-semibold text-muted-foreground">
                            SigilOS Platform
                        </span>
                        <span className="font-mono text-caption text-muted-foreground">
                            Build {changelog.version}
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={handleClose}
                        className="da-btn min-h-11"
                        data-variant="main"
                    >
                        Compris
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
