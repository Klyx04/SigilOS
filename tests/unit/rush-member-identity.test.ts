import { describe, expect, it } from "vitest";
import { resolveCharacterClass, resolveCharacterIdentity } from "@/lib/rush-member-identity";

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

  it("public : un slug non déclaré dans altPseudos est le personnage principal (classe du profil)", () => {
    const mainSlug = resolveCharacterIdentity(profile, "wylan-295", "Wylan", {
      unknownSlotIsPrincipal: true,
    });
    expect(mainSlug).toEqual({ isMule: false, classe: "Feca", muleOf: null });
    // Sans l'option (interne), un slot non déclaré reste une mule sans classe.
    expect(resolveCharacterIdentity(profile, "wylan-295", "Wylan").isMule).toBe(true);
    const muleSlug = resolveCharacterIdentity(profile, "mulea-295", "MuleA", {
      unknownSlotIsPrincipal: true,
    });
    expect(muleSlug).toEqual({ isMule: true, classe: "cra", muleOf: null });
  });
});
