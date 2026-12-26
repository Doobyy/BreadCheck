# BreadCheck

A Path of Exile 2 stash-scanning and valuation application.

This branch is a clean MVP rebuild baseline. The previous prototype application code has intentionally been removed because its matcher, library, quantity reader, and pricing flow were not sufficiently functional to build on.

## Development

```bash
npm ci
npm run dev
```

Production build:

```bash
npm run build
npm run preview
```

## Deployment

GitHub Pages is deployed by `.github/workflows/deploy.yml` using the generated `dist/` directory. The Vite configuration uses a relative base so repository assets resolve under `/BreadCheck/`.

GitHub repository settings must use **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Product goal

Paste a PoE2 stash screenshot, identify each occupied item slot, read each stack quantity independently, aggregate matching canonical items, link those items to PoE Ninja market entries, and calculate the stash value in Divine Orbs.

See `CODEX_START_HERE.md` for the rebuild guardrails.
