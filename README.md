# Bora Frango!

Bora Frango! is a mobile-first, offline-first workout logger built with Angular 20 and
ASP.NET Core. Workouts, exercise summaries, gyms, notes, and photos are saved to IndexedDB
immediately. After Google sign-in, pending records synchronize with the self-hosted API
when the phone reconnects.

## Features

- Select an exercise catalog when starting a workout; gym names are catalog labels
- Resume workouts using the selected catalog; legacy gym records remain in workout history
- Start with the highest-priority catalog by default, or switch catalogs for the session
- Cancel an active workout after confirmation; it and its photos are removed rather than added to history
- Select an editable muscle group after choosing the catalog
- Browse workout exercises by group and region, with available images
- Prioritize untrained required groups, then uncovered required regions, then optional exercises
- Record the number of sets and maximum weight for each exercise, with optional notes
- Get a suggested exercise for uncovered regions and a warning before finishing early
- Group active-workout exercises in collapsible sections; add or create exercises for a specific group and see previous load and personal record
- Review detailed set data from older workouts
- Newly added workout exercises retain a snapshot of their details for history and recommendations
- Create and edit local catalogs, import exercises from the Excel template, and add an image to an exercise
- In an exercise's editor, mark it optional for the catalog; it remains a suggestion without causing missing-region penalties
- Search free exercise animations and ExerciseDB GIFs when creating exercises
- Use the Frango Essencial starter catalog with ten training groups and exercise variants
- Editing Frango Essencial requires sign-in and creates or reuses a personal copy at priority one; the original stays unchanged
- Owned catalogs, including existing catalogs, are published automatically after account synchronization;
  they are discoverable by signed-in users and can be shared by link with read-only updates
- If a catalog is unpublished by an older client, its followers lose the associated catalog and workout history
- View the weekly workout streak in the top bar, using Monday–Sunday weeks in Brasília time
- Home hides weekly focus until a session is logged for the current Brasília week, then shows all remaining required regions by group
- See an estimated weekly lifted load on Home: ten reps per completed set, using each exercise's recorded maximum weight (or each completed set's weight in older workouts); weeks follow the device's local time
- Add session and exercise observations
- Capture or select photos while offline
- Search workout history and filter it by catalog; cardio sessions retain their activity duration
- Browse exercises by training group, with separate equipment options and chips, or create custom exercises
- Keep older workouts and customized groups available alongside the updated catalog
- Select muscles on an interactive body map
- Mark exercised muscles green for the current day
- Install as a PWA for app-like phone use
- Browser users can dismiss the installation prompt and find Android, iOS and desktop instructions in settings
- Choose dark or light mode and one of six palettes in Account; appearance is saved on the current device
- See synchronization status in the top-bar Wi-Fi icon and loading status while opening pages or processing data
- The PWA checks for updates on launch and return, reloads when no workout or editor is open, and briefly confirms the update
- Share a completed workout from History by link with signed-in users; its start date and time, exercise names, sets and weights are included, but notes and photos are not
- Open a shared workout to start an independent copy with the original start time; older links without it use their completion time. The link owner can disable the link without affecting copies already started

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
npx http-server .\dist\bora-frango\browser -p 4200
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
- Existing database names, authentication identifiers, and sync headers retain their legacy names
  for compatibility with installed clients and deployed data.
- Frango Essencial is added once per device alongside existing catalogs; later edits are
  not replaced when the app restarts.
- Every local change is recorded in a persistent sync queue.
- Unsigned users can log everything locally with no internet.
- Images are stored as blobs until they can be uploaded.
- Automatic synchronization runs when the app starts, data changes, or connectivity
  returns, and retries temporary failures with increasing delays. Conflicts wait for review.
- The API stores SQLite records and image files in the persistent `/data` volume.
- Authentication uses a secure HttpOnly cookie and every sync request is scoped to its user.
- The Social tab is hidden; existing social data is retained.
- Catalog contents require sign-in. Followed catalogs are read-only and refresh during
  synchronization. Unpublishing permanently deletes followers' associated synced workouts;
  devices remove their local copies and pending workout changes when they reconnect. The
  owner's own workouts and unrelated workouts are unaffected. Previously saved workout photos
  are retained separately. Publication updates are checked against synchronized
  catalog, exercise, and group records to avoid sending stale changes to followers.
