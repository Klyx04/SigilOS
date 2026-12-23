"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { Users, X } from "lucide-react";
import { getClass } from "@/lib/dofus-assets";
import { RushLiveAccountCard } from "@/components/dofus-quests/rush/RushLiveAccountCard";
import { groupRushLiveAccounts } from "@/lib/rush-live-accounts";

export type OverlayMemberBookmark = {
  sequenceId: string | null;
  primary: string;
  secondary?: string | null;
};

export type OverlayMember = {
  /** Compte du membre (`profileId`) : regroupe principal + mules sous une seule entrée. */
  profileId?: string | null;
  name: string;
  avatar?: string;
  subtitle?: string;
  /** Ligne secondaire (alignement) séparée des repères cliquables. */
  meta?: string;
  /** Repères « Je suis ici » cliquables (Rush Live). */
  bookmarks?: OverlayMemberBookmark[];
  /** Surfaces actives (dashboard / overlay) — badge « Overlay ». */
  surfaces?: string[];
  /** Classe Dofus du personnage (icône à côté du pseudo). */
  dofusClass?: string | null;
  characterSlot?: string;
  isViewer?: boolean;
};

interface RushOverlayMembersModalProps {
  title: string;
  members: OverlayMember[];
  /**
   * Membres **réellement connectés** (présence WebSocket) — groupe affiché en premier.
   * Un membre de la base qui a un jour touché le guide n'est PAS en ligne : il reste dans
   * `members` (position connue), jamais dans ce groupe (retour user 08/10/2026 : « le badge
   * annonçait en ligne des gens qui ne l'étaient pas »).
   */
  liveMembers?: OverlayMember[];
  /** Libellé de compte (pseudo principal) pour nommer le groupe même si seule une mule est là. */
  ownerLabelByProfile?: ReadonlyMap<string, string>;
  /** Clic sur un repère : emmène à la quête dans le guide. */
  onGoToSequence?: (sequenceId: string) => void;
  onClose: () => void;
}

/**
 * Modale liste de membres (présence / « je suis ici »).
 * Même grammaire que les autres modales du rush : rayon 6 px, filets, jetons de
 * thème — l'overlay pose `.light` sur sa racine en thème clair.
 */
