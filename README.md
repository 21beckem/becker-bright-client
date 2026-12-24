# jellyfin-tv
- `packages/jellyfin-core`: platform-independent API, validation and state (step 1: server setup, Quick Connect)
- `apps/web`, `apps/roku`: to come

`npm install && npm test`

## Rules for the core
- No DOM or Node APIs. `tsconfig.json` enforces this (ES2020 library only).
- Everything platform-specific is passed in through `src/platform.ts`.
- Server and stored data reach the app only through a validator.

## Using it
    const jellyfin = createJellyfinCore(platform);
    jellyfin.subscribe(state => render(state));
    await jellyfin.restoreSession();
    await jellyfin.connectToServer('https://media.example.com');
    const attempt = await jellyfin.startQuickConnect();   // show attempt.code
    const user = await attempt.approval;                  // attempt.cancel() to stop

A server address typed without a scheme is treated as https. Type http:// explicitly for a local server.

## Web app
`npm run dev -w @jellyfin-tv/web`, then open the printed address.
