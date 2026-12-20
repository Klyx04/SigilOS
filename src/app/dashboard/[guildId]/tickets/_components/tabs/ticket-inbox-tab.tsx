"use client";

import { useState, useEffect, useTransition } from "react";
import { toast } from "sonner";
import {
    Ticket,
    CheckCircle2,
    Clock,
    User,
    Shield,
    MessageSquare,
    Search,
    Filter,
    Send,
    Lock,
    ExternalLink,
    AlertCircle,
    Eye,
    X,
    FileText,
    Trash2,
    RotateCw,
    Pause,
    Play,
} from "lucide-react";
import {
    claimTicketAction,
    unclaimTicketAction,
    addTicketNoteAction,
    closeTicketAction,
    renameTicketAction,
    deleteTicketRecordAction,
    setTicketStandbyAction,
} from "@/server/actions/ticket-bot-actions";
import { isTicketStandByActive, readTicketStandBy } from "@/lib/tickets/standby";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

interface TicketInboxTabProps {
    guildId: string;
    tickets: any[];
    categories: any[];
    journeys?: any[];
    onRefresh: () => void;
}

export function TicketInboxTab({ guildId, tickets, categories, journeys = [], onRefresh }: TicketInboxTabProps) {
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("ACTIVE");
    const [categoryFilter, setCategoryFilter] = useState("ALL");
    const [currentPage, setCurrentPage] = useState(1);
    const [selectedTicket, setSelectedTicket] = useState<any | null>(null);
    const [noteContent, setNoteContent] = useState("");
    const [closeModalOpen, setCloseModalOpen] = useState(false);
    const [closeReason, setCloseReason] = useState("");
    const [renameModalOpen, setRenameModalOpen] = useState(false);
    const [newName, setNewName] = useState("");
    const [autoRefresh, setAutoRefresh] = useState(true);
    const [isPending, startTransition] = useTransition();

    useEffect(() => {
        if (!autoRefresh) return;
        const timer = setInterval(() => {
            if (typeof document !== "undefined" && document.visibilityState === "visible") {
                onRefresh();
            }
        }, 10_000);
        return () => clearInterval(timer);
    }, [autoRefresh, onRefresh]);

    const ITEMS_PER_PAGE = 20;

    const filteredTickets = tickets.filter((t) => {
        if (statusFilter === "ACTIVE") {
            if (t.status === "CLOSED") return false;
        } else if (statusFilter === "STANDBY") {
            if (t.status === "CLOSED" || !isTicketStandByActive(t.standBy)) return false;
        } else if (statusFilter !== "ALL" && t.status !== statusFilter) {
            return false;
        }
        if (categoryFilter !== "ALL") {
            if (t.categoryId !== categoryFilter && t.journeyId !== categoryFilter) return false;
        }
        if (search) {
            const s = search.toLowerCase();
            const matchName = t.creatorDiscordName?.toLowerCase().includes(s);
            const matchNum = String(t.ticketNumber).includes(s);
            const matchCategory = (t.category?.name || t.journey?.name)?.toLowerCase().includes(s);
            if (!matchName && !matchNum && !matchCategory) return false;
        }
        return true;
    });

    const totalPages = Math.max(1, Math.ceil(filteredTickets.length / ITEMS_PER_PAGE));
    const paginatedTickets = filteredTickets.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

    const handleClaim = (ticketId: string) => {
        startTransition(async () => {
            const res = await claimTicketAction(guildId, ticketId);
            if (res.success) {
                toast.success("Ticket pris en charge !");
                onRefresh();
                if (selectedTicket?.id === ticketId) {
                    setSelectedTicket((prev: any) => ({ ...prev, status: "CLAIMED", claimedByName: "Moi" }));
                }
            } else {
                toast.error(res.error || "Erreur de prise en charge");
            }
        });
    };

    const handleUnclaim = (ticketId: string) => {
        startTransition(async () => {
            const res = await unclaimTicketAction(guildId, ticketId);
            if (res.success) {
                toast.success("Ticket libéré !");
                onRefresh();
                if (selectedTicket?.id === ticketId) {
                    setSelectedTicket((prev: any) => ({ ...prev, status: "OPEN", claimedByName: null }));
                }
            } else {
                toast.error(res.error || "Erreur unclaim");
            }
        });
    };

    const handleAddNote = (ticketId: string) => {
        if (!noteContent.trim()) return;
        startTransition(async () => {
            const res = await addTicketNoteAction(guildId, ticketId, noteContent);
            if (res.success) {
                toast.success("Note interne ajoutée !");
                setNoteContent("");
                onRefresh();
                if (selectedTicket?.id === ticketId) {
                    setSelectedTicket((prev: any) => ({
                        ...prev,
                        notes: [...(prev.notes || []), res.data],
                    }));
                }
            } else {
                toast.error(res.error || "Erreur ajout note");
            }
        });
    };

    const handleClose = () => {
        if (!selectedTicket) return;
        startTransition(async () => {
            const res = await closeTicketAction(guildId, selectedTicket.id, closeReason);
            if (res.success) {
                toast.success("Ticket clôturé !");
                setCloseModalOpen(false);
                setCloseReason("");
                setSelectedTicket(null);
                onRefresh();
            } else {
                toast.error(res.error || "Erreur fermeture ticket");
            }
        });
    };

    const handleStandby = (ticketId: string, paused: boolean) => {
        startTransition(async () => {
            const res = await setTicketStandbyAction(guildId, ticketId, paused);
            if (res.success) {
                if (res.data?.warning) {
                    toast.warning(paused ? "Ticket mis en stand-by (attention Discord)." : "Ticket repris (attention Discord).");
                } else {
                    toast.success(paused ? "Ticket mis en stand-by ⏸️" : "Ticket repris ▶️");
                }
                const nextStandBy = res.data?.standBy ?? null;
                if (selectedTicket?.id === ticketId) {
                    setSelectedTicket((prev: any) => (prev ? { ...prev, standBy: nextStandBy } : prev));
                }
                onRefresh();
            } else {
                toast.error(res.error || "Erreur stand-by");
            }
        });
    };

    const handleRename = () => {
        if (!selectedTicket || !newName.trim()) return;
        startTransition(async () => {
            const res = await renameTicketAction(guildId, selectedTicket.id, newName.trim());
            if (res.success) {
                toast.success("Ticket renommé !");
                setRenameModalOpen(false);
                setNewName("");
                onRefresh();
            } else {
                toast.error(res.error || "Erreur renommage ticket");
            }
        });
    };

    const selectedShareableTranscript =
        selectedTicket && Array.isArray(selectedTicket.transcripts)
            ? selectedTicket.transcripts.find((entry: any) => entry?.kind === "SHAREABLE" && !entry?.revokedAt)
            : null;

    const handleDeleteTicket = (ticketId: string) => {
        if (!confirm("Supprimer définitivement ce ticket de la boîte ? L'opération est irréversible.")) return;
        startTransition(async () => {
            const res = await deleteTicketRecordAction(guildId, ticketId);
            if (res.success) {
                toast.success("Ticket supprimé !");
                setSelectedTicket(null);
                onRefresh();
            } else {
                toast.error(res.error || "Erreur suppression ticket");
            }
        });
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Tickets Inbox List */}
            <div className="lg:col-span-5 space-y-4">
                {/* Search & Filters */}
                <div className="p-4 rounded-xl bg-card border border-border space-y-3 shadow-sm">
                    <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Rechercher par membre, #ID ou sujet..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="pl-9 h-9 text-xs"
                            />
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onRefresh()}
                            title="Actualiser les tickets"
                            className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground shrink-0"
                        >
                            <RotateCw className="h-3.5 w-3.5" />
                        </Button>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-muted-foreground px-0.5">
                        <span>{filteredTickets.length} ticket{filteredTickets.length > 1 ? "s" : ""}</span>
                        <button
                            type="button"
                            onClick={() => setAutoRefresh(!autoRefresh)}
                            className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors cursor-pointer"
                            title={autoRefresh ? "Clique pour mettre en pause" : "Clique pour activer le direct"}
                        >
                            <span className={`inline-block h-1.5 w-1.5 rounded-full ${autoRefresh ? "bg-emerald-400 animate-pulse" : "bg-muted-foreground/40"}`} />
                            {autoRefresh ? "Direct 10s" : "Direct en pause"}
                        </button>
                    </div>

                    <div className="flex gap-2">
                        <select
                            value={statusFilter}
                            onChange={(e) => {
                                setStatusFilter(e.target.value);
                                setCurrentPage(1);
                            }}
                            className="w-1/2 h-8 px-2 text-xs rounded-lg border border-border bg-background text-foreground"
                        >
                            <option value="ACTIVE">🟢 En cours (actifs)</option>
                            <option value="ALL">Tous les statuts</option>
                            <option value="OPEN">🟡 Non assignés</option>
                            <option value="CLAIMED">🟢 Pris en charge</option>
                            <option value="STANDBY">⏸️ En stand-by</option>
                            <option value="CLOSED">⚪ Clôturés</option>
                        </select>

                        <select
                            value={categoryFilter}
                            onChange={(e) => {
                                setCategoryFilter(e.target.value);
                                setCurrentPage(1);
                            }}
                            className="w-1/2 h-8 px-2 text-xs rounded-lg border border-border bg-background text-foreground"
                        >
                            <option value="ALL">Tous les types</option>
                            {journeys.map((j) => (
                                <option key={j.id} value={j.id}>
                                    {j.emoji || "🎫"} {j.name}
                                </option>
                            ))}
                            {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.emoji || "📁"} {c.name} (ancien)
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Ticket Cards */}
                <div className="space-y-2 max-h-[700px] overflow-y-auto pr-1">
                    {filteredTickets.length === 0 ? (
                        <div className="text-center py-12 border border-dashed border-border rounded-xl bg-surface/30">
                            <Ticket className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                            <p className="text-sm font-medium text-foreground">Aucun ticket trouvé</p>
                            <p className="text-xs text-muted-foreground">Modifiez vos filtres de recherche.</p>
                        </div>
                    ) : (
                        paginatedTickets.map((ticket) => {
                            const isSelected = selectedTicket?.id === ticket.id;
                            const isClaimed = ticket.status === "CLAIMED";
                            const isClosed = ticket.status === "CLOSED";
                            const isStandBy = !isClosed && isTicketStandByActive(ticket.standBy);

                            return (
                                <div
                                    key={ticket.id}
                                    onClick={() => setSelectedTicket(ticket)}
                                    className={`p-4 rounded-xl border transition-all cursor-pointer text-left ${
                                        isSelected
                                            ? "border-emerald-500 bg-emerald-500/5 shadow-md shadow-emerald-500/5"
                                            : "border-border/60 bg-card hover:border-border hover:bg-surface/50"
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-2 mb-2">
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono font-bold text-xs text-emerald-400">
                                                #{ticket.ticketNumber}
                                            </span>
                                            <span className="font-medium text-sm text-foreground truncate max-w-[160px]">
                                                {ticket.creatorDiscordName}
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-1.5">
                                            {!ticket.discordChannelId && (
                                                <Badge
                                                    variant="outline"
                                                    title="Le salon Discord de ce ticket a été supprimé. L'entrée reste pour l'historique et les archives."
                                                    className="text-[10px] text-muted-foreground border-dashed"
                                                >
                                                    Salon supprimé
                                                </Badge>
                                            )}
                                            {isClosed ? (
                                                <Badge variant="outline" className="text-[10px] text-muted-foreground">
                                                    Fermé
                                                </Badge>
                                            ) : isStandBy ? (
                                                <Badge className="bg-amber-500/10 text-amber-500 border-amber-500/30 text-[10px]">
                                                    ⏸️ Stand-by
                                                </Badge>
                                            ) : isClaimed ? (
                                                <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-[10px]">
                                                    Pris en charge
                                                </Badge>
                                            ) : (
                                                <Badge className="bg-amber-500/10 text-amber-400 border-amber-500/30 text-[10px]">
                                                    En attente
                                                </Badge>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                                        <span>{ticket.journey?.emoji || ticket.category?.emoji || "🎫"}</span>
                                        <span className="font-medium text-foreground">
                                            {ticket.journey?.name || ticket.category?.name || "Support"}
                                        </span>
                                        <span>·</span>
                                        <span>{new Date(ticket.createdAt).toLocaleDateString("fr-FR")}</span>
                                    </div>

                                    {ticket.claimedByName && (
                                        <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium">
                                            <Shield className="h-3 w-3" /> Staff: {ticket.claimedByName}
                                        </div>
                                    )}
                                    {isStandBy && (
                                        <div className="flex items-center gap-1.5 text-[11px] text-amber-500 font-medium">
                                            <Pause className="h-3 w-3" /> Stand-by par{" "}
                                            {readTicketStandBy(ticket.standBy)?.byName ?? "Staff"}
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                    <div className="flex items-center justify-between pt-2 px-1 text-xs text-muted-foreground border-t border-border/40">
                        <span>
                            Page <strong className="text-foreground">{currentPage}</strong> sur {totalPages} ({filteredTickets.length} tickets)
                        </span>
                        <div className="flex items-center gap-1">
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                disabled={currentPage <= 1}
                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                            >
                                Précédent
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                disabled={currentPage >= totalPages}
                                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                            >
                                Suivant
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {/* Right: Detailed Ticket View */}
            <div className="lg:col-span-7">
                {selectedTicket ? (
                    <div className="rounded-2xl border border-border bg-card p-6 shadow-sm space-y-6">
                        {/* Header */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
                            <div>
                                <div className="flex items-center gap-3 mb-1">
                                    <h2 className="text-xl font-bold text-foreground">
                                        Ticket #{selectedTicket.ticketNumber}
                                    </h2>
                                    <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-xs">
                                        {selectedTicket.category?.name || selectedTicket.journey?.name || "Support"}
                                    </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    Créé par <strong className="text-foreground">{selectedTicket.creatorDiscordName}</strong> (
                                    <code className="text-[10px]">{selectedTicket.creatorDiscordId}</code>) le{" "}
                                    {new Date(selectedTicket.createdAt).toLocaleString("fr-FR")}
                                </p>
                            </div>

                            <div className="flex items-center gap-2">
                                {selectedTicket.status !== "CLOSED" && (
                                    <>
                                        {selectedTicket.status === "CLAIMED" ? (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => handleUnclaim(selectedTicket.id)}
                                                disabled={isPending}
                                                className="text-xs h-8"
                                            >
                                                Libérer
                                            </Button>
                                        ) : (
                                            <Button
                                                size="sm"
                                                onClick={() => handleClaim(selectedTicket.id)}
                                                disabled={isPending}
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8"
                                            >
                                                <Shield className="h-3.5 w-3.5 mr-1" /> Prendre en charge
                                            </Button>
                                        )}

                                        {isTicketStandByActive(selectedTicket.standBy) ? (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => handleStandby(selectedTicket.id, false)}
                                                disabled={isPending}
                                                className="text-xs h-8 border-emerald-500/30 text-emerald-500 hover:bg-emerald-500/10"
                                            >
                                                <Play className="h-3.5 w-3.5 mr-1" /> Reprendre
                                            </Button>
                                        ) : (
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => handleStandby(selectedTicket.id, true)}
                                                disabled={isPending}
                                                className="text-xs h-8 border-amber-500/30 text-amber-500 hover:bg-amber-500/10"
                                            >
                                                <Pause className="h-3.5 w-3.5 mr-1" /> Stand-by
                                            </Button>
                                        )}

                                        <Button
                                            size="sm"
                                            variant="destructive"
                                            onClick={() => {
                                                setCloseReason("");
                                                setCloseModalOpen(true);
                                            }}
                                            disabled={isPending}
                                            className="text-xs h-8"
                                        >
                                            Fermer
                                        </Button>
                                    </>
                                )}

                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleDeleteTicket(selectedTicket.id)}
                                    disabled={isPending}
                                    className="text-xs h-8 border-destructive/30 text-destructive hover:bg-destructive/10"
                                    title="Purger définitivement ce ticket de la boîte"
                                >
                                    <Trash2 className="h-3.5 w-3.5 mr-1" /> Purger
                                </Button>
                            </div>
                        </div>

                        {/* Intake Answers Box */}
                        {selectedTicket.intakeAnswersJson &&
                            Object.keys(selectedTicket.intakeAnswersJson).length > 0 && (
                                <div className="p-4 rounded-xl bg-surface/50 border border-border/60 space-y-2">
                                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                        <FileText className="h-3.5 w-3.5 text-emerald-400" /> Réponses au formulaire d'ouverture
                                    </h3>
                                    <div className="grid grid-cols-1 gap-2 text-xs">
                                        {Object.entries(selectedTicket.intakeAnswersJson).map(([k, v]) => (
                                            <div key={k} className="flex flex-col sm:flex-row gap-1 sm:gap-2">
                                                <span className="font-semibold text-muted-foreground sm:w-1/3">{k} :</span>
                                                <span className="font-medium text-foreground sm:w-2/3">{String(v)}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                        {/* Internal Notes Section */}
                        <div className="space-y-3">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                <Lock className="h-3.5 w-3.5 text-emerald-400" /> Notes Internes Staff (Masquées au membre)
                            </h3>

                            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                                {selectedTicket.notes && selectedTicket.notes.length > 0 ? (
                                    selectedTicket.notes.map((note: any) => (
                                        <div
                                            key={note.id}
                                            className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs space-y-1"
                                        >
                                            <div className="flex items-center justify-between text-muted-foreground font-medium">
                                                <span className="text-emerald-400 font-semibold">{note.authorName}</span>
                                                <span>{new Date(note.createdAt).toLocaleString("fr-FR")}</span>
                                            </div>
                                            <p className="text-foreground whitespace-pre-wrap">{note.content}</p>
                                        </div>
                                    ))
                                ) : (
                                    <p className="text-xs text-muted-foreground italic">Aucune note interne pour l'instant.</p>
                                )}
                            </div>

                            {selectedTicket.status !== "CLOSED" && (
                                <div className="flex gap-2 pt-2">
                                    <Input
                                        placeholder="Écrire une note interne..."
                                        value={noteContent}
                                        onChange={(e) => setNoteContent(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && !e.shiftKey) {
                                                e.preventDefault();
                                                handleAddNote(selectedTicket.id);
                                            }
                                        }}
                                        className="text-xs h-9"
                                    />
                                    <Button
                                        size="sm"
                                        onClick={() => handleAddNote(selectedTicket.id)}
                                        disabled={isPending || !noteContent.trim()}
                                        className="h-9 px-3"
                                    >
                                        <Send className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            )}
                        </div>

                        {/* Transcript link if closed (archive partageable uniquement) */}
                        {selectedShareableTranscript && (
                            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between">
                                <div className="flex items-center gap-2 text-xs text-emerald-400 font-medium">
                                    <CheckCircle2 className="h-4 w-4" /> Transcript HTML archivé avec succès
                                </div>
                                <a
                                    href={`/api/tickets/transcript/${selectedShareableTranscript.secretToken}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs text-emerald-400 font-semibold hover:underline flex items-center gap-1"
                                >
                                    Consulter <ExternalLink className="h-3 w-3" />
                                </a>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="rounded-2xl border border-dashed border-border bg-card/40 p-12 text-center text-muted-foreground">
                        <Ticket className="h-10 w-10 mx-auto mb-3 text-muted-foreground/60" />
                        <h3 className="text-base font-semibold text-foreground mb-1">Sélectionnez un ticket</h3>
                        <p className="text-xs">Cliquez sur un ticket à gauche pour voir les détails, timeline et notes internes.</p>
                    </div>
                )}
            </div>

            {/* Close Modal */}
            <Dialog open={closeModalOpen} onOpenChange={setCloseModalOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Fermer le ticket #{selectedTicket?.ticketNumber}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3 py-2">
                        <p className="text-xs text-muted-foreground">
                            Cette action archivera le ticket si les archives sont activées, enverra l&apos;enquête de
                            satisfaction et conservera le salon Discord fermé (la suppression reste un geste séparé).
                        </p>
                        <Textarea
                            placeholder="Motif de fermeture (ex: Problème résolu, inactivité...)"
                            value={closeReason}
                            onChange={(e) => setCloseReason(e.target.value)}
                            className="text-xs"
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" size="sm" onClick={() => setCloseModalOpen(false)}>
                            Annuler
                        </Button>
                        <Button variant="destructive" size="sm" onClick={handleClose} disabled={isPending}>
                            Confirmer la fermeture
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
