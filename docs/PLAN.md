# PokeCollector iOS App — Build Plan

A personal iOS client for the PokeCollector Home Assistant addon. Built with
**Expo (React Native)** on Windows, compiled on a **GitHub Actions macOS
runner**, and installed with **AltStore/AltServer** using a free Apple ID.

This is the second revision. The first assumed the addon had its own API and
MCP code to refactor. It does not, and most of its Phase 0 has gone as a result.
[`DECISIONS.md`](DECISIONS.md) records what changed and why.

> **For Claude Code:** Read this whole file before starting. Work phase by phase
> and tick checkboxes as you go. Where this plan conflicts with the upstream
> code or the OpenAPI spec in `openapi/`, the code wins; note the difference in
> `docs/DECISIONS.md`. Ask before changing the addon, the MCP addon, or the
> Cloudflare configuration.

---

## 1. Goals and non-goals

**Goal:** a clean, fast, easy-to-use app for the core PokeCollector features:

- View and edit the collection (add/remove cards, quantity, variant, condition)
- Browse and search the card catalogue, and view card details and prices
- Set checklists (owned/missing)
- Binders and wishlist (view, basic edits)
- Scan a card with the camera, confirm the match, and add it to the collection
- Switch between several PokeCollector accounts on the same server, such as a
  household's collections (§7.4)

**Non-goals (for now):** push notifications, widgets, Siri/App Intents, App
Store release, account administration, Android. Decks, trades and sealed
products can come later.

**Constraints:**

- No Mac. Development happens on a Windows PC, and iOS builds happen in CI.
- No paid Apple Developer account. A free Apple ID means apps expire after 7
  days (AltServer refreshes them), at most 3 sideloaded apps including AltStore
  itself, at most 10 App IDs registered per 7 days, and no push notifications.
