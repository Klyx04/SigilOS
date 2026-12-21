"use client";

import { useId, useMemo, useState } from "react";
import { Check, ChevronsUpDown, Loader2 } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { filterMembersBySearch, type MemberSearchable } from "@/lib/member-search";
import { cn } from "@/lib/utils";

export type MemberComboboxOption = MemberSearchable & {
  id: string;
  name: string;
  image?: string | null;
  classes?: string[];
};

/**
 * Sélecteur de membre **recherchable** (combobox DA) : un déclencheur qui ressemble
 * aux champs de l'application, et un panneau flottant avec champ de recherche par
 * pseudo (insensible aux accents), liste filtrée, navigation clavier et fermeture
 * au clic extérieur. Aucun sélecteur natif : la liste suit les jetons de l'app.
 */
export function MemberCombobox({
  options,
  onSelect,
  selectedId,
  placeholder = "Choisir un membre…",
  searchPlaceholder = "Rechercher un pseudo…",
  emptyText = "Aucun membre trouvé.",
  loading = false,
  loadingText = "Chargement des membres…",
  disabled = false,
  id,
  className,
}: {
  options: MemberComboboxOption[];
  onSelect: (member: MemberComboboxOption) => void;
  selectedId?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = selectedId ? options.find((option) => option.id === selectedId) ?? null : null;
  const filtered = useMemo(() => filterMembersBySearch(options, query), [options, query]);

  return (
    <Popover
      open={open && !disabled}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-haspopup="listbox"
          disabled={disabled}
          className={cn(
            "flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 text-left text-sm font-normal text-foreground transition-colors hover:border-border-strong hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
            !selected && "text-muted-foreground",
            className
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {selected?.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={selected.image}
                alt=""
                loading="lazy"
                className="h-6 w-6 shrink-0 rounded-full object-cover"
              />
            )}
            <span className="min-w-0 truncate">
              {selected
                ? `${selected.name}${selected.detail ? ` — ${selected.detail}` : ""}`
                : placeholder}
            </span>
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-[var(--radix-popover-trigger-width)] min-w-[min(100vw-2rem,16rem)] overflow-hidden rounded-lg border border-border bg-elevated p-0 text-foreground shadow-lg backdrop-blur-none"
      >
        <Command
          shouldFilter={false}
          className="bg-transparent [&_[data-slot=command-input-wrapper]]:h-11 [&_[data-slot=command-input-wrapper]]:border-border [&_[data-slot=command-input-wrapper]]:px-3"
        >
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="h-11 text-sm text-foreground placeholder:text-muted-foreground"
          />
          <CommandList id={listId} className="max-h-64 p-1 premium-scrollbar">
            {loading ? (
              <p className="m-0 flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                {loadingText}
              </p>
            ) : filtered.length === 0 ? (
              <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
                {emptyText}
              </CommandEmpty>
            ) : (
              <CommandGroup className="p-0">
                {filtered.map((option) => {
                  const active = option.id === selectedId;
                  return (
                    <CommandItem
                      key={option.id}
                      value={option.id}
                      onSelect={() => {
                        onSelect(option);
                        setOpen(false);
                        setQuery("");
                      }}
                      className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-foreground data-[selected=true]:bg-surface data-[selected=true]:text-foreground"
                    >
                      {option.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={option.image}
                          alt=""
                          loading="lazy"
                          className="h-6 w-6 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span className="h-6 w-6 shrink-0 rounded-full border border-border bg-surface" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        {option.name}
                        {option.detail ? ` — ${option.detail}` : ""}
                      </span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
