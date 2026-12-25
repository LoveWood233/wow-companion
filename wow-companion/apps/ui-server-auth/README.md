# wow-companion Server Auth UI

Auth UI for the hosted wow-companion server. It is a Vue/Vite app deployed separately from `server/apps/api` and used for Better Auth sign-in, email verification, password reset, profile, and Electron OIDC callback relay flows.

## Use When

- Building user-facing auth pages backed by server `/api/auth/*` endpoints.
- Updating login, sign-up, verification, reset-password, account profile, or Electron auth relay UX.
- Deploying the auth surface to Cloudflare Workers Static Assets.

## Do Not Use When

- Building the main stage app sign-in callback pages that consume OIDC tokens.
- Adding admin-only operational pages. Those belong in the standalone `proj-wow-companion` admin repository.

## Commands

```sh
pnpm -F @wow-companion/ui-server-auth dev
pnpm -F @wow-companion/ui-server-auth typecheck
pnpm -F @wow-companion/ui-server-auth build
```

## Deployment

`pnpm -F @wow-companion/ui-server-auth build` writes to `apps/ui-server-auth/dist`. Vue Router owns `/ui/*`, while Vite assets are served from root `/assets-v2/*` so Cloudflare Pages can serve static files without rewriting nested asset paths. The versioned namespace moves existing clients away from previously poisoned `/assets/*` browser cache entries. Both namespaces use `Cache-Control: public, no-cache`, allowing browsers to retain files only when Pages revalidates them. `public/_redirects` scopes the SPA rewrite to `/ui/*`, and the top-level `public/404.html` keeps missing assets and other unknown paths as HTTP 404 responses.

Run the sign-in UI on port 5174 with `pnpm -F @wow-companion/ui-server-auth dev --port 5174`.
Use the local settings from `.env.example`.
The Auth service defaults to `http://localhost:5174/ui`.
For deployment, set AUTH_UI_URL, VITE_SERVER_URL, VITE_WEB_APP_URL and WEB_APP_URL.
Add your UI origins to ADDITIONAL_TRUSTED_ORIGINS on Auth and API.
