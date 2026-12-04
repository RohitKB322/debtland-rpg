# DEBTLAND

A post-AI-collapse economic strategy & debt-management RPG built in TypeScript, React, Tailwind CSS, and a Web Worker simulation engine.

## Core Mechanics Implemented

- **Weekly Turn Engine (`src/engine/`)**: Pure deterministic TypeScript engine running in a Web Worker (`500`–`3,000` individually simulated residents, `26.8 ms/week` at `3,000` NPCs).
- **Central Registry (`src/engine/registry/centralRegistry.ts`)**: Single conserved CR ledger (integer centi-CR), claim ownership, corporate share registers, and community registrations.
- **Debt & Creditor Employment Authority**: Frozen-rate interest contracts (`rateBp` immutable), negative amortization tracking, and creditor-controlled workplace placement, wage allocation, and freedom levels (`gross = allocation + permitted`).
- **Family Trees & Equal-Split Inheritance**: Separate family trees and households, split creditors across spouses/relatives, debt-free children while parents live, and equal-split debt inheritance on parent death (`Daniel Mercer` canonical fixture).
- **Sealed Debt Market & Valuation (`src/engine/valuation/`)**: Buyer-aware `valueClaim` factoring debtor reliability + buyer open workplace slots + hurdle rate, sealed weekly auctions, org-only eligibility, and automatic control transfer.
- **Community Organizations & Public Shares**: Emergent mutual-aid cooperatives (`>= 20` members + starting fund threshold), dynamic equity valuations, primary share issuance with dilution calculator, and regional goods markets.
- **Mobile-First Responsive UI (`src/ui/`)**: Fixed top bar, horizontally scrollable bottom dock, hash-based routing (GitHub Pages ready), dark/light themes, interactive SVG charts, family trees, wage-flow diagrams, SVG district map, and checksummed IndexedDB saves with `.debtland.json` export/import.

## Scripts

```bash
npm install
npm run dev      # Start Vite dev server
npm test         # Run Vitest unit, scenario & determinism tests
npm run bench    # Run 3,000-NPC 52-week performance benchmark
npm run build    # Type-check and build production bundle to dist/
```

## GitHub Pages Deployment

The app uses `base: './'` in `vite.config.ts` and hash routing (`#/home`, `#/people`, etc.) so it works cleanly on GitHub Pages without server-side rewrites.

- **Option A (`gh-pages` branch — ready immediately):** In repository **Settings → Pages**, set **Source** to **Deploy from a branch**, select **`gh-pages` / `(root)`**, and save.
- **Option B (GitHub Actions):** Create `.github/workflows/deploy.yml` in the GitHub web editor to run `npm ci && npm test && npm run build` and deploy `./dist` with `actions/deploy-pages@v4`.
