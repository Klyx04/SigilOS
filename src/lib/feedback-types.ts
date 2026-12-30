// Constantes partagées des feedbacks Dofus (utilisées côté client ET serveur)

export const FEEDBACK_TYPES = [
  "BUG_TECHNIQUE",
  "ERREUR_DONNEES",
  "AMELIORATION",
  "NOUVELLE_FONCTIONNALITE",
  "COQUILLE",
  "AFFICHAGE",
  "AUTRE",
] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

// Les 8 choix demandés : 7 catégories + « Autre / Question ».
// Les pictos sont des icônes Lucide (`FeedbackTypeIcon`), jamais des emoji.
export const FEEDBACK_LABELS: Record<FeedbackType, { label: string }> = {
  BUG_TECHNIQUE: { label: "Bug technique (Bouton cassé, erreur 404…)" },
  ERREUR_DONNEES: { label: "Erreur de données / quête" },
  AMELIORATION: { label: "Amélioration / Confort (QoL)" },
  NOUVELLE_FONCTIONNALITE: { label: "Nouvelle fonctionnalité (Idée d'ajout)" },
  COQUILLE: { label: "Coquille / Faute de texte" },
  AFFICHAGE: { label: "Affichage / Visuel (Souci de design)" },
  AUTRE: { label: "Autre / Question" },
};
