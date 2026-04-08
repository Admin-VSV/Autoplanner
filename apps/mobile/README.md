# Mobile App Entry

This folder is the canonical mobile app entrypoint for branch compatibility.

- `App.tsx` and `index.ts` delegate to the root app entry.
- Run from here with `npm start` or from repo root with `npm run mobile:start`.

This keeps one mobile implementation while supporting both layouts:

- legacy root-app layout (`App.tsx` at repo root)
- monorepo-style `apps/mobile` layout
