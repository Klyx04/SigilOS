"use client";

import { Trash } from "lucide-react";
import { deleteDoc } from "@/server/actions/doc-actions";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function DeleteDocButton({ id }: { id: string }) {
    const [loading, setLoading] = useState(false);
    const router = useRouter();

    const handleDelete = async () => {
        if (!confirm("Êtes-vous sûr de vouloir supprimer cette page ?")) return;
        setLoading(true);
        const res = await deleteDoc(id);
        if (res.success) {
            toast.success("Page supprimée");
            router.refresh();
        } else {
            toast.error("Erreur: " + res.error);
        }
        setLoading(false);
    };

    return (
        <button
            type="button"
            className="da-docs-iconbtn"
            data-tone="danger"
            onClick={handleDelete}
            disabled={loading}
            title="Supprimer la page"
            aria-label="Supprimer la page"
        >
            <Trash className="h-4 w-4" aria-hidden="true" />
        </button>
    );
}
