# Local service origins

Status accepted, 2026-12-12.

Use local defaults for the web app and sign-in UI. Remove implicit external redirects.
Keep explicit deployment configuration and native application schemes. Do not change account data.

## Modules and files

```text
server/apps/
  api/src/libs/env.ts -> api/src/utils/origin.ts
  auth/src/env.ts -> auth/src/routes.ts
  auth/src/auth.ts -> auth/src/origin.ts
```

```mermaid
sequenceDiagram
  Browser->>Auth: GET /auth/sign-in
  Auth-->>Browser: Redirect to configured AUTH_UI_URL
  Browser->>API: Request with origin
  API->>API: Check local and configured origins
```

Use WEB_APP_URL for the web app. Set ADDITIONAL_TRUSTED_ORIGINS on both services for external UI origins.
Run the auth redirect, callback, origin, environment, and API checkout tests.
