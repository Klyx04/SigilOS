"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Pencil } from "lucide-react";
import { type ServiceListingWithProfile } from "@/server/actions/service-actions";
import { ServiceForm } from "./service-form";

interface ServiceEditDialogProps {
    listing: ServiceListingWithProfile;
    guildId: string;
}

/**
 * Ré-édition complète d'une annonce : rouvre le formulaire de création en mode
 * édition (tous les champs : succès/combos, paliers, métiers, craftMeta, etc.).
 */
export function ServiceEditDialog({ listing, guildId }: ServiceEditDialogProps) {
    const [open, setOpen] = useState(false);

    return (
        <>
            <Button
                size="icon"
                variant="ghost"
                onClick={() => setOpen(true)}
                className="h-7 w-7 text-muted-foreground hover:text-info"
                title="Modifier l'annonce"
            >
                <Pencil className="h-3.5 w-3.5" strokeWidth={2.5} />
            </Button>
            <ServiceForm
                open={open}
                onOpenChange={setOpen}
                guildId={guildId}
                editing={listing}
            />
        </>
    );
}
