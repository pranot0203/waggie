# Wiggle Room

Scroll-driven 3D storybook landing page for Wiggle Room: low-stakes, zero-judgment movement classes led by your favorite creators.

## What's in this folder

| Path | What it is |
| --- | --- |
| `wiggle-room-storybook.html` | The whole site in one file. Double-click to open it; it works offline. |
| `website/` | The same site as a normal website (`index.html` + `assets/`), ready to upload to any host. |
| `src/` | The editable source: `body.html` (text and structure), `style.css` (look and layout), `app.js` (3D scene, scroll animation, form), plus the logo outline (`logo.svg`) and the 3D word outlines (`words.json`). |
| `fonts/` | DM Serif Display and DM Sans, embedded into the single-file version (licenses included). |
| `tools/` | `build.py` turns `src/` into both versions; `words.cjs` regenerates the 3D word outlines. |
| `package.json` | The libraries needed to rebuild (three.js, GSAP, Lenis, esbuild, opentype.js, display fonts). |

## Put it online

Upload the contents of `website/` (the `index.html` file and the `assets` folder, kept side by side) to any static host: Netlify, Vercel, GitHub Pages, Cloudflare Pages, or your own server. The website version loads three.js, GSAP, Lenis and the fonts from public CDNs (jsDelivr and Google Fonts), so it is light and fast.

For a deployment that publishes only HTML files, build with `python tools/build.py --site --embed-images`. Publish `website/index.html`. This embeds the original still and animated images in the pages while keeping Firebase and the other online dependencies.

Prefer one file? `wiggle-room-storybook.html` can also be uploaded on its own (rename it `index.html`). It's heavier (about 6 MB) because the libraries, fonts and pictures are inside it.

## Edit and rebuild

Edit the files in `src/`, then rebuild.

You need Python 3 and Node.js 18 or newer. Once:

```
npm install
```

Then after each change:

```
npm run build
```

This writes `website/index.html` and `wiggle-room-storybook.html`. To rebuild only the website version (no `npm install` needed): `python3 tools/build.py --site`. On Windows, use `python` instead of `python3` if that's how Python is installed.

Common edits:

- **Text**: `src/body.html`. Each section is a `<section>` in page order: hero, the three chapters (sweaty, expert, hate), versus, statement, creators, join.
- **Prices and plans**: the three `<label class="price">` cards in `src/body.html`.
- **Pictures**: replace a file in `website/assets/` with one of the same name, or add a new file and point to it from `src/body.html`. WebP keeps the single file small.
- **Colors, type, spacing**: the variables at the top of `src/style.css`.
- **3D words** (sweaty, EXPERT, hate, VS, FUN): change the word or font in `tools/words.cjs`, run `npm run words`, copy the printed `--ratio` into that word's element in `src/body.html`, then `npm run build`.

## Waitlist

The header button goes to the pricing section. Visitors choose a price, enter their name, and submit on the homepage. Each submission creates a Firestore document with an automatic ID in `waitlist` and stores only the submitted name and selected plan.

In the `waggi-rooms` Firebase project, replace the existing waitlist block in the default database rules with the block from `firestore.rules`. Preserve rules for other collections. The waitlist rule permits public creation of valid entries only. On Render, remove any old `login.html` from the published directory when deploying this build.

For a local HTTP preview, run `python -m http.server 4174 --bind 127.0.0.1 --directory website`, then open `http://127.0.0.1:4174/`.

## Good to know

- Works in current Chrome, Safari, Firefox and Edge, on desktop and phones. If a browser can't show 3D, the page switches to a plain-type version automatically.
- Respects the system "reduce motion" setting: animations are calmer and the two versus cards show still pictures.
- Render quality steps down by itself on slower computers so scrolling stays smooth.
- Add `?flat` to the address to preview the version without 3D.

## Built with

three.js 0.180, GSAP 3.13 with ScrollTrigger, Lenis 1.3 smooth scrolling. Fonts: DM Serif Display and DM Sans for text; Bagel Fat One, Rye and Gluten for the 3D words. All fonts are under the SIL Open Font License.
