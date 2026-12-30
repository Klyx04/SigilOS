"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, FileText } from "lucide-react";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from "@/components/ui/dialog";
import { getSearchableDocs } from "@/server/actions/doc-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export function DocsSearch({ guildId }: { guildId?: string }) {
    const [open, setOpen] = React.useState(false);
    const router = useRouter();
    const [docs, setDocs] = React.useState<{ title: string; slug: string; category: string; excerpt: string }[]>([]);

    React.useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                setOpen((open) => !open);
            }
        };
        document.addEventListener("keydown", down);
        return () => document.removeEventListener("keydown", down);
    }, []);

    React.useEffect(() => {
        if (open && docs.length === 0) {
            getSearchableDocs(guildId).then(setDocs);
        }
    }, [open, docs.length, guildId]);

    const runCommand = React.useCallback((command: () => void) => {
        setOpen(false);
        command();
    }, []);

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="da-docs-search-trigger"
            >
                <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="flex-1 truncate">Rechercher…</span>
                <kbd className="da-docs-kbd hidden sm:inline-flex">Ctrl K</kbd>
            </button>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    className="da-portal da-modal da-docs-search-dialog w-[min(100%_-_2rem,600px)] max-w-[600px] gap-0 p-0"
                    overlayClassName="da-modal-scrim"
                    showCloseButton={false}
                >
                    <DialogTitle className="sr-only">Recherche Documentation</DialogTitle>
                    <DialogDescription className="sr-only">
                        Rechercher un guide ou une fiche dans la documentation.
                    </DialogDescription>
                    <Command
                        shouldFilter
                        className="flex h-full w-full flex-col overflow-hidden"
                    >
                        <div className="relative">
                            <CommandInput
                                placeholder="Rechercher dans la documentation…"
                                className="da-docs-input h-14 border-0 text-[15px] focus:ring-0"
                            />
                        </div>

                        <CommandList className="max-h-[450px] border-t border-border no-scrollbar">
                            <CommandEmpty className="py-12 text-center text-muted-foreground">
                                <p className="text-[13px]">Aucun résultat</p>
                            </CommandEmpty>

                            <CommandGroup heading="Guides & Documentation" className="p-2">
                                {docs.map((doc) => (
                                    <CommandItem
                                        key={doc.slug}
                                        onSelect={() => runCommand(() => router.push(`/docs/${doc.slug}`))}
                                        value={`${doc.title} ${doc.category} ${doc.excerpt}`}
                                        className="group mb-0.5 flex cursor-pointer select-none items-start gap-3 px-3 py-2.5 transition-colors"
                                    >
                                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                        <div className="flex min-w-0 flex-col gap-0.5">
                                            <span className="truncate text-[13px] font-semibold text-foreground">
                                                {doc.title}
                                            </span>
                                            <div className="flex items-center gap-2">
                                                <span className="shrink-0 text-[11px] text-muted-foreground">
                                                    {doc.category}
                                                </span>
                                                {doc.excerpt && (
                                                    <span className="line-clamp-1 text-[12px] text-muted-foreground">
                                                        {doc.excerpt.slice(0, 70)}…
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        </CommandList>

                        <div className="flex items-center gap-4 border-t border-border p-3">
                            <div className="flex items-center gap-1.5">
                                <kbd className="da-docs-kbd">↑↓</kbd>
                                <span className="text-[11px] text-muted-foreground">Naviguer</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <kbd className="da-docs-kbd">Entrée</kbd>
                                <span className="text-[11px] text-muted-foreground">Ouvrir</span>
                            </div>
                        </div>
                    </Command>
                </DialogContent>
            </Dialog>
        </>
    );
}
