import { describe, expect, it } from "vitest";
import { resolveCharacterClass } from "@/lib/rush-member-identity";

describe("resolveCharacterClass — classe d'un personnage (interne/public)", () => {
  const profile = {
    classe: "Feca",
    altPseudos: [
      { pseudo: "MuleA", classe: "cra" },
      { pseudo: "Éliotrope", classe: "Iop" },
      { pseudo: "SansClasse", classe: null },
    ],
  };

  it("principal : classe du profil, même en libellé ladder", () => {
    expect(resolveCharacterClass(profile, "PRINCIPAL")).toBe("Feca");
    expect(resolveCharacterClass(profile, null, "MonPerso")).toBe("Feca");
  });

  it("mule : retrouve la classe par pseudo (casse/accents) ou par nom public", () => {
    expect(resolveCharacterClass(profile, "mulea")).toBe("cra");
    expect(resolveCharacterClass(profile, "eliotrope")).toBe("Iop");
    // Côté public le slot est un slug `<pseudo>-<serveur>` : le nom du personnage fait foi.
    expect(resolveCharacterClass(profile, "mulea-295", "MuleA")).toBe("cra");
    expect(resolveCharacterClass(profile, "inconnue-295", "Inconnue")).toBeNull();
  });

  it("fail-closed : mule sans classe, profil absent ou altPseudos abîmé ⇒ null", () => {
    expect(resolveCharacterClass(profile, "SansClasse")).toBeNull();
    expect(resolveCharacterClass(null, "MuleA")).toBeNull();
    expect(resolveCharacterClass({ classe: null, altPseudos: "pas un tableau" }, "MuleA")).toBeNull();
    expect(resolveCharacterClass({ classe: "  ", altPseudos: null }, "PRINCIPAL")).toBeNull();
  });
});
