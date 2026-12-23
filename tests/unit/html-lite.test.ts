import { describe, expect, it } from "vitest";
import { loadHtml } from "@/lib/html-lite";

describe("html-lite — micro-parseur de skin-actions (parse5)", () => {
  const html = `<html><head><meta property="og:image" content="//cdn/x.png"><title>Skin</title></head><body>
    <h2>Créé par <span>Auteur</span></h2>
    <div class="spec-row-sp"><span class="spec-label-sp">Peau</span><span class="hex-code-sp">#ff0000</span></div>
    <div class="item-card-sp"><span class="item-type-sp">CHAPEAU</span><span class="item-name-sp">Chapeau</span><img class="item-icon-sp" src="/i.png"></div>
    <button><p class="text-lg">Peau :</p><div :style="background-color:#112233"></div></button>
  </body></html>`;

  it("sélectionne par attribut, classe, pseudo-contenu et descendant", () => {
    const $ = loadHtml(html);
    expect($('meta[property="og:image"]').attr("content")).toBe("//cdn/x.png");
    expect($('h2:contains("par") span').first().text().trim()).toBe("Auteur");
    expect($(".spec-row-sp").first().find(".hex-code-sp").text().trim()).toBe("#ff0000");
    expect($(".item-card-sp").first().find(".item-icon-sp").attr("src")).toBe("/i.png");
    expect($("button").first().find("p.text-lg").text().trim()).toBe("Peau :");
    expect(
      $("button")
        .first()
        .find("div[style*=\"background-color\"], div[:style*=\"background-color\"]")
        .attr(":style")
    ).toBe("background-color:#112233");
  });

  it("closest / prev / next / each / first / last", () => {
    const $ = loadHtml(`<div class="a"><p>1</p><p>2</p><span class="b">x</span></div>`);
    expect($("span.b").closest("div.a").length).toBe(1);
    expect($("span.b").prev("p").text()).toBe("2");
    expect($("p").first().next("p").text()).toBe("2");
    expect($("p").last().next("span").text()).toBe("x");
    const values: string[] = [];
    $("p").each((_, el) => values.push($(el).text()));
    expect(values).toEqual(["1", "2"]);
  });
});