- **No changes to upstream PokeCollector.** The addon runs
  [Git-Romer/pokecollector](https://github.com/Git-Romer/pokecollector)
  unmodified and Renovate keeps it current. Anything the app needs that the API
  lacks is an upstream PR, never a patch in the addon.
- Personal use only.

---

## 2. Architecture

```
iPhone app (Expo / React Native)
   │  HTTPS
   │    CF-Access-Client-Id / CF-Access-Client-Secret   ← Cloudflare service token
   │    Authorization: Bearer <PokeCollector JWT>       ← from POST /api/auth/login
   ▼
Cloudflare Access — the existing `pokecollector` application
   │  policy 1: Known Emails (browsers, via Auth0)
   │  policy 2: Service Auth, this app's service token only   ← NEW
   ▼
cloudflared tunnel → <hash>-pokecollector:80 (nginx in the addon)
   ▼
PokeCollector backend, upstream, unmodified: /api/*
   (the MCP addon is a separate client of the same API; untouched)

Card images: TCGdex CDN directly (the URLs the API returns); /api/images/* only
for custom cards that have no TCGdex image.
```

### 2.0 Two addresses: primary and fallback

The same server is usually reachable two ways: a LAN-only name at home
(through a reverse proxy such as Nginx Proxy Manager, no Access in front) and
the public hostname behind Cloudflare. The app takes a **primary** address,
tried first, and an optional **fallback**, both entered on the phone. Nothing
about either is in the code or config; the repository is public.

- The first request probes `GET /api/auth/mode` on the primary, allowing it
  3 s (a LAN name away from home often resolves to a private address that
  hangs rather than refusing). If it answers correctly the primary is used;
  otherwise the fallback is probed. If neither works, the error from whichever
  address actually answered is shown, so a rejected service token is not
  misreported as "unreachable".
- The choice is remembered until the network changes (NetInfo: connection
  type or IP address), or the app returns to the foreground while on the
  fallback, which is when arriving home should switch back. Re-probing is lazy:
  the next request does it.
- If the current address stops answering mid-session, the route is dropped and
  re-probed, and a GET is retried once on the new route. Writes are not
  retried: the request may have landed before the connection failed.
- The Access headers go to both addresses; a proxy without Access ignores them.
  One JWT serves both, since it is the same backend. Each path has its own
  rate-limit budget, which is a small bonus at home.
- The connection test checks each address separately. One that does not answer
  from the current network is accepted, with a note, as long as the other
  passes; one that answers wrongly is an error.

### 2.1 What the upstream API gives us, and what it does not

The spec for the pinned version is in `openapi/pokecollector-<version>.json`,
exported from the backend's FastAPI app (see `scripts/export-openapi.sh`).
Types are generated from it; see §8.

| Need                   | Upstream endpoint                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in                | `POST /api/auth/login` (form: `username`, `password`) → `{ access_token, user }`, a 7-day JWT                                                            |
| Who am I               | `GET /api/auth/me`                                                                                                                                       |
| Server check, no login | `GET /api/auth/mode` → `{ multi_user, locked }`                                                                                                          |
| Summary                | `GET /api/dashboard/`, `GET /api/collection/stats/summary`                                                                                               |
| Catalogue              | `GET /api/cards/search?q=&set_id=&number=&rarity=&page=&page_size=`, `GET /api/cards/{id}`, `GET /api/cards/{id}/price-history`                          |
| Sets                   | `GET /api/sets/`, `GET /api/sets/{set_id}/checklist`                                                                                                     |
| Collection             | `GET /api/collection/` (the whole collection, unpaginated), `POST /api/collection/`, `PUT /api/collection/{item_id}`, `DELETE /api/collection/{item_id}` |
| Binders                | `GET /api/binders/`, `GET /api/binders/{id}/cards`, `POST /api/binders/{id}/cards`, `DELETE /api/binders/{id}/entries/{entry_id}`                        |
| Wishlist               | `GET /api/wishlist/`, `POST /api/wishlist/`, `PUT /api/wishlist/{item_id}`, `DELETE /api/wishlist/{item_id}`                                             |
| Scan                   | `POST /api/cards/recognize/jobs` (multipart `files`) → poll `GET /api/cards/recognize/jobs/{job_id}` → `POST .../items/{item_id}/resolve-and-add`        |

Differences from the first plan, all forced by the API:

- **No device tokens.** Login is username and password only. The app keeps
  both in the Keychain and logs in again when the JWT is rejected, exactly as
  `pokecollector-mcp`'s client does.
- **No cursor pagination.** Search is `page`/`page_size`. The collection
  arrives in one response, which suits a persisted cache and client-side
  filtering and sorting.
- **Binders have no slots or pages.** A binder is a list of cards (with
  `required_quantity` and optionally a linked collection item). The binder
  screen is a card grid with owned/missing state, not a physical page layout.
- **Recognition is an LLM vision call** (Gemini or an OpenAI-compatible model,
  configured in PokeCollector's scanner settings), not a perceptual hash. It is
  already built and logs ground truth when a scan is confirmed.

### 2.2 Limits the app must live within

| Limit                                         | Where                | Consequence for the app                                                                                                                                                                                                                                                                                    |
| --------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 60 requests/minute per client IP and URL path | backend (slowapi)    | Everything through the tunnel shares **one** IP, and so one budget per path (enforced since 1.66.8), with any browser using the external name. Keep requests few: long `staleTime`, persisted cache, no speculative prefetch, images from TCGdex. On 429, back off with `Retry-After` and say so in the UI |
| 5 login attempts/minute per IP                | backend              | Same sharing. Only one re-login may be in flight at a time; never retry a 401 from the login itself                                                                                                                                                                                                        |
| ~100 s response timeout                       | Cloudflare           | Synchronous `/api/cards/recognize` can run far longer (upstream allows 1000 s). Use the job endpoints and poll                                                                                                                                                                                             |
| 100 MB request body                           | Cloudflare free plan | Irrelevant for single photos; a 50-photo batch of cropped JPEGs is about 15 MB                                                                                                                                                                                                                             |
| 7-day JWT                                     | backend              | Re-login on 401, transparently                                                                                                                                                                                                                                                                             |

### 2.3 How failures look on the wire

Upstream errors are FastAPI's `{ "detail": ... }` with a status code.
Cloudflare Access errors are **not**: a missing, wrong or expired service token
gets a `302` to `<team>.cloudflareaccess.com` or an HTML `403`. `fetch`
follows redirects by default, so without care an expired token looks like a
`200` HTML login page. The client sends `redirect: 'manual'`, requires
`application/json` on every response, and maps anything else to an
`AccessError` with "the Cloudflare service token was rejected or has expired".

---

## 3. Tech stack

| Concern          | Choice                                                                | Notes                                                                                           |
| ---------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Framework        | Expo SDK 57, TypeScript strict                                        | `expo-dev-client` for the custom dev build                                                      |
| Navigation       | `expo-router`                                                         | Tab layout                                                                                      |
| Server state     | TanStack Query v5                                                     | Cache persisted with `@tanstack/query-async-storage-persister`, so last-seen data works offline |
| API types        | `openapi-typescript` over the committed spec                          | Generated, never hand-written                                                                   |
| Validation       | `zod` at the boundary                                                 | For the fields the app relies on; the spec is the fuller description                            |
| Lists            | `@shopify/flash-list`                                                 | Big card grids                                                                                  |
| Images           | `expo-image`                                                          | Disk cache; `low.webp` in grids and `high.webp` in detail                                       |
| Camera           | `react-native-vision-camera` v5                                       | Shutter and auto-capture (frame processors). Replaced `expo-camera`; see DECISIONS.md           |
| Photo library    | `expo-image-picker`                                                   | Scanning photos already taken; iOS's picker, so no library permission                           |
| Image processing | `expo-image-manipulator`                                              | Crop and resize before upload                                                                   |
| Secrets          | `expo-secure-store`                                                   | iOS Keychain                                                                                    |
| Haptics          | `expo-haptics`                                                        |                                                                                                 |
| Connectivity     | `@react-native-community/netinfo`                                     | Drives TanStack Query's `onlineManager`                                                         |
| Charts           | `react-native-svg`                                                    | Drawn by hand: one line chart did not need gifted-charts (DECISIONS.md)                         |
| Styling          | `StyleSheet` + a small theme (colors, spacing, type scale), dark only | No UI kit                                                                                       |
| Lint/format      | ESLint (`eslint-config-expo`) + Prettier                              |                                                                                                 |
| Tests            | Jest (`jest-expo`) + React Native Testing Library                     | API client and logic first                                                                      |

**Every native module goes into the first dev-client build**, including the
ones for later phases (camera, svg). Each native change means a CI rebuild and
an AltStore reinstall, so front-loading them keeps JS-only changes hot-reloadable
for the rest of the project.

---

## 4. Repository layout

```
pokecollector-app/
├── src/
│   ├── app/                  # expo-router routes (SDK 57's template puts them here)
│   │   ├── _layout.tsx
│   │   ├── onboarding.tsx
│   │   ├── settings.tsx
│   │   ├── (tabs)/
│   │   │   ├── _layout.tsx
│   │   │   ├── index.tsx     # Home / collection overview
│   │   │   ├── search.tsx
│   │   │   ├── scan.tsx
│   │   │   ├── binders.tsx
│   │   │   └── more.tsx      # wishlist, sets, settings
│   │   ├── card/[id].tsx
│   │   ├── binder/[id].tsx
│   │   └── set/[id].tsx
│   ├── api/                  # client.ts, errors.ts, endpoints, schemas, generated types
│   ├── auth/                 # Keychain storage for the server and credentials
│   ├── session/              # signed-in session, TanStack Query setup
│   ├── hooks/                # useMe, useCollection, useCard, useScan...
│   ├── components/           # CardTile, CardGrid, QuantityStepper, EmptyState...
│   ├── scan/                 # camera pieces, crop/upload logic
│   ├── theme/
│   └── utils/                # image source choice, formatting
├── openapi/                  # the upstream spec, one file per pinned version
├── scripts/                  # export-openapi.sh
├── .github/workflows/
│   ├── ci.yml                # lint, typecheck, tests, spec drift
│   └── ios-build.yml         # manual: unsigned IPA
├── app.config.ts             # dev vs production variants
├── CLAUDE.md
└── docs/
    ├── PLAN.md
    ├── API.md                # how the app uses the upstream API
    └── DECISIONS.md
```

---

## 5. Phase 0 — Prove the risky parts first

The two things most likely to sink this are the build-and-sideload pipeline and
getting through Access from a native app. Both are cheap to prove with a nearly
empty app, and neither depends on the screens.

### 0.1 Cloudflare (Terraform in `jrmcdonald/cloudflare`)

- [x] **User, in the dashboard:** create a service token
      `pokecollector-app` (Zero Trust → Access → Service credentials), duration one
      year. Copy the client ID and secret into a password manager; the secret is
      shown once. Send its **token ID** (not the secret) to Claude.
      It stays out of Terraform for the same reason the identity providers do: a
      secret Terraform creates lives in state, and nothing outside CI can read that
      state to hand the secret to a phone.
- [x] **Terraform PR:** a `non_identity` policy `PokeCollector app` including
      only that token, attached to the existing `pokecollector` application as
      precedence 2. Known Emails stays precedence 1, so the web UI is unaffected.
      The plan must show one policy created and one in-place application update,
      nothing else.
- [x] Verify (done from an iPhone: Safari in a private tab for the first, a Shortcuts "Get Contents of URL" action with the two headers for the second):

  ```sh
  # No headers: Access login redirect, never PokeCollector
  curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' "https://$PUBLIC_HOST/api/auth/mode"
  # Service token: through Access to the origin
  curl -sS -H "CF-Access-Client-Id: $ID" -H "CF-Access-Client-Secret: $SECRET" \
    "https://$PUBLIC_HOST/api/auth/mode"
  # {"multi_user":true,"locked":true}
  ```

### 0.2 App scaffold and CI build

- [x] Scaffold with `create-expo-app` (SDK 57, TypeScript), then add every
      dependency from §3.
- [x] `app.config.ts` with two variants driven by `APP_VARIANT`:
  - `development` → `<prefix>.pokecollector.dev`, "PokeCollector Dev", dev client
  - `production` → `<prefix>.pokecollector`, "PokeCollector"
  - `<prefix>` is `BUNDLE_ID_PREFIX`, defaulting to `io.github.jrmcdonald`
- [x] Camera usage description (in `ios.infoPlist`; it came from `expo-camera`'s
      config plugin until vision-camera replaced it).
- [x] `ci.yml` on every push/PR: lint, typecheck, tests.
- [x] `ios-build.yml`, manual (`workflow_dispatch`) with a `variant` input:
  1. `runs-on: macos-latest` (or the newest Xcode image Expo SDK 57 supports)
  2. `npm ci`, then `APP_VARIANT=<variant> npx expo prebuild --platform ios --clean`
  3. `pod install` (prebuild runs with `--no-install` so the pods cache can be
     restored first; keyed on `package-lock.json` and `app.config.ts`)
  4. Find the workspace and scheme with `xcodebuild -list -json` rather than
     hard-coding them; the two variants name them differently
  5. `xcodebuild archive` for `generic/platform=iOS` with
     `CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""`
  6. Package `Payload/*.app` into `PokeCollector-<variant>.ipa` and upload it
     as an artifact (short retention)
- [x] **Runner minutes:** the repository is public, so standard macOS
      runners are free. Nothing secret or personal may be committed as a
      result: no server addresses, tokens or credentials, in code, config or
      docs.

### 0.3 Sideload and connect (user, on Windows)

- [x] Install iTunes and iCloud **from Apple's website** (not the Microsoft
      Store versions), then AltServer; install AltStore on the phone.
- [x] Download the dev IPA artifact and install it through AltStore.
- [x] Allow Node/Metro (port 8081) through the Windows firewall on the private
      network.
- [x] `npx expo start --dev-client` on the PC, open PokeCollector Dev, connect
      over the LAN, and use the connection screen to call `GET /api/auth/me` through
      Access.

**Done when:** the dev client is installed through AltStore, hot reload works
from the PC, and the app shows the signed-in username fetched through
Cloudflare Access.

**App slots on a free Apple ID:** AltStore + Dev + Release = 3, the limit. Keep
AltServer running and let AltStore refresh at least every 7 days. Don't churn
bundle IDs: each new one uses one of the 10 App IDs a week.

---

## 6. Phase 1 — Foundations

### 6.1 Onboarding and settings

- [x] Onboarding asks for the primary and optional fallback addresses (§2.0),
      the service token's client ID and
      secret, and a PokeCollector username and password. Manual entry; a QR code
      is not worth it for one phone.
- [x] Store all of it in `expo-secure-store`. Test in two steps so errors are
      specific: `GET /api/auth/mode` (proves Access), then login and
      `GET /api/auth/me` (proves the account). `must_change_password: true` →
      tell the user to change it in the web UI first.
- [x] Settings: view the server and user, re-test the connection, replace
      credentials, clear the cache, sign out (wipes the Keychain entries).
- [x] **Connection settings that are not tied to Cloudflare.** Onboarding
      and Settings ask what is in front of the server: nothing (a server on
      the LAN, or behind a VPN such as Tailscale), a Cloudflare Access
      service token, or up to five custom headers for any other reverse
      proxy. All of it stays in the Keychain; the stored format is v5, and
      v4 and v3 migrate into it. `AccessError` is now `ProxyError`, worded
      for the kind of proxy. See `DECISIONS.md`, "Any proxy, not only
      Cloudflare".

### 6.2 API client (`src/api/client.ts`)

- [x] `fetch` with the Access headers and bearer token injected, a timeout
      (`AbortController`), `redirect: 'manual'`, and JSON-only responses.
- [x] Typed errors: `AccessError` (redirect, non-JSON 403), `AuthError`
      (login rejected), `NotFoundError`, `ConflictError`, `ValidationError` (422),
      `RateLimitError` (429, carries `retryAfter`), `NetworkError`, `ServerError`.
      Access and auth errors route to Settings with a clear message.
- [x] Re-login on 401, once, with a single in-flight login shared by concurrent
      callers (the MCP client's `_authenticate(stale)` pattern).
- [x] 429: no automatic retry storm; TanStack Query retries honour
      `retryAfter`, and mutations surface it.
- [x] Image source helper: `card.images_small` / `images_large` when present
      (TCGdex CDN, no auth); otherwise the account's personal artwork
      (upstream 1.66.16), then `/api/images/card/{id}/small|large`, on the
      active address with the Access headers; otherwise a placeholder.
- [x] Primary and fallback addresses, chosen by probe and re-chosen on network
      changes (§2.0). Settings shows which is in use; Home shows only an
      "Offline" marker when there is no connection.

### 6.3 Theme and shell

- [x] Theme (dark only, "Night holo"; see `DECISIONS.md`), base components,
      tab layout with placeholder
      screens.

**Done when:** a fresh install onboards, survives an app restart, recovers from
an expired JWT without the user noticing, and shows an actionable message for
a revoked service token.

---

## 7. Phase 2 — Core app (MVP)

### 7.1 Screens

- [x] **Home:** total value, card count, unique cards, recent additions and
      quick links (`/api/dashboard/`, `/api/collection/stats/summary`).
- [x] **Collection:** grid/list toggle, search, filters (set, rarity, variant;
      later duplicates and cards in no binder or deck) and sort (value, recent,
      name, set number), all client-side over the cached collection. Tapping a
      card opens its detail.
- [x] **Card detail:** large image, set and number, prices, owned entries with
      a quantity stepper and variant and condition pickers. Buttons for "Add to
      collection", "Add to wishlist" (or "Remove from wishlist") and "Add to binder". Price history and
      the decks that list the card came later (§11).
- [x] **Search (catalogue):** debounced (≥ 400 ms, given the rate limit),
      `page`/`page_size` infinite scroll, an owned badge computed against the
      cached collection rather than an extra request per tile. Filters for set,
      rarity, category and type, sent upstream; a filter alone is a search.
- [x] **Sets:** list with a completion bar; the checklist shows owned vs
      missing (missing greyed out) with a "missing only" toggle, and a search
      by name or number and a rarity filter, both on the phone.
- [x] **Binders:** list, then the binder's cards as a grid with owned/missing
      state. Add a card from its detail screen; remove from the binder view.
      Create a binder from the Binders tab.
- [x] **Wishlist:** list with prices and swipe to remove, or a grid of the
      cards, switched in the header and remembered.

### 7.2 Offline and optimistic edits

- [x] Persist the query cache so screens show last-known data offline.
- [x] Quantity, wishlist and binder edits update the UI at once and roll back
      with a toast if the request fails.
- [ ] **Offline writes are out of scope for the MVP.** Edits need a
      connection; the UI disables them offline and says why. Queued offline
      mutations need each one registered with `setMutationDefaults` to survive a
      restart, plus conflict handling, which is not worth it for one user yet.
      Upstream 1.58.0's `Idempotency-Key` is now the foundation for them:
      the three adding writes already carry a key minted per action and are
      resent safely after a lost answer (`src/api/idempotency.ts`). A queued
      write would persist its key with its body and replay both, as
      upstream's own offline outbox does, gated on `GET /api/health`'s
      `idempotency-v1`; `X-Expected-User-Id` already stops a write queued
      under one account landing in another.
- [x] A small "offline" indicator.

### 7.3 UX quality bar

- [x] Skeleton loaders rather than spinners, pull-to-refresh everywhere.
- [x] A useful empty state for every list.
- [x] Haptic feedback on quantity change and on adding a card.
- [x] Tap targets 44 pt or larger; Dynamic Type supported sensibly.
- [x] Smooth scrolling in 500+ card grids (FlashList, correctly sized images).

**Done when:** the collection, wishlist and binders can be browsed and edited
daily without opening the web UI, and a normal session never hits a 429.

### 7.4 Multiple accounts

PokeCollector keeps a separate collection, wishlist and binders per account,
and there is no shared or read-only view. A household with several collectors
on one server needs one login each. The app holds several accounts **on one
server** and switches between them; `pokecollector-mcp`'s `additional_accounts`
solves the same problem the same way.

- [x] **Stored model.** One server entry (the two addresses and the service
      token) and a list of accounts (username, password and an opaque cache
      ID), plus which one is active. A display name separate from the username
      can come later if usernames turn out to be unfriendly.
      All of it lives in the Keychain, as now; the stored format gets a
      version bump and the existing single account is migrated into the list.
- [x] **One client per account.** Each account has its own client with its
      own JWT and login latch, over the shared route choice (primary or
      fallback is a property of the server, not the account). Logins stay lazy:
      an account signs in the first time it is used, not at launch, because
      five logins a minute are shared with every browser behind the tunnel.
- [x] **Switching.** From Home (tap the account name) and from Settings. The
      switch is instant: query keys already start with the account's cache ID,
      so each account's persisted data is shown straight away and refreshed in
      the background. No cache is cleared on a switch.
- [x] **Adding an account.** Settings → Accounts → Add: username and password
      only, tested against the server already configured. Removing one wipes
      its Keychain entry and its cached queries.
- [x] **Always visible.** The active account's name shows on Home and in any
      edit confirmation, so a card is never added to the wrong collection by
      accident.
- [x] **Tests.** Migration from the single-account format; per-account token
      isolation; switching keeps each account's cache; removing an account
      clears only its data.

Out of scope: several **servers** (the addresses and service token stay
single), a combined view across accounts, and anything that needs an admin
login (creating accounts stays in the web UI).

**Done when:** two accounts can be added, switched between from Home in one
tap without a spinner for cached screens, and edits land in the active
account's collection.

---

## 8. Phase 3 — Scanning

- [x] **Prerequisite:** a scanner provider configured in PokeCollector for the
      account the app signs in as (Settings → Scanner in the web UI, on the LAN
      name because the configuration test outlasts Cloudflare's timeout).
- [x] **Camera screen:** full-screen preview with a card-shaped guide
      (63 × 88 mm, aspect ≈ 0.716), torch toggle and shutter.
- [x] **Capture:** crop to the guide and resize to about 1200 px on the long
      edge, JPEG quality ≈ 0.85. The model reads the collector number, set code and
      regulation mark, so smaller risks misreads. Upstream sanitises and re-encodes
      anyway.
- [x] **Upload** with `POST /api/cards/recognize/jobs` (one file), then poll
      `GET /api/cards/recognize/jobs/{job_id}` with backoff (1 s, 2 s, 4 s … capped;
      each poll counts against the rate limit). Show the candidates as tiles, plus
      "none of these, search instead", which opens a prefilled search.
- [x] **Confirm sheet:** variant, condition, quantity → `POST
.../items/{item_id}/resolve-and-add` (atomic and idempotent upstream).
      Adding to a binder stays on the card's page, so quick scanning stays
      two taps.
- [x] **Quick-scan mode:** after confirming, straight back to the camera, with
      a running tally.
- [x] **Auto-capture with edge detection.** An Auto switch beside the torch.
      A frame processor looks for the card's four edges along the guide in a
      small luma frame, and the photo takes itself once they have held still
      for half a second; a card left in the guide is taken once. Needed
      `react-native-vision-camera` in place of `expo-camera`, so a CI
      rebuild. See `DECISIONS.md`, "Auto-capture and library photos".
- [x] **The Scan screen's bottom edge.** The camera and its guide now run
      full screen, behind the tab bar and the home indicator, and only the
      controls stay in the bottom safe area. The guide stays centred in the
      whole view, so the crop and auto-capture's mapping onto the camera
      frame are unchanged, and shrinks only where a centred guide would reach
      the shutter row (`guideRect`'s `maxBottom`), as on a short phone. One
      view and guide (`CameraFrame`) feed the overlay, the crop and the
      detector, so they cannot disagree. To check on the phone, including at
      the largest text size. JavaScript only.

**Done when:** a sleeved or unsleeved card on a table gives the right card in
the top 3 most of the time, and adding it takes 2 taps or fewer after the scan.

### 8.1 Bulk scanning

Photograph a stack of cards first, then send them all at once. PokeCollector's
web UI already works this way, and the jobs API the app uses is built for it:

- **Upstream:** the web UI stages photos (camera or library), and "Start
  scanning" uploads them all as **one job**: up to 50 photos and 200 MB, one
  item per photo, one card per photo. The server works through them in the
  background. When the scanner provider passed its multi-image check
  (`GET /api/settings/scanner` → `visual_verification: "automatic"`), it
  groups up to four photos into one labelled composite per model call, which
  is cheaper and quicker; otherwise it reads them one at a time. The
  `individual_positions` field opts chosen photos out of grouping.
- **Rate limit:** one upload, and one poll covers the whole job, since
  `GET /api/cards/recognize/jobs/{id}` returns every item. So polling costs
  the same for 30 cards as for one.

The app:

- [x] **Batch mode on the Scan tab.** The shutter adds the cropped photo to a
      tray of thumbnails instead of uploading: remove any, see the count, then
      "Scan N cards". Photos stay on the phone until then.
- [x] **One multipart upload** with a `files` part per photo. At a few hundred
      KB each, 50 photos are about 15 MB, well inside Cloudflare's 100 MB
      body limit.
- [x] **Progress while it works:** "12 of 30 read", polling more slowly than
      a single scan (every 3 s, easing to 10 s), and cards that are ready can
      be reviewed before the rest finish.
- [x] **Review list:** every photo in order, using the phone's own thumbnail
      (fetching each photo back from the server would cost a request each),
      with the best candidate preselected. Tap to pick another candidate, set
      variant, condition and quantity, or search instead. Swipe, or the
      arrows, to the next or previous photo without closing it.
- [x] **Add in a paced queue.** Confirming is still one `resolve-and-add` per
      card, so "Add all" sends them one after another and backs off on a 429,
      showing how many are left, rather than firing 30 at once.
- [x] **Come back later.** Jobs persist upstream, so a batch can be left and
      reviewed later, in the app or in the web UI (`/scans/{id}`).
      `GET /api/cards/recognize/jobs` lists the ones still needing attention;
      the Scan tab shows a count and opens them.
- [x] **Adding photos from the photo library** (`expo-image-picker`): in
      batch mode, a library button where the tray goes, and "Add from your
      photos" in the tray. Without the camera, "Scan photos from your
      library" sends the chosen photos straight off as a batch. Library
      photos are shrunk but not cropped: nothing lined them up with the guide.

- [x] **File into a binder or Real Deck** (upstream 1.66.17). "File into:
      None" under the mode switch in batch mode, above "Scan N cards" in the
      tray and above "Scan photos from your library", offers the collection
      binders and Real Decks. The review says "Filing into Trade binder",
      for a batch started on the web too, and each added card says whether
      it was filed. Hidden on an older server.

**Done when:** thirty cards can be photographed in a minute or two, sent as
one job, and added after a review that is mostly one tap each.

### 8.2 Looking a card up

Scan a card to see what it is worth and whether you own it, without adding
it: a card in a shop or a friend's binder.

- [x] **A "Look up" mode on the Scan tab,** beside "One card" and "Batch",
      remembered between visits. Search's camera button opens it.
- [x] **The match opens a result, not the add step:** the trend price and
      the others (`GET /api/cards/{id}`, one request), and how many you own,
      from the cached collection. When only one candidate has the number read
      off the card, it opens straight after the scan, with "Not this one?"
      for the rest.
- [x] **From there:** scan another, add to the wishlist, open the card, or
      add it to the collection after all, through the same confirm step.
- [ ] **A tally of this visit's look-ups,** with their prices and a total,
      for pricing a stack.

**Done when:** a card can be priced in one shutter press and no taps when
the scan is sure of it, and nothing is added unless asked.

---

### 8.2 Design and accessibility review (the plan is paused for this)

Review the app's visual language against public standards, and add checks
that keep it there. In order:

- [x] **Automated checks that run in CI:** a WCAG 2.2 AA contrast test over
      the theme, accessibility lint, and component tests that find controls
      by role and accessible name.
- [x] **The review** against Apple's Human Interface Guidelines, WCAG 2.2 AA
      (with the W3C's guidance on applying it to mobile apps), Apple's
      Accessibility Nutrition Labels criteria (VoiceOver, Voice Control,
      Larger Text, Dark Interface, Differentiate Without Color, Sufficient
      Contrast, Reduced Motion) and the BBC Mobile Accessibility Guidelines.
      Findings ranked by severity, with screenshots. All fixed but one; see
      `DECISIONS.md`, "Design review fixes".
- [x] **Larger Text**, left from the review: check every screen at the
      largest Dynamic Type sizes and replace the fixed heights that clip.
      Done with the screenshot tests below, whose run at the largest
      accessibility size audits Dynamic Type and clipped text on every screen.
- [x] **Screenshot tests on the iOS simulator**, once the review has settled
      what the screens should look like: a macOS CI job builds for the
      simulator, runs the app against a fake server with made-up data, walks
      the main screens with an XCUITest, compares screenshots with approved
      ones, and runs Apple's accessibility audit (`performAccessibilityAudit`),
      at the default and the largest text size. Workflow `Simulator`, code in
      `e2e/`.
- [x] **Faster pull request checks, by running what can run at once.** A
      `Simulator` run took 35 to 50 minutes: about 13 to 23 to build the app,
      then the walkthrough at the default text size and again at the
      largest, one after the other. Now one runner builds (with ccache, so
      unchanged native files are not compiled again), two runners walk the
      two text sizes at the same time, and a Linux runner reports. See
      `DECISIONS.md`, "Faster Simulator runs". `ci.yml` stays one job: it takes
      about a minute, most of it `npm ci`, which each parallel job would
      repeat.

---

## 9. Phase 4 — Prebuilt decks (last, once the core is done)

Look up a prebuilt deck (a theme deck, battle deck, League Battle Deck or
similar), and add its cards in one go: to the collection, and as a deck made
of those owned copies. PokeCollector has no catalogue of prebuilt decks, so
the list has to come from somewhere else; everything after that is upstream
endpoints that already exist.

- [x] **Find a source of deck lists.** Pasted text, as Pokémon TCG Live
      exports it (`4 Pikachu ex SVI 57`), which Limitless and most deck sites
      also offer. It works for any deck, current or not. The other candidate,
      `PokemonTCG/pokemon-tcg-data`, was ruled out: it is deprecated, has no
      licence, and its decks stop at Sword & Shield's fourth set (2020). See
      `DECISIONS.md`, "Prebuilt decks".
- [x] **Where the data lives.** Nowhere: the list is pasted, and nothing is
      bundled or fetched from elsewhere. A bundled index can come later if a
      good source appears; it would feed the same import.
- [x] **Resolve each line to a catalogue card** without a search per line:
      upstream's deck CSV import finds cards by set abbreviation and number,
      which are exactly what the export names (promo codes are mapped, and
      basic Energy goes to SVE). Lines it cannot find, and lines with no set,
      are listed to find by search or leave out before anything is added.
- [x] **Add in a handful of requests, not sixty:**
  1. `POST /api/decks/` creates a planned deck with the product's name.
  2. `POST /api/binders/{id}/import-csv` fills it; upstream writes nothing if
     a row fails, so a second import leaves the failed rows out.
  3. `GET /api/decks/{id}` is the preview: every card, its picture, and what
     is already owned. Nothing has touched the collection yet.
  4. `POST /api/collection/bulk-add` with every copy, Near Mint, each card's
     usual variant, or the finish a planned deck asks for.
  5. `POST /api/decks/{id}/convert-to-real`, which reserves those copies,
     making it a "Real Deck". If upstream refuses, the deck stays planned.
- [x] **Options on confirm:** add everything and make it a Real Deck; keep
      it as a planned deck only; or discard it, which deletes the deck. A
      planned deck can be added to the collection later from its page.
- [x] **A Decks screen** (More → Decks) to list and open decks, with each
      card's copies and what is missing.
- [x] **One finish of a card** (upstream 1.67.1) in a planned deck or binder:
      adding a card asks which, any finish first, and the row says it.

**Done when:** choosing a prebuilt deck, or pasting a list, adds its cards to
the collection and creates a Real Deck of them, in a handful of requests.

---

### 9.1 Releases

- [x] **Versioned releases with release-please.** Conventional Commits decide
      the version; merging its release pull request tags the commit and
      publishes a GitHub release with the changelog.
- [x] **Each release carries its build.** The Release workflow calls the iOS
      build for `production` and attaches `PokeCollector-<version>.ipa`. The
      build number is the commit count, so every build is higher than the
      last.
- [x] **A SideStore source** (`source.json`) beside each release's IPA, at a
      fixed `releases/latest/download/` address, so SideStore installs the app
      and offers each new release as an update, with no AltServer.

### 9.2 Sealed products

Upstream tracks sealed products as purchases, not as a catalogue: each is a
name, a type, what was paid and when, typed in by hand (`api/products.py`).
There is no catalogue of products to search and no market price for one.

A product is **sealed**, **opened** or **sold** (and **review** for an old
one whose state upstream cannot tell). Its value is what you typed while
sealed, the sale price once sold, and once opened, the cards pulled from it
(linked from the collection) at their current prices, plus any that were
sold. That makes the product's profit or loss "what the box gave me against
what it cost", which is what linking pulls is for.

**Stage 1: the purchases.**

- [x] **More → Sealed products:** invested, value and profit or loss at the
      top, then every product, newest first, with its type, status and
      profit or loss. All from one request, `GET /api/products/`, which
      includes each product's cards and history; the totals are worked out
      from it as upstream's summary does, rather than a second request.
- [x] **A product's page:** what was paid and when, its value and where the
      value comes from, and its status. "Needs review" asks whether it was
      opened or is still sealed.
- [x] **Add a product:** name, type, price, date, how many (several
      identical ones are one request, `POST /api/products/batch`), status,
      and optionally its current value, Cardmarket page and notes.
- [x] **Edit it, mark it opened, record a sale of the sealed product, or
      delete it.** Upstream refuses to delete a product with linked cards or
      sales.
- [x] The simulator walkthrough covers the list and a product's page.

**Stage 2: what came out of it.**

- [ ] **Link pulls from the collection** on an opened product's page: pick
      owned copies (with how many), sent together as one request
      (`POST /api/products/{id}/cards/bulk`). Unlink one that was a mistake.
- [ ] **"Mark opened" goes on to scanning:** a batch scan whose added cards
      are linked to the product when it is done.
- [ ] **Sell a pulled card** from the product, which takes it out of the
      collection and keeps it in the product's history.
- [ ] **Find a product for sale:** its Cardmarket page if it has one,
      otherwise eBay searched by its name.

**Done when:** a booster box can be added when bought, opened by scanning
what came out of it, and shows what the pulls are worth against its price.

## 10. Keeping up with upstream

The addon's upstream version moves with Renovate, and the API is not
versioned. So:

- [x] `scripts/export-openapi.sh <version>` exports the spec for a given
      upstream release. It pulls the backend image and calls FastAPI's own
      `app.openapi()`, with no database needed.
- [x] `ci.yml` regenerates the TypeScript types from the committed spec and
      fails if they differ from what is committed.
- [ ] When the addon's upstream pin moves: export the new spec, commit it, and
      let the type diff show what the app has to handle. Zod at the boundary
      catches whatever the spec does not describe (several endpoints return
      untyped dicts).

---

## 11. Later ideas (only if the app gets heavy use)

- Trades screens
- [x] Sealed products, stage 1 (§9.2)
- [x] Price history charts on a card's page, and the decks that list the card
- [x] Editing decks (copies, cards, name; deleting), and finding wishlist
      cards on eBay, Cardmarket and TCGplayer
- [x] Finding any card for sale from its page and from a look-up's result
- [x] **A holo shimmer on a card's page,** as upstream 1.56.0's "Advanced
      Holo effects": a band of light that moves as the phone tilts, over a
      Holo or Reverse Holo card, in one of five looks by rarity. Our own
      drawing (Reanimated's gravity sensor and react-native-svg, so
      JavaScript only), not upstream's GPL CSS. Off with Reduce Motion, and
      the sensor stops when the page or app is left. Switched by upstream's
      per-account `holo_effects_enabled` in Settings, read once per launch.
      See `DECISIONS.md`, "Holo shimmer".
- Top movers
- A "rip mode" that scans each card as it is flipped onto the table: batch
  mode with Auto on (§8) comes close; what is left is sending each photo as
  it is taken rather than all at the end
- Upstream PRs for API tokens or cursor pagination, if their absence starts to
  hurt
- Revisit native Swift or a paid Apple account if widgets start to matter

---

## 12. Conventions for Claude Code

- TypeScript strict and no `any`. Types come from the generated spec; zod
  validates what the app depends on.
- Components small and in `src/components`. Screens compose hooks and
  components.
- All server access goes through `src/api` and hooks, never `fetch` in screens.
- **Never commit** credentials. Nothing secret in `.env` or `app.config.ts`;
  credentials come from secure storage at runtime.
- Keep native code to a minimum and prefer maintained Expo-compatible
  libraries. Any change to native dependencies means a CI rebuild; flag it
  clearly in the commit message.
- Small, descriptive commits, one per checklist item where practical.
- Update `docs/API.md` when the app starts using a new endpoint and
  `docs/DECISIONS.md` for notable choices.
