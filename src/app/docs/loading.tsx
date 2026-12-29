import { Loader2 } from "lucide-react";

export default function DocsLoading() {
    return (
        <div className="da-docs-empty flex min-h-[50vh] w-full items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-accent" aria-hidden="true" />
            <span className="text-sm font-medium">Chargement de la documentation...</span>
        </div>
    );
}
