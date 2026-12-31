# Player vs Environment presents NYX's Revenge

**Play now (password required):** <https://kcdodson.github.io/nyx-revenge/>

A one-button comic-book dodging game that runs in the browser on phones and desktop. You are a masked cockroach collecting money bags while NYX, the boss overhead, tracks you and changes expressions. Dodge NYX's fists and lightning, collect as many money bags as you can, and survive as long as possible.

The live site is password-protected. Enter the password provided by the game's owner to play. The deployed game, including all of its art and intro panels, is encrypted with AES-256-GCM using a key derived from that password with PBKDF2. It is decrypted only in the tester's browser after they enter the correct password.

"Remember me on this device" is enabled by default and keeps the device unlocked for 30 days by saving the derived key, not the password. This repository remains public, so its source code and art are still visible here.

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

The development server (`npm run dev`) runs the game unencrypted for local development.

```bash
npm run build
npm run preview
```

`npm run build` creates an unencrypted local production build in `dist/`. Do not deploy that output publicly.

```bash
npm run build:protected
npm run preview
```

`npm run build:protected` bundles all JavaScript, CSS, and game art into one HTML file without source maps and encrypts it. It requires the `NYX_TESTER_PASSWORD` environment variable and fails if that variable is missing. Its `dist/` output contains only the encrypted `index.html` password screen and the two site icons.

## Deployment

The workflow in `.github/workflows/deploy.yml` builds, encrypts, and deploys the game to GitHub Pages whenever `main` is pushed. It reads the password from the repository's `NYX_TESTER_PASSWORD` Actions secret. In the repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**.

### Change the password

1. Update the repository's Actions secret named `NYX_TESTER_PASSWORD` under **Settings → Secrets and variables → Actions**, or run the following command and enter the new password at the prompt:

   ```bash
   gh secret set NYX_TESTER_PASSWORD -R kcdodson/nyx-revenge
   ```

2. Rerun the **Deploy to GitHub Pages** workflow from the **Actions** tab, or push to `main`.

Once the new deployment finishes, testers, including those with a remembered login, must enter the new password.

## Project layout

```text
index.html                   Page shell with mobile viewport settings
src/main.tsx                 React entry
src/App.tsx                  Game rendering, gameplay, audio, and ad director
src/index.css                Responsive layouts for phones and desktop
public/assets/               Compressed WebP game art and intro panels
scripts/                     Protected build and password screen
.github/workflows/deploy.yml GitHub Pages deployment
```
