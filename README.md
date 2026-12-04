# InfoGym

InfoGym is a mobile-first, offline-first workout logger built with Angular 20. Workouts,
sets, gyms, exercise notes, and photos are saved to IndexedDB immediately. When Firebase
is configured and the user signs in, pending records are uploaded automatically after the
phone reconnects.

## Features

- Start and resume a workout at any configured gym
- Select an editable muscle group after choosing the gym
- Receive recommendations based on muscle regions not yet covered
- Review missed groups when a new week starts on Monday
- Log weight, repetitions, and optional RPE for multiple sets
- Add session and exercise observations
- Capture or select photos while offline
- Search workout history and filter it by gym
- Use a preloaded exercise library and create custom exercises
- Select muscles on an interactive body map
- Mark exercised muscles green for the current day
- Install as a PWA for app-like phone use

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
npx http-server .\dist\info-gym\browser -p 4200
```

Serve it through HTTPS before installing it on an actual phone.

## Enable Firebase

1. Create a Firebase project.
2. Enable **Google** in Authentication > Sign-in method.
3. Add the deployment hostname under Authentication > Settings > Authorized domains.
4. Create a Cloud Firestore database and a Cloud Storage bucket.
5. Register a web application and copy its Firebase configuration.
6. Put the values in `src/environments/environment.ts`.
7. Deploy or copy `firebase.firestore.rules` and `firebase.storage.rules` to the project.

With the fields filled, the Sync page exposes Google sign-in. Without them, every local
feature still works and InfoGym clearly reports local device mode.

## Data behavior

- The device database is created as `infogym-offline`.
- Every local change is recorded in a persistent sync queue.
- Unsigned users can log everything locally with no internet.
- Images are stored as blobs until they can be uploaded.
- Automatic synchronization runs when the app starts, data changes, or connectivity
  returns.
- Firebase Storage objects and Firestore records are restricted by user ID.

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
IIS. Cloud login still requires the Firebase configuration described above.

## Deploy with Coolify

Coolify can build this repository directly with the included `Dockerfile`.

1. Create a Coolify application from the `TLucasMV/infoGym` GitHub repository.
2. Select **Dockerfile** as the build pack.
3. Use the repository root as the base directory.
4. Expose container port `80`.
5. Assign the desired domain and enable HTTPS.

The multi-stage build compiles Angular and serves the production files with Nginx. The
Nginx configuration supports Angular client-side routes and PWA service-worker caching.
