# Pipeline — de la scène SVG au WebP intégré

## 1. Produire la scène
- Écrire un SVG peint (viewBox = dimensions cibles du format choisi, ex. `1200×800`, `900×900`,
  `800×400`), sans texte ni police.
- Filtres : `feTurbulence` + `feDisplacementMap` pour les bords, `feGaussianBlur` pour brume et
  lumières, grain/papier en overlay `mix-blend-mode: overlay`, vignette finale.
- Vérifier le rendu dans Chrome avant export (les filtres SVG sont rendus par le navigateur).

## 2. Rendu Playwright (format exact)
```js
import { chromium } from "playwright";
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const ctx = await b.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto("file:///chemin/scene.svg", { waitUntil: "load" });
await page.waitForTimeout(450);
await page.screenshot({ path: "scene.png" });
await b.close();
```
Pour un état vide avec transparence : `omitBackground: true` (fond transparent dans le PNG) et
vérifier que le WebP conserve l'alpha.

## 3. Conversion WebP — piège mesuré
```js
import sharp from "sharp";
await sharp("scene.png").webp({ quality: 82, effort: 5 }).toFile("public/assets/landing/scene.webp");
```
- **NE PAS** appeler `.withMetadata(false)` : mesuré le 20/12/2026, cet appel a produit un chunk
  `EXIF` dans les 7 WebP et fait échouer `scripts/check-media-metadata.mjs`.
- L'appel par défaut (sans option de métadonnées) écrit un WebP sans chunk EXIF/XMP.
- Vérifier les chunks : `node scripts/check-media-metadata.mjs` après `git add` (le script lit
  `git ls-files`). Sortie attendue : `0 métadonnée (EXIF/XMP/texte)`.

## 4. Intégration
- `public/assets/landing/<nom>.webp` (landing/pages publiques) ou
  `public/assets/illustrations/<module>/<nom>.webp` (interne).
- Composant : `next/image` avec `fill` + `sizes` (showcase) ou `width`/`height` + `aspect-ratio`
  (hero, cartes) ; `priority` uniquement sur le hero.
- Voile : pseudo-élément `::before/::after` en `var(--da-field)` + `color-mix(... transparent)`,
  **zéro hex** dans le TSX ; rayons ≤ 12 px (verrou `da-wakfu`).
- Alt : `alt=""` si décoratif ; sinon clé i18n FR/EN (`heroArtAlt` par exemple).
- Test comportement : présence du fichier (RIFF/WEBP + taille) et référence dans le composant ;
  pas de test pixel.

## 5. Checklist avant livraison
- [ ] Aucun artwork Ankama (droits) ; assets Dofus du dépôt uniquement.
- [ ] Format choisi selon le support (pas deux cadrages identiques côte à côte).
- [ ] Zone de texte calme + voile de lisibilité ; contraste vérifié en clair ET sombre.
- [ ] Dimensions / `aspect-ratio` déclarés ; `sizes` correct ; lazy hors hero.
- [ ] `node scripts/check-media-metadata.mjs` → 0 métadonnée.
- [ ] Poids dans la cible (hero 60–120 Ko, showcase 30–90 Ko, interne 10–40 Ko).
- [ ] Playwright 320/390/768/1024/1440 clair + sombre : 0 débordement, 0 erreur console.
- [ ] FR/EN OK ; plan/ROADMAP mis à jour.
