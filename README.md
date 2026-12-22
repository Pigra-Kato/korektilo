# Korektilo

Minimalist, fast Esperanto spelling and grammar checker by **Pigra Kato** (`pigrakato.com`).

## Structure

- `packages/eo-core` — Zero-dependency TypeScript engine:
  - Statistical CLD-style Esperanto language detector with paragraph-level Bayesian prior (silently skips English / non-Esperanto text).
  - Bidirectional x-system (`cx/gx/hx/jx/sx/ux` ↔ `ĉ/ĝ/ĥ/ĵ/ŝ/ŭ`) with exact character-offset mapping.
  - Morphological Esperanto spellchecker (prefixes, roots, suffixes, endings, compounds) + diacritic-first suggestions.
  - High-precision Esperanto grammar & false-friend rules with concise pedagogical explanations.
  - Automatic upgrade to local LanguageTool (`http://localhost:8010/v2/check`) whenever the desktop app is running.
- `apps/extension` — Manifest V3 browser extension for **Chrome** and **Firefox**:
  - Shadow DOM isolated inline underlines + click-to-fix popovers on `<textarea>`, `<input>`, and `contenteditable` fields only.
  - Popup with **Aŭtomata / Ĉiam / Malŝaltita** mode toggle, **X-sistemo** toggle, **Falsaj amikoj** toggle, and live LanguageTool connection indicator.
- `packages/lt-server` — Maven + `jlink` bundler that pulls `languagetool-server` + `language-eo` (`languagetool-language-modules/eo`) and produces a minimal self-contained JRE (~45–60 MB) so end users never install Java or Docker.
- `apps/desktop` — Self-contained **Electron** app for **Windows, macOS, and Linux**:
  - System tray app keeping `http://localhost:8010/v2/check` running silently in the background.
  - Standalone editor matching `pigrakato.com`'s botanical minimalist design.
  - Global hotkey (`Ctrl+Shift+E` / `Cmd+Shift+E`) floating quick-fix popup for checking copied text in any native app.
- `.github/workflows/release.yml` — Automated builds for Windows (`.exe`), macOS (`.dmg`), Linux (`.AppImage`, `.deb`), Chrome MV3 (`.zip`), and Firefox MV3 (`.zip`).

## Quick Start

```bash
npm install
npm test
npm run build
```

### Load the Browser Extension Locally
- **Chrome / Edge / Brave:** Open `chrome://extensions`, enable *Developer mode*, click *Load unpacked*, and select `apps/extension/dist/chrome`.
- **Firefox:** Open `about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on*, and select `apps/extension/dist/firefox/manifest.json`.

### Bundle LanguageTool (`eo`) + Minimal JRE (requires JDK 17+ & Maven)
```bash
npm run prepare-bundle --workspace=packages/lt-server
npm run dist --workspace=apps/desktop
```
