"use client";

import { cn } from "@/lib/utils";
import { sanitizeHtml } from "@/lib/security";

interface ChangelogContentProps {
    content: string;
    className?: string;
}

/**
 * Rendu du contenu d'une release SigilOS (HTML produit par l'éditeur Tiptap du God panel).
 *
 * Variante LÉGÈRE et cohérente pour la modale utilisateur (et l'aperçu God) :
 * - typographie sobre, adaptée à une modale `max-w-2xl` (pas de glow / dégradés lourds),
 * - Aucun conflit de classes prose (DocContent « default » est pensé pour les pages docs
 *   pleine largeur et casse son rendu en modale quand on tente de l'overrider),
 * - tableaux scrollables, code scrollable, images bornées, callouts discrets.
 */
export function ChangelogContent({ content, className }: ChangelogContentProps) {
    if (!content) return null;

    // 🔒 SECURITY : sanitisation HTML centralisée (anti-XSS) — même politique que DocContent.
    const sanitized = sanitizeHtml(content) || "";

    return (
        <div
            className={cn(
                "da-changelog-content prose max-w-none min-w-0 break-words",
                // Headings
                "prose-headings:mb-3 prose-headings:mt-6 prose-headings:font-bold prose-headings:tracking-tight",
                "prose-h1:mb-4 prose-h1:text-xl prose-h1:text-foreground",
                "prose-h2:border-b prose-h2:border-border prose-h2:pb-2 prose-h2:text-lg prose-h2:text-foreground",
                "prose-h3:text-base prose-h3:text-foreground",
                // Texte
                "prose-p:mb-4 prose-p:text-sm prose-p:leading-relaxed prose-p:text-foreground",
                "prose-strong:font-semibold prose-strong:text-foreground",
                // Listes
                "prose-ul:ml-4 prose-ul:list-disc prose-li:my-1 prose-li:text-sm prose-li:text-foreground",
                "prose-ol:ml-4 prose-ol:list-decimal",
                // Liens
                "prose-a:font-semibold prose-a:text-primary hover:prose-a:underline",
                // Code
                "prose-code:rounded prose-code:bg-elevated prose-code:px-1.5 prose-code:py-0.5 prose-code:font-mono prose-code:text-xs prose-code:text-foreground",
                "prose-pre:overflow-x-auto prose-pre:rounded-lg prose-pre:border prose-pre:border-border prose-pre:bg-surface prose-pre:p-4 prose-pre:text-xs",
                // Citations / séparateurs
                "prose-blockquote:border-l-2 prose-blockquote:border-border prose-blockquote:pl-4 prose-blockquote:text-muted-foreground",
                "prose-hr:my-4 prose-hr:border-border",
                // Callouts : sobre (sans flou ni ombre géante)
                "[&_.callout]:my-4 [&_.callout]:rounded-lg [&_.callout]:border [&_.callout]:border-border [&_.callout]:bg-surface [&_.callout]:p-4",
                "[&_.callout\\ strong]:text-caption [&_.callout\\ strong]:font-semibold [&_.callout\\ strong]:text-foreground",
                // Images / figures
                "[&_img]:mx-auto [&_img]:my-3 [&_img]:h-auto [&_img]:max-h-[380px] [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-border [&_img]:object-contain",
                "[&_figure]:my-4 [&_figure]:flex [&_figure]:flex-col [&_figure]:items-center",
                // Tableaux : scroll horizontal dans la modale (ne déborde plus)
                "[&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_table]:text-xs",
                "[&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1.5 [&_th]:font-semibold [&_th]:text-foreground",
                "[&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-foreground",
                className
            )}
            // nosemgrep
            dangerouslySetInnerHTML={{ __html: sanitized }}
        />
    );
}
