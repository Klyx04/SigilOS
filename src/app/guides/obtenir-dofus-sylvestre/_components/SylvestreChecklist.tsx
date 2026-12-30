"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ShieldCheck } from "lucide-react";
import {
    SYLVESTRE_CHECKLIST,
    type SylvestreChecklistGroup,
} from "@/lib/sylvestre-guide";

const STORAGE_KEY = "sylvestre-guide-checklist-v1";
const GROUPS: readonly SylvestreChecklistGroup[] = [
    "Compte & stuff",
    "Métiers & objets",
    "Donjons",
    "Confort",
];

function readStoredChecklist(): Set<string> {
    if (typeof window === "undefined") return new Set();
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return new Set();
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return new Set();
        const known = new Set(SYLVESTRE_CHECKLIST.map((item) => item.id));
        return new Set(parsed.filter((entry): entry is string => typeof entry === "string" && known.has(entry)));
    } catch {
        return new Set();
    }
}

function persistChecklist(ids: ReadonlySet<string>) {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
    } catch {
        // Stockage indisponible : l'état reste en mémoire.
    }
}

export function SylvestreChecklist() {
    const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());

    useEffect(() => {
        setCheckedIds(readStoredChecklist());
    }, []);

    const total = SYLVESTRE_CHECKLIST.length;
    const done = checkedIds.size;
    const percent = total === 0 ? 0 : Math.round((done / total) * 100);
    const allDone = total > 0 && done === total;

    const grouped = useMemo(
        () =>
            GROUPS.map((group) => ({
                group,
                items: SYLVESTRE_CHECKLIST.filter((item) => item.group === group),
            })),
        [],
    );

    function toggle(id: string) {
        setCheckedIds((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            persistChecklist(next);
            return next;
        });
    }

    return (
        <section id="avant-de-partir" className="syl-check-section" aria-labelledby="syl-check-title">
            <div className="da-landing-shell">
                <div className="syl-section-head syl-section-head--split">
                    <div>
                        <p className="da-landing-kicker">Avant de partir</p>
                        <h2 id="syl-check-title" className="syl-section-title">
                            La checklist des 12 essentiels
                        </h2>
                        <p className="syl-section-lead">
                            Coche ce qui est déjà prêt : rien n&apos;est bloquant, mais ces préparatifs évitent les
                            allers-retours et les quêtes lancées trop tôt.
                        </p>
                    </div>
                    <div className="syl-check-score" aria-live="polite">
                        <span className="syl-check-count">
                            {done}
                            <small>/{total}</small>
                        </span>
                        <span className="syl-check-score-label">prêts pour le départ</span>
                        <div
                            className="syl-bar"
                            role="progressbar"
                            aria-label="Points de la checklist cochés"
                            aria-valuemin={0}
                            aria-valuemax={total}
                            aria-valuenow={done}
                        >
                            <span style={{ width: `${percent}%` }} />
                        </div>
                    </div>
                </div>

                <div className="syl-check-groups">
                    {grouped.map(({ group, items }) => (
                        <section key={group} className="syl-check-group" aria-label={group}>
                            <h3 className="syl-check-group-title">{group}</h3>
                            <ul className="syl-check-list">
                                {items.map((item) => {
                                    const checked = checkedIds.has(item.id);
                                    return (
                                        <li key={item.id}>
                                            <label className="syl-check-item" data-done={checked}>
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggle(item.id)}
                                                />
                                                <span className="syl-check-box" aria-hidden="true">
                                                    {checked ? <Check className="h-3.5 w-3.5" /> : null}
                                                </span>
                                                <span className="syl-check-text">{item.label}</span>
                                            </label>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))}
                </div>

                {allDone && (
                    <div className="syl-check-ready" role="status">
                        <span className="syl-check-ready-seal" aria-hidden="true">
                            <ShieldCheck className="h-5 w-5" />
                        </span>
                        <div>
                            <strong>Sac prêt, feuille de route en main.</strong>
                            <p>
                                Tu peux attaquer le chapitre I sereinement — la suite se déroule dans l&apos;ordre de la
                                carte.
                            </p>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
