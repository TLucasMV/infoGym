# Bora Frango! (InfoGym)

Bora Frango! is a mobile-first, offline-first workout logger built with Angular 20 and
ASP.NET Core. Workouts, exercise summaries, gyms, notes, and photos are saved to IndexedDB
immediately. After Google sign-in, pending records synchronize with the self-hosted API
when the phone reconnects.

## Features

- Start and resume a workout at any configured gym
- Select an editable muscle group after choosing the gym
- Receive recommendations based on muscle regions not yet covered
- Review missed groups when a new week starts on Monday
- Record the number of sets and maximum weight for each exercise, with optional notes
- Get a suggested exercise for uncovered regions and a warning before finishing early
- Review detailed set data from older workouts
- Add session and exercise observations
- Capture or select photos while offline
- Search workout history and filter it by gym
- Browse exercises by training group, with separate equipment options and chips, or create custom exercises
- Keep older workouts and customized groups available alongside the updated catalog
- Select muscles on an interactive body map
- Mark exercised muscles green for the current day
- Install as a PWA for app-like phone use
- Browser users can dismiss the installation prompt and find Android, iOS and desktop instructions in settings
- Get a prompt when an updated PWA version is ready; save unfinished edits before reloading

The fully configurable training routine organizer and automatic daily combinations are
intentionally outside this version. The current recommendation engine already tracks
muscle regions and weekly gaps.

## Run locally

```powershell
npm install
npm start
```

Open `http://localhost:4200`. Angular service workers only run for production builds, so
to test the installed/offline shell use:

```powershell
npm run build
npx http-server .\dist\InfoGym\browser -p 4200
```

Serve it through HTTPS before installing it on an actual phone.

## Enable cross-device sync

Create a Google Cloud OAuth **Web application** client and configure:

- Authorized JavaScript origin: `https://<your-public-host>`
- Authorized redirect URI: `https://<your-public-host>/signin-google`

Set these server environment variables in Coolify:

- `Authentication__Google__ClientId`
- `Authentication__Google__ClientSecret`
- `Auth__TrustForwardedHeaders=true`
- `ConnectionStrings__Default=Data Source=/data/infogym.db`

Google client credentials are server-only. Do not put them in Angular files or commit them.
Without these variables, every local feature still works and Bora Frango! reports local device
mode.

## Data behavior

- The device database is created as `infogym-offline`.
- Every local change is recorded in a persistent sync queue.
- Unsigned users can log everything locally with no internet.
- Images are stored as blobs until they can be uploaded.
- Automatic synchronization runs when the app starts, data changes, or connectivity
  returns.
- The API stores SQLite records and image files in the persistent `/data` volume.
- Authentication uses a secure HttpOnly cookie and every sync request is scoped to its user.

## Commands

```powershell
npm start
npm run build
npm test
```

## Publish to local IIS

On the IIS machine you need:

1. A current Node.js version only on the build machine.
2. Windows Server or Windows with IIS enabled.
3. The IIS **URL Rewrite** module.
4. An IIS site or application pointing to the production folder.
5. HTTPS for installing the PWA/service worker on a phone. `localhost` is treated as
   secure, but a LAN hostname/IP normally needs a trusted HTTPS certificate.

Create and publish the production build:

```powershell
npm run build
```

Deploy the contents of `dist\InfoGym\browser` to the IIS physical path. The repository
already includes `public\web.config`; Angular copies it into that folder during the build.
It rewrites direct SPA routes such as `/workout` and `/library` back to `index.html`.

For an IIS root site, leave the Angular base as `/`. For deployment under a virtual
application such as `https://server/infogym`, build with:

```powershell
npx ng build --base-href /infogym/
```

Then adjust the rewrite destination in `web.config` to `/infogym/index.html`.

After publishing, open the site once while online so the service worker caches the app.
Offline data and photos remain in each phone browser's IndexedDB; they are not stored in
IIS. Google login still requires the server environment variables described above.

## Deploy with Coolify

Coolify can build this repository directly with the included `Dockerfile`.

1. Create a Coolify application from the `TLucasMV/infoGym` GitHub repository.
2. Select **Dockerfile** as the build pack.
3. Use the repository root as the base directory.
4. Expose container port `80` and set the domain's internal port to `80`.
5. Mount a persistent volume at `/data`.
6. Assign the desired HTTPS domain.
7. Add the Google OAuth server environment variables listed above.

The multi-stage build compiles Angular and the ASP.NET Core API into one container. The API
serves the production web files, Angular routes, SQLite-backed synchronization, and uploaded
photos.