export function RushOverlayMembersModal({
  title,
  members,
  liveMembers = [],
  ownerLabelByProfile,
  onGoToSequence,
  onClose,
}: RushOverlayMembersModalProps) {
  // Échap ferme la modale — sur la fenêtre du document qui la PORTE : dans une fenêtre
  // Document Picture-in-Picture, le `window` de l'onglet ne reçoit aucun événement.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const win =
      rootRef.current?.ownerDocument.defaultView ??
      (typeof window === "undefined" ? null : window);
    if (!win) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, [onClose]);

  const liveAccounts = useMemo(
    () => groupRushLiveAccounts(liveMembers, { ownerLabelByProfile }),
    [liveMembers, ownerLabelByProfile]
  );
  const empty = liveAccounts.accounts.length === 0 && members.length === 0;

  return (
    <div ref={rootRef} className="absolute inset-0 z-50 flex items-center justify-center p-3">
      <button
        type="button"
        aria-label="Fermer"
        onClick={onClose}
        className="absolute inset-0 bg-black/60"
      />
      <div className="relative z-10 flex max-h-[min(70vh,22rem)] w-full max-w-[21rem] flex-col overflow-hidden rounded-[6px] border border-border-strong bg-elevated">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Users className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <h2 className="min-w-0 truncate text-[13px] font-semibold text-foreground">{title}</h2>
            <span className="shrink-0 text-[11px] font-semibold tabular-nums text-muted-foreground">
              {members.length > 0 ? members.length : liveAccounts.accounts.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="shrink-0 rounded-[4px] p-1.5 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Liste DÉFILANTE : `min-h-0` est indispensable dans un flex en hauteur bornée,
            sinon le contenu déborde au lieu de défiler — la modale était coupée dans une
            fenêtre PiP réduite (retour user 21/09/2026 : « mini modale scrollable »). */}
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {empty ? (
            <p className="py-8 text-center text-[12px] text-muted-foreground">
              Personne ici pour l'instant.
            </p>
          ) : (
            <>
              {liveAccounts.accounts.length > 0 && (
                <p className="px-1.5 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  En ligne maintenant ({liveAccounts.accounts.length})
                </p>
              )}
              {liveAccounts.accounts.map((account) => (
                <RushLiveAccountCard
                  key={account.profileId}
                  account={{
                    profileId: account.profileId,
                    ownerLabel: account.ownerLabel,
                    avatar: account.avatar,
                    isViewer: account.isViewer,
                    characters: account.characters.map((entry) => ({
                      key: entry.key,
                      name: entry.name,
                      classe: entry.member.dofusClass,
                      isMain: entry.isMain,
                      isViewer: entry.isViewer,
                      onOverlay: entry.surfaces.includes("overlay"),
                      detail: (
                        <MemberDetails
                          member={entry.member}
                          onGoToSequence={onGoToSequence}
                        />
                      ),
                    })),
                  }}
                />
              ))}
              {members.length > 0 && (
                <p className="px-1.5 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {title} ({members.length})
                </p>
              )}
              {members.map((m, i) => (
                <MemberRow key={`${m.name}-${i}`} member={m} onGoToSequence={onGoToSequence} />
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Détail d'un membre : alignement, repères cliquables, ou position en repli. */
function MemberDetails({
  member,
  onGoToSequence,
}: {
  member: OverlayMember;
  onGoToSequence?: (sequenceId: string) => void;
}) {
  return (
    <>
      {member.meta && (
        <p className="mt-0.5 break-words text-[10px] leading-snug text-muted-foreground">{member.meta}</p>
      )}
      {member.bookmarks && member.bookmarks.length > 0 ? (
        <div className="mt-0.5 space-y-0.5">
          {member.bookmarks.slice(0, 4).map((bookmark, index) => {
            const content = (
              <>
                <span className="block break-words text-[11px] leading-snug text-foreground/90">
                  {bookmark.primary}
                </span>
                {bookmark.secondary && (
                  <span className="block break-words text-[10px] leading-snug text-muted-foreground">
                    {bookmark.secondary}
                  </span>
                )}
              </>
            );
            const key = `${bookmark.sequenceId ?? "seq"}-${index}`;
            if (onGoToSequence && bookmark.sequenceId) {
              const sequenceId = bookmark.sequenceId;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onGoToSequence(sequenceId);
                  }}
                  title="Aller à cette quête dans le guide"
                  className="group block w-full rounded-[4px] p-1 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
                >
                  <span className="block underline decoration-foreground/25 underline-offset-2 group-hover:text-success group-hover:decoration-success/50">
                    {content}
                  </span>
                </button>
              );
            }
            return (
              <div key={key} className="p-1">
                {content}
              </div>
            );
          })}
          {member.bookmarks.length > 4 && (
            <p className="px-1 text-[10px] leading-snug text-muted-foreground">
              + {member.bookmarks.length - 4} autres repères
            </p>
          )}
        </div>
      ) : member.subtitle ? (
        <p className="mt-0.5 break-words text-[11px] leading-snug text-muted-foreground">{member.subtitle}</p>
      ) : null}
    </>
  );
}

/** Une ligne de membre hors ligne / repère : pastille d'état, avatar, nom, précision. */
function MemberRow({
  member,
  online = false,
  onGoToSequence,
}: {
  member: OverlayMember;
  online?: boolean;
  onGoToSequence?: (sequenceId: string) => void;
}) {
  const cls = member.dofusClass ? getClass(member.dofusClass) : null;
  return (
    <div className="flex items-center gap-2.5 rounded-[4px] border border-border bg-surface px-2.5 py-2">
      <span className="relative flex shrink-0 items-center">
        {member.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={member.avatar}
            alt={member.name}
            className="h-8 w-8 shrink-0 rounded-full object-cover"
            loading="lazy"
          />
        ) : (
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-accent/40 bg-accent/15 text-[12px] font-semibold text-accent">
            {(member.name || "?").charAt(0)}
          </span>
        )}
        {online && (
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-success"
          />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-foreground">
          {cls ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cls.icon}
              alt=""
              title={cls.name}
              className="h-3.5 w-3.5 shrink-0 object-contain"
            />
          ) : null}
          <span className="truncate">{member.name}</span>
          {member.surfaces?.includes("overlay") ? (
            <span className="shrink-0 rounded-[3px] border border-info/30 bg-info/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-info">
              Overlay
            </span>
          ) : null}
        </p>
        <MemberDetails member={member} onGoToSequence={onGoToSequence} />
      </div>
    </div>
  );
}
