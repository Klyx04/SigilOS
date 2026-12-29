import { cn } from "@/lib/utils";

/**
 * Sol isométrique peint sous un sprite de personnage (façon Dofusbook / DofusDB).
 *
 * Dalle de terre/pierre en perspective, texture Gouache (`lavis.webp` + `aplat.png`)
 * et ombres portées. 100 % jetons `--da-*` (styles dans `da-wakfu.css`) : les six
 * combinaisons bloc × clair/sombre suivent sans couleur en dur.
 *
 * Se place dans un `.da-sprite-figure` (hauteur = celle du sprite) qui l'ancre au
 * niveau des pieds ; la largeur se règle par `--da-ground-w` sur la figure.
 */
export function SpriteGround({ className }: { className?: string }) {
    return (
        <span aria-hidden="true" className={cn("da-sprite-ground", className)}>
            <span className="da-sprite-ground-edge" />
            <span className="da-sprite-ground-top">
                <span className="da-sprite-ground-grain" />
            </span>
        </span>
    );
}
