import Image from "next/image";
import { SYLVESTRE_DOFUS_GALLERY } from "@/lib/sylvestre-guide";

/**
 * Tous les Dofus du guide en un coup d'œil : primordiaux, secondaires,
 * Argenté en objet, Veilleurs facultatifs, Sylvestre et Dofus de la Source
 * pour la suite. Assets officiels locaux.
 */
export function SylvestreDofusGallery() {
    return (
        <section id="dofus" className="syl-gallery-section" aria-labelledby="syl-gallery-title">
            <div className="da-landing-shell">
                <div className="syl-gallery-intro">
                    <div className="syl-gallery-art">
                        <Image
                            src="/assets/landing/guides-carte.webp"
                            alt=""
                            fill
                            sizes="(min-width: 1024px) 420px, 100vw"
                            className="syl-gallery-art-img"
                        />
                        <span className="syl-gallery-art-caption" aria-hidden="true">
                            Le chemin jusqu&apos;au Sylvestre
                        </span>
                    </div>
                    <div className="syl-section-head">
                        <p className="da-landing-kicker">Quels Dofus sont nécessaires ?</p>
                        <h2 id="syl-gallery-title" className="syl-section-title">
                            Ceux qu&apos;il faut obtenir — et ceux qu&apos;on peut ignorer
                        </h2>
                        <p className="syl-section-lead">
                            Six primordiaux, quelques Dofus secondaires, un Dofus Argenté requis en objet, un Dofus
                            des Veilleurs dont une seule série sert, le Sylvestre au bout du chemin et le Dofus de la
                            Source juste après : voici qui joue quel rôle.
                        </p>
                    </div>
                </div>

                <ul className="syl-gallery-grid">
                    {SYLVESTRE_DOFUS_GALLERY.map((dofus) => (
                        <li key={dofus.id} className="syl-dofus-card" data-role={dofus.role}>
                            <span className="syl-dofus-icon" aria-hidden="true">
                                <Image
                                    src={dofus.iconSrc}
                                    alt=""
                                    width={72}
                                    height={72}
                                    className="syl-dofus-img"
                                />
                            </span>
                            <div className="syl-dofus-copy">
                                <span className="syl-dofus-role">{dofus.role}</span>
                                <h3>{dofus.name}</h3>
                                <p>{dofus.note}</p>
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}
