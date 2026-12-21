"use client";

import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface ProofThumbnailProps {
    src: string | null | undefined;
    alt?: string;
    size?: "sm" | "md" | "card";
}

export function ProofThumbnail({ src, alt = "Preuve", size = "sm" }: ProofThumbnailProps) {
    const [open, setOpen] = useState(false);

    if (!src) return null;

    const sizeClasses =
        size === "card" ? "h-28 w-full" :
            size === "md" ? "h-16 w-16" :
                "h-10 w-10";

    return (
        <>
            <button
                onClick={() => setOpen(true)}
                className={`${sizeClasses} relative rounded-lg overflow-hidden border border-border hover:border-info/50 transition-all cursor-pointer group shrink-0`}
            >
                <img
                    src={src}
                    alt={alt}
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center bg-foreground/0 transition-colors group-hover:bg-foreground/10">
                    <span className="text-caption font-bold text-foreground opacity-0 group-hover:opacity-100">🔍</span>
                </div>
            </button>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal w-[min(95vw,48rem)] max-w-2xl gap-0 p-2"
                >
                    <div className="relative aspect-video w-full">
                        <img
                            src={src}
                            alt={alt}
                            className="absolute inset-0 w-full h-full object-contain rounded-lg"
                        />
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