- Spreadsheet imports accept up to 500 exercises and 5 MB compressed, with at most
  20 MB of expanded data and 10 MB per archive entry. The importer validates and
  rebuilds the archive before reading it. Spreadsheet group and region labels are
  preserved; matching editable groups are reused, and other groups are created when
  the catalog is saved. Exercises without an unambiguous exact-name muscle reference
  remain unclassified and are excluded from muscle statistics until classified in
  the library. Update all clients and the server before syncing or sharing these
  exercises, since older versions do not recognize the unclassified movement.
- Active strength workouts show exercise sections by group. Adding an exercise
  collapses the previous entry; each entry can be reopened for editing.
- Animation search suggests English terms from a built-in Brazilian Portuguese exercise dictionary.
  Unrecognized names are left unchanged and the search can always be edited. The default
  free source, [Open Exercise Figures](https://github.com/AbanoubAmir/open-exercise-figures),
  provides simplified CC0 animations. Its search index is bundled; previews are downloaded
  from GitHub by exercise ID. Local matches appear automatically; submitting a search also sends
  the term to ExerciseDB and adds its matches. Results are filtered and ranked locally using known
  equipment and movement details. If no relevant online results are found, one broader search may
  be made; review the results carefully before choosing one. A selected animation (up to 1 MB) is saved with the exercise for offline use,
  synchronization, and catalog sharing. Catalog publications are limited to 8 MB total.
  The server limits searches to 30 and GIF requests to 120 per minute per instance and
  respects upstream `Retry-After` (or waits one minute if absent) without automatic retries. These limits do not guarantee
  compliance with AscendAPI's undisclosed quotas across multiple server instances.
  GIFs are credited to [AscendAPI](https://ascendapi.com). The free service is restricted
  to non-commercial, non-SaaS use; persistent storage and sharing require separate
  permission. See the [API terms](https://oss.exercisedb.dev/docs) and
  [caching policy](https://docs.ascendapi.com/guides/caching).
- Frango Essencial bundles 47 visually reviewed ExerciseDB GIFs and one CC0 Open Exercise
  Figures animation (bodyweight calf raises on a step), available offline without searches.
  The machine hip thrust remains without an image: neither source offered a verified
  equipment match. ExerciseDB downloads and offline distribution were separately authorized
  for this personal-use project; this is not a general redistribution license.
  Provider IDs are recorded in the generated animation module. The complete starter
  publication stays below the 8 MB limit. Existing unchanged exercises receive images once;
  recognized previous bundled animations can upgrade to GIFs. Custom images, explicit image
  removals, modified exercises and pending edits are left alone. Updates use exercise revision
  checks and preserve workout snapshots.
- Frango Essencial uses the updated spreadsheet's 11 groups. Existing unchanged arm and leg
  assignments migrate to the more specific groups while keeping exercise IDs, images, and
  old workout snapshots; customized group assignments are preserved. The change waits for
  an active Frango Essencial workout using the old groups to finish. Old group records remain
  available for past workouts, and sync stops rather than overwriting a changed destination group.
- Exercise edits use revision checks. Conflicting edits and older pending changes without a
  known prior version stop synchronization rather than silently overwrite workout history.
  Settings offers to preserve the account version and save the device version as another
  exercise. Catalog edits also use revision checks; settings can preserve a conflicting
  device catalog as an independent copy alongside the account version. If publication
  metadata differs, synchronization stops without changing either version. Update older
  clients before synchronizing exercises or catalogs. Values already lost before snapshots were
  introduced cannot be reconstructed.

## Commands

```powershell
npm start
npm run build
npm test
dotnet build .\api\BoraFrango.Api.csproj
node --test .\api\tests\social.test.mjs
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

Deploy the contents of `dist\bora-frango\browser` to the IIS physical path. The repository
already includes `public\web.config`; Angular copies it into that folder during the build.
It rewrites direct SPA routes such as `/workout` and `/library` back to `index.html`.

For an IIS root site, leave the Angular base as `/`. For deployment under a virtual
application such as `https://server/bora-frango`, build with:

```powershell
npx ng build --base-href /bora-frango/
```

Then adjust the rewrite destination in `web.config` to `/bora-frango/index.html`.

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
