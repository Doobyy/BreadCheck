# BreadCheck

PoE2 loot snip and Div/hr tracker. It is a Vite static app and deploys to GitHub Pages through the included workflow.

## Local development

```bash
npm install
npm run dev
```

Do not open the source `index.html` directly from the file system: JSX imports require Vite. For a production preview, run `npm run build` and serve the `dist` folder with a static server.

## GitHub Pages

Push to `main`, then enable **Settings → Pages → GitHub Actions** once. The workflow builds `dist` with the relative `./` base required for repository pages.
