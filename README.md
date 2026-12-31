# Player vs Environment presents NYX's Revenge

**Play now:** <https://kcdodson.github.io/nyx-revenge/>

A one-button comic-book dodging game that runs in the browser on phones and desktop. You are a masked cockroach collecting money bags while NYX, the boss overhead, tracks you and changes expressions. Dodge NYX's fists and lightning, collect as many money bags as you can, and survive as long as possible.

## Comic intro

An eight-panel comic intro plays automatically on a player's first visit. The browser remembers when the intro has been finished or skipped, so returning players go straight to the title screen.

- Tap or click the comic or the button below it to advance. On desktop, press **Space**, **W**, **Up Arrow**, **Right Arrow**, or **Enter**.
- Use **Skip** or press **Escape** to go to the title screen.
- Use **Watch Intro** on the title screen to replay it at any time.

## Controls

- **Phone or tablet:** tap the arena or the large button below it to start, then tap again to flip direction and dash.
- **Desktop:** press **Space**, **W**, or **Up Arrow**, or click the arena or the button below it.
- **Sound:** use the sound button or press **M** to mute or unmute.

The game includes synthesized sound effects and a simulated Ad & Pacing Director with 5-second dummy ads, including an optional ad revive. No real ads are shown. Best scores and director stats are saved only in the player's browser.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```bash
git clone https://github.com/kcdodson/nyx-revenge.git
cd nyx-revenge
npm ci
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

The production build is written to `dist/`. Vite uses `base: "./"`, so the game works when hosted under a subpath such as GitHub Pages.

## Deployment

The workflow in `.github/workflows/deploy.yml` builds and deploys the game to GitHub Pages whenever `main` is pushed. In the repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**.

## Project layout

```text
index.html                   Page shell with mobile viewport settings
src/main.tsx                 React entry
src/App.tsx                  Game rendering, gameplay, audio, and ad director
src/index.css                Responsive layouts for phones and desktop
public/assets/               Compressed WebP game art and intro panels
.github/workflows/deploy.yml GitHub Pages deployment
```
