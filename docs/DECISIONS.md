# Decisions

Notable choices, newest last. Each one says what was decided and why, so a
later change can tell whether the reason still holds.

## 2026-09-27 — Use upstream's API as it is; no `/api/v1`

The first plan had the app talk to a new `/api/v1` router in the addon, with
MCP tools and REST sharing a refactored service layer. That assumed the addon
had code of its own. It does not: `ha-addons/pokecollector` runs
Git-Romer/pokecollector's published images unmodified under s6, and
`pokecollector-mcp` is a separate addon that already calls upstream's REST API
as an ordinary client. Upstream already has everything the MVP needs (see
`PLAN.md` §2.1), including a scanner.

Adding endpoints would mean forking upstream inside an addon whose whole
design is that it doesn't, and re-merging on every Renovate bump. Gaps become
upstream PRs.

## 2026-09-27 — Username and password in the Keychain, not device tokens

Upstream's only credential is `POST /api/auth/login`, which returns a 7-day
JWT. There are no API tokens to mint, list or revoke, so the planned device-
token and QR onboarding can't exist without a fork. The app stores the
PokeCollector username and password in the Keychain and logs in again on a
401, the same approach as `pokecollector-mcp/src/pokecollector_mcp/client.py`,
including its single-flight re-login (upstream allows five logins a minute per
IP, and behind the tunnel every external client shares one IP).

Revocation is changing the account's password, or revoking the Cloudflare
service token, which cuts the app off at the edge without touching the
browser's access.

## 2026-09-27 — A Service Auth policy on the existing Access application

The first plan put a separate Service-Auth-only Access application on
`/api/v1/*`. On the real paths that would be `/api/*`, which the web UI's own
JavaScript calls, so browsers would start getting 403s. Instead the existing
`pokecollector` application gets a second policy: `non_identity`, including
only this app's service token. Known Emails stays first, so nothing changes
for browsers.

The token is created in the dashboard, and Terraform references it by ID. A
token Terraform creates has its secret in state, and nothing outside CI can
read that state to hand the secret to a phone. That is the same reason the
identity providers are dashboard-managed in `jrmcdonald/cloudflare`.

## 2026-09-27 — Scanning uses upstream's scan jobs, not a new recognizer

Upstream recognises cards with a vision model (Gemini or OpenAI-compatible),
and records ground truth when a scan is confirmed. The planned pHash matcher
would be a weaker duplicate. The app uses the asynchronous job endpoints
(enqueue, poll, `resolve-and-add`) rather than synchronous
`/api/cards/recognize`, because Cloudflare gives up after about 100 seconds
and upstream allows a single recognition up to 1000.

Captures are resized to about 1200 px on the long edge rather than 600 × 825:
the model has to read the collector number and set code.

## 2026-09-27 — Binders are card lists

Upstream binders have no slots or pages (`BinderCard` has no position). The
binder screen is a grid of the binder's cards with owned/missing state, not a
physical page layout.

## 2026-09-27 — Images straight from TCGdex

The API's `images_small`/`images_large` are already full
`assets.tcgdex.net/.../low.webp` and `high.webp` URLs. Loading them directly
keeps image traffic off upstream's 60 requests/minute budget and needs no
Access headers. Custom cards with no TCGdex image fall back to
`/api/images/card/{id}/{small|large}` with the Access headers.

## 2026-09-27 — No offline writes in the MVP

Queued offline mutations only survive an app restart if each is registered
with `setMutationDefaults`, and replaying them needs conflict handling. For
one user that is not worth it yet. Reads work offline from the persisted
cache; edits need a connection.

## 2026-09-27 — Every native module in the first dev build

Each native change is a CI build (fifteen minutes or more on a macOS runner)
and an AltStore reinstall. The first dev client therefore carries the camera,
secure store, image manipulator, haptics, NetInfo and `react-native-svg` for
the later charts, so everything after it is JavaScript and hot-reloads.

## 2026-09-27 — Bundle IDs under `io.github.jrmcdonald`, overridable

`io.github.jrmcdonald.pokecollector` and `…pokecollector.dev`, the repository's
own GitHub namespace, rather than a domain of the owner's: the repository is
public, and a personal domain in the app config says more about where the
server lives than it needs to. `BUNDLE_ID_PREFIX` overrides it for forks. With
AltStore, the ID Apple registers has the team ID appended, so the prefix only
has to be stable, not owned. Changing it later costs App IDs (10 a week).

## 2026-09-27 — `expo-camera` for capture, not vision-camera

The first plan chose `react-native-vision-camera`. Its current major (v5) is
built on Nitro modules, needs two extra native peers
(`react-native-nitro-modules`, `react-native-nitro-image`) and ships no Expo
config plugin. The MVP scan flow is a shutter button and a crop, which
`expo-camera` does, at a version matched to the SDK and with its own config
plugin for the permission string. vision-camera earns its place only with
frame processors, for auto-capture; that is a later phase, and the rebuild it
costs then is accepted.

Superseded on 2026-09-29, when auto-capture came: see "Auto-capture and
library photos".

## 2026-09-27 — Routes in `src/app/`

The SDK 57 template puts Expo Router's routes in `src/app/` rather than
`app/`, keeping all source under `src/`. The plan's layout follows the
template.

## 2026-09-27 — The repository is public; nothing about the server is in it

Public, for free standard macOS runners. So no server address, hostname,
token or credential appears in code, config or docs; everything that
identifies a server is entered on the phone and kept in the Keychain. Docs use
`example.com` names and placeholders such as `$PUBLIC_HOST`.

## 2026-09-27 — A primary and an optional fallback address

At home the server is best reached on a LAN name (no tunnel, its own
rate-limit budget, and no Cloudflare body or timeout limits); everywhere else,
only the public hostname works. Rather than a toggle the user has to remember,
the app takes both and picks by probing `GET /api/auth/mode`, primary first
with a 3 s allowance, and re-picks when the network changes or when it
returns to the foreground on the fallback. `PLAN.md` §2.0 has the rules.

Considered and rejected: trying the primary on every request and falling back
per request (every request away from home would pay the timeout), and
switching on the Wi-Fi network name (reading the SSID on iOS needs location
permission, and a name does not prove the server is reachable).

## 2026-09-27 — The Unlicense

The code is dedicated to the public domain under the Unlicense, with no
warranty, and the README says plainly that it is vibe coded and unsupported.
The exception is the OpenAPI spec and the types generated from it, which are
derived from PokeCollector's AGPL-3.0 source; the README says so.

## 2026-09-27 — No cookies, opaque cache keys, one login per connection test

From the review of the first PR:

- Requests go out with `credentials: 'omit'`. Access answers a service-token
  request with a `CF_Authorization` cookie, and `expo/fetch` would keep it in
  the shared cookie store: across launches, past sign-out, and past a revoked
  token. The headers are sent on every request anyway.
- Query keys start with an opaque id stored alongside the credentials in the
  Keychain, never the address or username, because the query cache is
  persisted to AsyncStorage. The id survives a password or token change and
  is replaced when the server or account changes.
- A rejected password latches: the client fails every later request at once
  rather than trying to log in again, because the five-a-minute login budget
  is shared with every browser behind the tunnel. Saving new credentials
  builds a new client.
- The connection test's JWT is handed to the session, so saving does not log
  in a second time.
- The Cloudflare service token is optional (both halves or neither), for a
  server with no Access in front.

## 2026-09-27 — Phase 2 screens: where things live

- **Collection is a screen off Home, not a tab.** The five tabs are Home,
  Search, Scan, Binders and More, as planned; Home carries the totals and a
  "Browse your collection" button.
- **Owned badges in search come from the search response.** Upstream's search
  results already carry `owned_quantity`, so there is no need to match them
  against the cached collection.
- **Card detail reads ownership from the cached collection**, because the
  card endpoint returns neither ownership nor the set's name. The set name
  comes from the collection or an earlier search when either has it.
- **Filters and sort are action sheets** (`ActionSheetIOS`), which need no
  dependency and suit an iOS-only app.
- **Quantity changes are optimistic** and roll back with an alert on failure;
  taking an entry to zero asks first. Adding copies is not optimistic, since
  upstream decides whether it merges into an existing entry.

## 2026-09-27 — Multiple accounts: several logins, one server

Planned in `PLAN.md` §7.4. Upstream collections are per account, with no
shared view, so a household needs a login each. The app will hold several
accounts against one configured server rather than several servers: that is
the case that exists, and it keeps the addresses, service token and route
choice single. Each account gets its own client and token, logging in lazily,
and switching relies on the per-account cache IDs already in place, so it
costs no requests for cached screens.

## 2026-09-27 — The "Night holo" look, dark only

Chosen from three directions mocked up in Claude Design (clean native,
collector's binder, night holo).

- **Dark only.** `Appearance.setColorScheme('dark')` at launch makes the native
  headers, tab bar, alerts and keyboards dark whatever the phone is set to. It
  is a JavaScript call, so the change needs no native build; the splash
  screen's colors, which are native, stay as they are until the next build
  touches `app.config.ts`.
- **Colors:** near-black background, two raised surfaces, a yellow accent with
  dark text on it, and a teal "holo" edge on card art.
- **Fonts:** Space Grotesk for text and JetBrains Mono for prices, counts and
  collector numbers, both under the SIL Open Font License, from the
  `@expo-google-fonts` packages. They load at runtime from the bundle with
  `useFonts`, one file per weight, and each weight is its own family name, so
  styles set `fontFamily` and never `fontWeight`. A failed load falls back to
  the system font rather than holding the splash screen.
- **Avatars are initials** by default: the first letter of the account's
  name on the accent color.
- **The address in use moved to Settings.** Home shows only an "Offline"
  marker; which address answered is a detail for Settings.

## 2026-09-27 — Sets, binders and wishlist

- **Sets and Wishlist live under More**, with Settings; Binders keeps its tab.
  The Sets list defaults to the sets with a card owned, since the catalogue
  has hundreds.
- **Only binders, not decks.** Upstream serves decks from the binder
  endpoints; they have their own rules (real decks allocate copies) and stay
  in the web UI.
- **Adding to a binder follows upstream's two kinds.** A collection binder
  takes one exact owned copy, so the app asks which copy when there are
  several and refuses when there is none; a planned binder takes the card
  whether owned or not.
- **Removing is a gesture with a confirmation or an undo.** Binder cards are
  removed with a long press and a confirmation; wishlist rows with a swipe,
  optimistically, restored if the server refuses. VoiceOver gets a "Remove"
  action on the row.
- **Every collection change marks sets, checklists and binders stale.** Only
  the screen on show refetches straight away, so a change costs one or two
  requests rather than one per cached list.

## 2026-09-27 — Multiple accounts, as built

Follows the plan in `PLAN.md` §7.4, with these details:

- **Keychain format v4:** `{ server, accounts, activeId }` in one item. The
  v3 single-account item is migrated on first launch, keeping its cache id as
  the account's id, so nothing cached is lost; the new item is written before
  the old one is deleted.
- **The rules live in `src/auth/accounts.ts` as pure functions** and the
  per-account clients in `src/session/client-pool.ts`, both unit-tested; the
  React provider only wires them up.
- **The connection form still edits the current account's login.** A new
  primary address replaces every account (they belonged to the old server); a
  username that is already saved switches to it; a new one replaces the
  current account. A change to the addresses or service token retires every
  account's client, since each carries them.
- **Switching adopts the route** the previous account's client had picked,
  so it costs no probe, and reuses that account's client (and token) if it
  has one, so it costs no login either.
- **Removing an account removes only its queries** (`removeQueries` on its
  id); signing out still clears everything.
- **Edits name the account** ("To ash's collection") only when more than one
  is saved.

## 2026-09-28 — Avatars are the Pokémon chosen in PokeCollector

Each PokeCollector account can pick a Pokémon (1–151) as its avatar in the
web UI; `/api/auth/me` returns it as `avatar_id`. The app shows that Pokémon's
official artwork, from the server's own image cache
(`/api/pokedex/images/artwork/{id}.png`), which needs Access but no login.
Nothing is bundled: the artwork belongs to Nintendo, Game Freak and The
Pokémon Company, and this repository is public. The disk cache key leaves out
the address, so it downloads once per Pokémon. No avatar, or an image that
fails, falls back to the initial. (The web UI itself uses animated sprites
from PokeAPI's GitHub; the server's copy keeps the app to one origin.)

## 2026-09-28 — Scanning

- **Background jobs, not the synchronous endpoint.** `POST
/api/cards/recognize` waits for the model inside the request, which can
  outlast Cloudflare's 100-second timeout; the jobs API returns at once and is
  polled. Polls back off (1, 2, 4, then 8 s, or upstream's own retry time) and
  stop after two minutes, so one scan costs about half a dozen requests.
- **The phone crops and shrinks the photo** to the card guide plus a small
  margin, about 1200 px on the long edge, JPEG 0.85. The crop maths assumes the
  preview fills its view, and lives in `src/utils/crop.ts` with tests.
- **Uploads use an expo-file-system `File`.** `expo/fetch` encodes a
  FormData part from anything with `bytes()`, but not React Native's
  `{ uri, type, name }` objects. expo-file-system is already in the native
  build through `expo`; listing it in `package.json` changes nothing native.
- **Abandoned scans are deleted upstream** (cancel, retake, search instead),
  so they do not collect in the web UI's scan inbox. Confirmed scans are
  resolved by `resolve-and-add`, which also deletes the photo.
- **Two taps after the shutter:** a candidate, then Add. Variant, condition
  and quantity default to Normal, NM and 1, and the camera comes straight back
  with a running tally. Binders stay on the card's page.

## 2026-09-28 — After the first phone test

- **Notices are in-app banners** (`src/utils/toast.ts`, `ToastHost`), themed
  and dismissed with a tap, instead of system alerts. Questions before
  something destructive (remove a copy, an account, a binder card) stay
  native alerts.
- **Pull-to-refresh shows only for the person's own pull.** Binding the
  spinner to `isRefetching` showed it for background refreshes too, and iOS
  could leave it stuck on a screen left mid-refresh.
- **The owner's photo stands in for a missing card image**, as in the web UI:
  when a card has no TCGdex or custom image and the entry has a photo
  (`has_scan_photo`), `GET /api/collection/{id}/photo`, with the login, cached
  per account and entry.
- **Card art fills its frame** (`cover`): scans are slightly taller than
  63 × 88, and `contain` left a sliver at the top and bottom.
- **Every variant can be chosen**, always in the same order (Normal, Holo,
  Reverse Holo, First Edition), with the first one the catalogue lists
  preselected: its flags are often incomplete. An owned copy's variant, condition and printing details
  can be changed in place, and printing details can be set when adding (a new
  name creates the tag upstream).
- **The saved service token secret is not shown in a field**; it is a
  masked summary with Replace, which sidesteps the field that kept wrapping.
- **Scan screen sits above the tab bar** (bottom safe area), the shade's
  cut-out has the guide's rounded corners, results can always be closed, and
  upstream's missing-key error (German for Gemini) gets the app's own words.

## 2026-09-28 — Automated accessibility checks

The first step of the design and accessibility review (`PLAN.md` §8.2).

- **Theme contrast is a test.** `src/theme/__tests__/contrast.test.ts` lists
  every foreground the app puts on every background, with the WCAG 2.2 AA
  minimum it must meet: 4.5:1 for text, 3:1 for control edges and meaningful
  graphics. All text already passed (the lowest is secondary text on a
  selected control, 5.3:1). The control edges did not: `border` is 1.1–1.4:1,
  so fields, unselected chips, secondary buttons and the torch now use a new
  `outline` colour (3.1–3.9:1), and `border` is kept for decoration.
- **Accessibility lint.** `eslint-plugin-react-native-a11y` with its iOS
  rules, except the one requiring a hint on every label: Apple treats hints
  as optional, and forcing them makes VoiceOver repeat itself. The plugin
  declares ESLint 8 but works with 9; `package.json` overrides its peer
  dependency, as for openapi-typescript. It found images that Smart Invert
  would turn into negatives, and a Replace button VoiceOver could not reach.
- **Component tests find controls as VoiceOver does**, by role and accessible
  name, with React Native Testing Library. They found that a button showing
  its spinner had no name, and that views given a role or label without
  `accessible` (the progress bar, loading placeholders, the connection error)
  were never exposed to VoiceOver at all.

## 2026-09-28 — Design review fixes

The second step of `PLAN.md` §8.2: the review against Apple's Human Interface
Guidelines, WCAG 2.2 AA, Apple's Accessibility Nutrition Labels and the BBC
Mobile Accessibility Guidelines found 3 high, 8 medium and 8 low findings.
Every one was fixed except Larger Text (below).

- **Hidden gestures have visible, native alternatives.** A long press on a
  binder card, or on a wishlist row, opens an action sheet with the action
  named, and VoiceOver gets the same action from its Actions rotor. (It was
  expo-router's `Link.Menu` context menu at first, but its native preview
  wrapper hid every tile in a list from VoiceOver, which the simulator audit
  caught.) Taking a card out of
  a binder no longer asks first: it is undone by adding it back, the card
  stays in the collection, and a banner says so. Swipe to remove stays on the
  wishlist as a shortcut.
- **Icons are SF Symbols** (`Icon`, over expo-symbols' `SymbolView`), not text
  glyphs: they match iOS, follow the weight of the text beside them and are
  hidden from VoiceOver unless given a label. Tests replace `SymbolView` with
  a plain view (`jest.setup.ts`).
- **Accent means "you can press this."** Values (the collection's worth,
  trend prices) are in the text colour; progress bars are holo, and green
  when complete.
- **A card's frame says one thing each:** a hairline for normal copies, holo
  for holo and reverse holo, dashed with a "Missing" mark for cards not owned,
  so missing is never shown by fading alone. The quantity badge shows only
  from two copies up.
- **Screens reached from a tab have large titles** (each tab is its own
  stack, `TabStack`), headings are headings for the VoiceOver rotor
  (`ThemedText`'s title and heading variants), and a card's name moves into
  the navigation bar once its heading scrolls away.
- **Settings is a grouped list** (accounts, connection, data, sign out); the
  server addresses and login moved to their own screen, `/connection`.
- **Two-way choices are a segmented control** (`Segmented`); chips stay for
  the longer lists, such as variant and condition.
- **Reduce Motion** turns off the banner's slide and image fades
  (`useReduceMotion`).
- **The wishlist total says what it leaves out** ("Plus 3 cards with no price
  yet") instead of counting unpriced cards as free.
- **Scan results put a card whose number matches the photo first**, marked
  "Matches", with its rarity (`rankCandidates` in `src/api/scan.ts`).
- **Later: Larger Text.** The app has not been checked at the largest
  Dynamic Type sizes, and fixed heights (tiles, rows, the tab bar's
  neighbours) will clip. That needs screenshots at each size, so it waits for
  the simulator screenshot tests.

## 2026-09-28 — Simulator screenshot tests and the accessibility audit

The third step of `PLAN.md` §8.2, in the `Simulator` workflow (`e2e/`).

- **One XCUITest, not Maestro.** Apple's `performAccessibilityAudit` only
  runs inside an XCUITest, so the walkthrough that takes the screenshots is
  one too: one tool, no Java, and the audit sees exactly the screen that was
  photographed. The test drives the installed app by bundle ID, from a tiny
  Xcode project that XcodeGen generates in CI, so nothing is added to the
  app's native project.
- **A fake server over real HTTPS.** The app refuses plain http, and that
  rule stays. CI makes a throwaway certificate authority, adds it to the
  simulator's trust store, and serves made-up fixtures from
  `https://localhost`. The fixtures are typed against the app's schemas and
  parsed through them in `npm test`, and card images are drawn placeholders,
  so screenshots never depend on TCGdex or a real account.
- **Two text sizes.** Each run erases the simulator, signs in through
  onboarding, and walks the screens at the default size, then again at the
  largest accessibility size. The audit's Dynamic Type and clipped-text
  checks at the largest size are how Larger Text (M1 in the review) gets
  checked.
- **Only the default size is compared.** Its screenshots are approved into
  `e2e/screenshots/`, and a change fails the run until approved again, by
  label or by hand. The largest-size screenshots are for reading, in the
  run's artifact: approving both would double the images kept in git for
  little more protection.
- **An issue has to show up twice.** Element detection works from the
  screen image, and once flagged text on a screen that passed the run
  before, unchanged. A screen with issues is audited again after two
  seconds, and only issues found both times fail the run.
- **Approving commits from CI.** The `approve-screenshots` label makes a run
  commit its screenshots to the branch and remove the label, so approving
  never needs a Mac.
- **The walkthrough found real bugs on its first full runs:** Home's stat
  tiles broke words at the largest text size, binder cards inside
  `Link.Menu` were missing from the accessibility tree, and back buttons were
  named "(tabs)". All three are fixed; see the commits on PR #6.

## 2026-09-29 — Bulk scanning

`PLAN.md` §8.1, on the jobs API the single scan already uses.

- **A mode on the Scan tab, not a separate screen.** "One card" and "Batch"
  share the camera, guide and crop. In a batch the shutter puts the cropped
  photo in a tray (bottom left, where iOS's camera keeps its own), and "Scan
  N" sends them. Photos stay on the phone until then, so a batch can be
  photographed offline; only sending needs a connection.
- **One job, one poll for all of it.** The batch goes up as one multipart
  request, and `GET /api/cards/recognize/jobs/{id}` returns every item, so
  thirty photos cost the same to wait on as one. The review polls every 3 s,
  easing to 10 s, and stops when nothing is left to read (`batchPollDelay`).
  Photos that are ready can be reviewed while the rest are read.
- **The phone's own photos in the review.** Upstream serves each photo, but
  one request apiece. The app moves the cropped photos into the cache
  directory, one folder per account and job, and shows those. If iOS has
  cleared them, or the batch came from the web UI, the list shows numbered
  placeholders and only the photo opened for review is fetched. The folders
  go when a job is finished, discarded, or no longer in the inbox.
- **"Add all" is a paced queue.** `resolve-and-add` is one request per card,
  so the queue sends them one after another, a second apart, and waits out a
  429 for as long as `Retry-After` says (or 15 s) before trying the same card
  again. It stops on a lost connection or a rejected login rather than
  failing every card in turn; whatever is left stays in the job. A repeat of
  a card whose request landed is refused by upstream with 409, which the
  queue counts as handled, so running it again never adds twice. Ownership
  queries are refreshed once at the end, not once per card.
- **Search from inside the review.** "Search instead" in a single scan opens
  the Search tab, which would lose a batch's place. In a batch it is a
  search in the photo's sheet. `resolve-and-add` only takes the item's own
  candidates, so a card found this way is added with `POST /api/collection/`
  and the photo then resolved with an empty body. The queue remembers a card
  already added this way, so a retry after a dropped connection only
  resolves.
- **Skipping a photo resolves it upstream**, as the web UI's "dismiss" does,
  after asking: the photo is deleted there. Discarding the batch deletes the
  job; cards already added stay.
- **Left for later.** Unfinished jobs, from the app or the web UI, are listed
  by `GET /api/cards/recognize/jobs`. The Scan tab shows how many photos are
  waiting ("5 to review"), also on the camera-permission screen, since
  reviewing needs no camera, and opens the list. It is not a tab badge: that
  would cost a request on every launch, and the count is only useful on the
  Scan tab.
- **Photos from the library wait for a native build** (`expo-image-picker`),
  as planned.
- **The simulator walkthrough covers it:** the fake server has a batch read
  to the end, with a photo of each kind, and the walkthrough screenshots and
  audits the list, the review and one opened photo. Its first run found no
  audit issues on them at either text size.

## 2026-09-29 — Prebuilt decks

`PLAN.md` §9 (Phase 4), JavaScript only.

- **Pasted lists, not a bundled catalogue.** The export text of Pokémon TCG
  Live (`4 Pikachu ex SVI 57`), which Limitless and most deck sites also
  give, covers any deck, new or old. `PokemonTCG/pokemon-tcg-data` was the
  other candidate, and it does not hold up: it is deprecated (its API goes
  offline in March 2027), has no licence, and its theme decks stop at
  Sword & Shield's fourth set, so none of the current battle decks are in
  it. A catalogue can be added later on top of the same import.
- **Upstream finds the cards.** The deck CSV import looks a card up by set
  abbreviation and number, and upstream's abbreviations are TCGdex's, which
  are Pokémon TCG Live's set codes (SVI, PAL, MEG and so on). The parser
  maps the few that differ (promo codes such as `PR-SV` → `SVP`) and puts
  basic Energy, however it is written, in SVE by type. So resolving a
  60-card list costs one request, not a search per line.
- **The planned deck is the preview.** Looking the list up creates a planned
  deck and imports into it, then shows that deck: every card, its picture,
  and how many are already owned, with the lines upstream could not find
  listed separately to search for or leave out. Nothing touches the
  collection until "Add". Discarding deletes the deck. The review screen
  has no back button or back gesture, so the deck is never left behind by
  accident. The import is a pushed screen, not a modal: a card opened from
  the review would otherwise be presented as a sheet with no way back.
- **The import is all or nothing upstream.** One unknown card makes it
  write nothing, and report `row N`. The app then imports again without
  those rows, so a list with a typo costs one request more, not a failure.
- **Adding is two requests.** `bulk-add` with every copy, Near Mint, in each
  card's usual variant (the first the catalogue lists, as on a card's page),
  then `convert-to-real`, which reserves those copies. Upstream refuses the
  conversion when a copy is missing or reserved by another deck; the cards
  stay added and the deck stays planned, and the app says so.
- **Decks are under More.** Binders still leave them out. A deck's page
  lists its cards, copies and what is missing; a planned deck can be added
  to the collection from there too, for a deck planned first and bought
  later. Editing decks stays in the web UI.
- **The simulator walkthrough covers it:** the fake server has a planned
  deck with cards missing and a Real Deck, and the walkthrough screenshots
  the list, the planned deck and the paste screen. Looking cards up writes,
  which the fake server refuses, so the review is covered by component
  tests instead.

## 2026-09-29 — Faster Simulator runs

`PLAN.md` §8.2. A run took 35 to 50 minutes, one job doing everything in
turn: prebuild and pods (about 6), the Release app build (13 to 23), then the
walkthrough at the default text size (about 11) and at the largest (about 9).

- **The two text sizes run at the same time, on separate runners.** A
  `simulator` matrix job per size, after a `build` job that hands over the app
  and the walkthrough as one artifact. Two simulators on one runner would
  have been simpler, but a hosted macOS runner has three cores, and the
  walkthrough already has timing-sensitive steps (typing, launch); sharing
  them would make those flakier.
- **The walkthrough runs from its `.xctestrun` file**, so the walkthrough
  runners need no Xcode project, XcodeGen or npm install: the fake server is
  Node alone.
- **The builds travel as a tarball.** Artifacts drop the executable bit, and
  an app without it does not launch.
- **ccache for the native build.** React Native's pods wrap clang in ccache
  when asked (`USE_CCACHE`, and `apple.ccacheEnabled` in the generated
  `Podfile.properties.json`); the workflow sets both on the runner only, so
  the app's configuration, and the phone's build, are unchanged. The cache is
  restored before the build and saved even when a later step fails, under a
  key per run, restoring the newest. Swift is not cached by ccache, so the
  Expo modules still compile each time.
  Until 2026-09-30 it cached nothing (`--show-stats` read 0 calls), most
  likely because React Native's wrapper runs `$CCACHE_BINARY clang` and the
  pods set `CCACHE_BINARY` only as a build setting, which Xcode does not pass
  to the compiler, so the wrapper ran plain clang. The workflow now
  sets it in the environment, and the build step warns when ccache answers
  no calls.
  The workflow also runs on pushes to `main`: caches belong to the branch
  that saved them, and a pull request can restore only its own and `main`'s,
  so without a run on `main` every new pull request started cold. Measured on
  PR #10: 18.6 min to compile before the fix, 5.3 with an empty cache, 2.1
  with a warm one (645 of 645 calls hit).
- **Each walkthrough runner boots its simulator straight after checkout.** A runner's
  first boot does one-off work that once stalled the app when left to the
  walkthrough; setting up the runner now overlaps it. `walkthrough.sh` still
  launches the app once before the test, for the launch timeout.
- **The check keeps its name.** The final job, on Linux, is still called
  `walkthrough`: it compares, reports, approves, and fails if the build, either
  walkthrough or the comparison did.
- **`ci.yml` stays one job.** It takes about a minute, most of it `npm ci`,
  which each parallel job would repeat.

## 2026-09-29 — Auto-capture and library photos

`PLAN.md` §8 (auto-capture) and §8.1 (photos from the library), together so
they cost one iOS build and one AltStore reinstall.

- **vision-camera replaces `expo-camera`, rather than joining it.** Frame
  processors need `react-native-vision-camera` (v5, with
  `react-native-vision-camera-worklets`, `react-native-nitro-modules` and
  `react-native-nitro-image`); two camera libraries would ship two capture
  stacks for one screen. Versions are pinned exactly, since Expo's version map
  does not cover them. vision-camera has no config plugin, so the camera
  usage string is set in `ios.infoPlist`. Its frame worklets run on
  `react-native-worklets`, already there for Reanimated.
- **Edge detection that knows where to look.** No rectangle detector, native
  or bundled: the guide already says where the card should be. On each 640 ×
  480 luma frame the worklet makes a dozen short cuts across each side of the
  guide, finds the strongest change in brightness on each, and counts a side
  when most of them fall on one straight line. All four sides, holding within
  a fifth of the search band for five checks in a row (about half a second at
  ten checks a second), takes the photo. Pure JavaScript, so it is unit-tested
  on made-up frames (`utils/card-detect.ts`). It finds the card, not whether
  it is in focus; the half second of holding still is meant to give iOS's
  continuous autofocus time to settle. To be checked on the phone.
- **One photo per card left in the guide.** After a photo, auto-capture waits
  until the card has been gone for three checks, so a card left on the table
  is not photographed over and over. Turning Auto on takes a card already in
  the guide.
- **Off by default, a switch beside the torch.** The shutter still works with
  it on. While a card is found and held, the guide turns yellow and thicker
  and the hint says "Hold still…"; in a batch, "Got it. Next card" once it is
  taken. The frame output is attached only while Auto is on.
- **Library photos are shrunk, not cropped.** Nothing lined them up with the
  guide, so the model gets the whole photo, down to 1200 px on the long edge
  like a camera photo. iOS's picker runs outside the app and returns only
  what was chosen, so there is no photo-library permission prompt; the usage
  string is there in case iOS ever asks.
- **Only for batches.** Picking is a way to add many photos at once: a
  library button where the tray goes while it is empty, and "Add from your
  photos" in the tray. Without camera access, "Scan photos from your library"
  sends the chosen photos straight off as a batch, since there is no tray to
  collect them in. That button is on the simulator's Scan screenshot, which
  needs approving again.

## 2026-10-01 — Any proxy, not only Cloudflare

`PLAN.md` §6.1. The app assumed Cloudflare Access in front of the server.

- **Three kinds, chosen, not inferred.** A segmented control under the
  addresses: None, Cloudflare (a service token's client ID and secret) or
  Headers (up to five name and value pairs). Before, a blank token meant
  none; a choice is clearer, and lets the form say what each kind is for.
  The form keeps what was typed for every kind, so switching and back loses
  nothing, but only the chosen kind is saved.
- **One proxy per server, sent to both addresses.** As before: the addresses
  are two paths to one server, and a proxy that wants nothing ignores
  headers it was not expecting. A server with a different proxy per address
  would need a proxy per route; not done until someone has one.
- **Custom headers are checked, not trusted.** A valid field name, a value
  on one line, no duplicates, and none the app sets itself or fetch forbids
  (`Authorization`, `Accept`, `Content-Type`, `Cookie`, `Host` and so on).
  Values are shown as masked secrets, like the service token's.
- **Stored format v5.** The server keeps a `proxy` instead of two token
  strings. v4 and v3 items are read once, turned into v5 (a token becomes
  `cloudflare`, a blank one `none`), written, and then deleted, so a crash
  part way loses nothing.
- **`ProxyError`, worded for the proxy.** Renamed from `AccessError`; still
  any non-JSON answer other than a 5xx or 429. Its message names Cloudflare
  Access, "the proxy … check its headers", or, with nothing configured, a
  login page in front that may need credentials adding. The connection test
  heads its failure "Could not get through Cloudflare Access" or "… the
  proxy". The onboarding and Settings screenshots change and need approving.

## 2026-10-02 — Releases with release-please, installed through SideStore

`PLAN.md` §9.1. Production builds were made by hand, kept 14 days as a
workflow artifact, and copied to the phone through AltServer.

- **release-please, not tags by hand.** The commits already follow
  Conventional Commits, so release-please can choose the version and write
  the changelog, and a release is merging its pull request. The cost: that
  pull request is opened with `GITHUB_TOKEN`, so CI does not run on it. It
  changes only the version and the changelog, and CI runs on main after it
  merges. A token of our own would fix it, but is one more secret to rotate.
- **One version, in `package.json`.** release-please's `node` type updates it
  and `app.config.ts` reads it, so the IPA, the tag and the source agree. The
  first release is 1.0.0 (a `Release-As` footer): the plan's MVP is done.
- **Build number from the commit count**, set by the iOS build. It only grows
  on main, needs no state, and a dev build by hand gets a number too.
  SideStore compares it with the source's `buildVersion`.
- **The build is a job of the Release workflow**, calling `ios-build.yml`.
  A release published with `GITHUB_TOKEN` starts no other workflow, so
  `on: release` would never run.
- **SideStore, through a source.** SideStore signs and refreshes on the phone,
  so AltServer no longer has to run on a PC. It reads AltStore's source
  format, so AltStore can use the same file. The source is a release asset
  at `releases/latest/download/source.json`: a fixed address, with nothing
  committed back to the repository and no Pages site. It lists only the
  newest version, which is all SideStore needs to offer an update.
- **The source describes the built app, not the repository.** SideStore
  checks the IPA's version, build number, size and hash, and its usage
  strings, against the source, and refuses a mismatch. So the build saves its
  Info.plist (and entitlements, when there are any) as JSON, and the source
  is written from those (`scripts/release/source.ts`). The script also
  refuses a build whose version is not the release's tag.
- **The IPA is public.** Release assets on a public repository can be
  downloaded by anyone. The build holds nothing about any server or account,
  which this repository never has, so that changes nothing.

## 2026-10-02 — Simulator CI: pinned, locked, and told apart from flakes

A review of the Simulator workflow's first 55 runs found its failures were
mostly the runner, not the app: XCUITest timing out on a slow simulator,
screens caught mid-change, and an app that sometimes could not reach the fake
server after an erase. What changed, and why:

- **Pinned runner, Xcode and simulator** (`macos-26`, Xcode 26.6, iPhone 17
  Pro on iOS 26.5), instead of `macos-latest` and the newest iPhone Pro. A
  new image used to change every screenshot under an unchanged commit, and
  could give the build and the walkthrough different Xcodes. Moving on is a
  deliberate change of the pins and a new approval.
- **`native/Podfile.lock`**, copied in after `expo prebuild`. The `ios/`
  folder is regenerated each run, so pods had no lock, and a new release of
  one (expo-image's SDWebImage, say) could change the build. Not
  `--deployment`: a stale lock after an SDK upgrade resolves what changed and
  says so in the log, rather than failing the build.
- **No quiet build from source.** React Native and Hermes look for their
  prebuilt binaries with one unretried request, and on a failure compile
  everything instead. `scripts/ci/pod-install.sh` treats that as a failed
  `pod install` and tries again.
- **A label other than approve-screenshots gets a concurrency group of its
  own.** In the branch's group, its run (which does nothing) cancelled the
  real one, and its skipped jobs counted as a pass on Renovate's pull
  requests, which are labelled and automerged.
- **Reduce Motion on the simulator and a TZ of UTC for the app**, so images
  appear without a fade and times read the same everywhere.
- **The compiler cache is saved from main only.** The repository's caches
  share 10 GB, and a save from every pull request push evicted main's.

## 2026-10-02 — Search filters and searching a set

- **The catalogue search's filters are upstream's: set, rarity, category and
  type.** Each changes the request, so each is one request, sent at once
  rather than debounced, since a filter is a deliberate tap. A filter alone
  searches, with no text. Artist, HP, rule text, subtype and dex number are
  left out: deck-builder filters that would crowd the screen. So is sort:
  upstream has no newest, sorts numbers as text ("10" before "2"), and on its
  Postgres a descending price puts every unpriced card first.
- **Rarity is matched exactly on the phone.** Upstream's filters are
  substrings, so "Rare" also finds "Ultra Rare" and "Common" finds
  "Uncommon". The rarity still goes upstream to narrow the search, and the
  phone drops the near misses. Where there can be some, pages are 60 cards
  rather than 30, up to three are fetched on their own to fill the screen,
  the count is what has loaded ("12+ cards"), and "Look further" asks for
  more. Exact matching upstream would be better; it would be a change there.
- **The filter values are TCGdex's English ones** (`Pokemon`, `Fire`,
  `Double rare`), matching an English catalogue. Rarities are a fixed list
  plus any other the cached collection has; the collection is never fetched
  for this.
- **Sets are chosen from a sheet with its own search,** not an action sheet:
  there are a couple of hundred. It reuses the Sets screen's cached list.
- **Scan's "search instead" clears the filters,** so they cannot hide the
  card it is looking for.
- **A set's search is on the phone,** over the checklist it already has: no
  requests and no debounce. It matches the name anywhere, ignoring case and
  accents, or the number exactly, with or without leading zeros or a
  "/165". It combines with All, Missing and Owned, and with a rarity filter
  built from the set's own cards, with counts.
- **`FilterButton` moved to `src/components`,** shared by Collection, Search
  and a set's checklist.

## 2026-10-02 — Card grids and segmented controls at the largest text sizes

The simulator's largest-text screenshots showed a set's checklist cut short:
"Mi…" and "O…" for Missing and Owned, the Missing mark broken over two lines
on the card, and names broken mid-word ("Char/ma…") in three columns.

- **Card grids take their columns from the text size** (`useCardColumns`):
  three, two from the largest standard size (about 1.35×), and one from the
  first accessibility size (about 1.65×). Search, a set, a binder and the
  collection's grid all use it. FlashList cannot change its columns in
  place, so the list is keyed on them.
- **In one column a tile is a row** (`CardTile`'s `layout="row"`): a small
  image with the name, detail and Missing or ×2 beside it, as words, and
  nothing cut short. Over a full-width image the marks would cover the card,
  and the image alone would fill the screen. Home's horizontal strips keep
  tiles.
- **Segmented controls stack** at the accessibility sizes, one segment per
  row, still radios with their positions. A third of the screen does not
  hold "Missing" there.
- **Both read the text size once, when the screen opens.** Following every
  change, the largest-size walkthrough found the set and search screens'
  text cut in half after the accessibility audit, which tries other sizes
  for a moment: a list rebuilt for new columns mid-audit appears to have
  been measured at the passing size and drawn at the real one. A size
  changed in Settings now applies when the screen next opens.
- At the default size nothing changes, so the approved screenshots stand.

## 2026-10-03 — Your own photo for a card with no picture

TCGdex has no pictures for some products: on the server, every card of the
McDonald's collections, the trainer kits and the 30th Classic Collection,
and some of the newer Scarlet & Violet promos. Main sets were complete.

- **The owner's own photo, nothing shared.** A card the catalogue has no
  picture of gets "Add a photo of your copy" on its screen, taken with the
  system camera or chosen from the library, and sent with
  `POST /api/collection/{id}/photo`. Upstream keeps it per account, so
  nobody else sees it. Upstream's shared alternative, an image link on the
  catalogue card (`PUT /api/cards/{id}/custom-image`), is left out: it
  changes the card for every account, and any account can set it.
- **Other image sources were looked at and not used.** pokemontcg.io covers
  the McDonald's sets and promos but shuts down on 1 March 2027 (its
  successor, Scrydex, is paid); Limitless TCG states no terms for using its
  images; Cardmarket and TCGplayer have no public image API. Upstream's own
  cross-language fallback (`cross_language_image_fallback`) is on by default
  and found nothing for these cards.
- **Only for a card you own,** since upstream attaches the photo to a copy.
  A card you do not own says so and how to get there.
- **The photo is prepared as a scan photo is** (`prepareScanPhoto`: about
  1200 px, JPEG), with expo-image-picker's camera and library, which the app
  already has with its permissions: no native change.
- **A changed photo gets a new cache key.** The photo's disk cache key
  carries the time it was last changed from this phone, kept in the
  persisted query cache, so a replaced photo is never shown from the old
  copy. Both forget after a week, as does expo-image's disk cache.
- **The walkthrough opens a card with no picture.** The fake server's
  "Pikachu with Grey Felt Hat", a promo, has none, as real promos often
  lack one: its placeholder shows in the grids, and its screen (with the offer of
  a photo) is captured and audited at both text sizes. The camera, the photo
  picker and the upload are not: the simulator has no camera, the picker is
  iOS's own, and the fake server refuses writes. Screen tests cover those.

## 2026-10-03 — No FlashList recycle pool for lists that shrink

The walkthrough once screenshotted a set searched for "char" still showing
Caterpie and Raticate, what "c" had found. FlashList 2.0.2 sends cells past
the end of a list that shrank to its recycle pool, still mounted and still
showing their old items, until it needs them again. `maxItemsInRecyclePool`
of 0 unmounts unused cells instead, on every list whose items can shrink in
place: a set, Search, the collection, a binder, the wishlist, Sets and the
set picker. Cells scrolled off screen are made again rather than reused,
which these lists of a few hundred items do not notice.

## 2026-10-03 — Looking a card up by scanning it

`PLAN.md` §8.2: scanning a card to see its value, without adding it.

- **A third mode on the Scan tab, not a screen of its own.** "Look up"
  reuses the camera, the guide, Auto and the scan flow as they are; only the
  sheet after the match differs. The tab remembers the last mode in
  AsyncStorage (`src/utils/scan-mode.ts`), so someone in a shop stays in
  it. Search has a camera button that opens it (`/scan?mode=lookup`); the
  parameter is dropped once used, so the button works again after the mode
  is changed by hand.
- **No picking when the scan is sure.** When exactly one candidate has the
  number read off the card (`soleMatch`), its result opens straight away;
  "Not this one?" shows the rest. Adding keeps its picker, since a wrong add
  costs more than a wrong look.
- **The price costs one request.** Scan candidates carry no prices, so the
  result fetches the card (`GET /api/cards/{id}`), the request the card's page
  makes, and cached for it. Ownership comes from the cached collection and
  the wishlist only from its cache, at no cost. A look-up is still about
  eight requests with the polling, so about seven a minute at most under the
  shared limit.
- **A look-up's scan is deleted** when the result is left (scan another,
  close, open the card), like any abandoned scan, so look-ups do not collect
  in the web UI's scan inbox. "Add to collection…" goes through the usual
  confirm step and `resolve-and-add` on the same scan instead.
- **The walkthrough reaches Scan by Search's camera button,** so the button
  and the link it opens are tested on the simulator. The look-up result
  needs a photo, and the simulator has no camera, so screen tests cover it
  (`lookup-result.test.tsx`), as they do the add flow.
- **The price is labelled Cardmarket, in euros,** on the result itself, so it
  is not read as pounds at a shop counter.

## 2026-10-03 — A set's checklist is a FlatList

The recycle pool fix above was not enough: a later walkthrough again showed
a set searched for "char" with Caterpie and Raticate, what "c" had found,
in place of nothing (the field, which the screen controls, read "char").
FlashList 2.0.2 can keep cells from before the data shrank on screen, and
its render stack is too intricate to patch without a simulator to check on;
2.3.3, past the version Expo pins, has the same clean-up.

- **The set checklist uses React Native's FlatList,** which renders each row
  from the data it is given, so a narrower search cannot leave old cards
  behind. A set is a few hundred cards at most, well within what FlatList
  scrolls smoothly; the collection's 500-plus card grid stays on FlashList.
  Each tile has a fixed share of its row, as in FlashList, so a short last
  row keeps the grid's widths.
- **The walkthrough checks for the leftover:** after "char" it waits for
  Caterpie to go, as well as Bulbasaur, so a return of the bug fails the step
  with a diagnosis instead of a changed screenshot.
- **The other lists that shrink in place** (Search, the collection, a binder,
  the wishlist, Sets, the set picker) keep FlashList with no recycle pool for
  now; only the set checklist has been seen to show stale cells since.

## 2026-10-10 — Price history, and the decks a card is in

Two additions to a card's page: its price over time, and the decks that list
it.

- **The chart is drawn with `react-native-svg`,** already in the dev client
  for the scan guide, rather than `react-native-gifted-charts`, which the plan
  named. One line, three grid lines and a dot are a page of code, and need no
  new library, no native change and no rebuild.
- **It plots the trend price,** as the rest of the page leads with, or the
  market price on a day with no trend. Zeros are "no price", as everywhere
  else, and are left out rather than drawn as a crash to nothing.
- **One line, one colour, no legend.** The panel's heading names it. The
  price axis is not from zero, since the movement is the point; the top and
  bottom prices are labelled beside it, the first and last days below.
- **Ranges are 1M, 3M, 1Y and All,** offered only when the history reaches
  past the range before, so no two show the same line. Three months is the
  default. Ranges count back from the latest price, not from today, so a
  card whose prices stopped syncing still shows its line, dated.
- **Dragging across shows the price on a day,** as the iOS Stocks app does,
  with a selection tap at each day. A vertical drag that starts on the chart
  still scrolls the page until a drag across has made it a scrub. To
  VoiceOver the chart is one adjustable element: its label is the summary
  (range, first and last price, change, low and high), and swiping up or
  down moves through the days, about a dozen steps end to end.
- **At the large text sizes the axis moves under the plot.** A column
  beside it cannot hold a price there (the walkthrough at the largest size
  showed "€…", and the two days ran together), so from the largest standard
  size up the plot takes the full width, and the days and the range's low
  and high are lines of text under it that wrap. Which layout is fixed at
  the text size the screen opened with (`useLargeTextLayout`): following the
  live size, the next walkthrough drew those lines cut in half after the
  accessibility audit's passing text sizes, as a grid screen once was.
- **The change is green or red with ▲ or ▼,** so it is never told by colour
  alone, and both colours are in the contrast test as text on a panel.
- **One request per card, kept six hours.** The price sync adds a day at a
  time. Pull to refresh on the card's page fetches it again.

- **Which decks list a card needs every deck's cards.** Upstream has no
  lookup by card, and its deck list leaves the cards out. The app keeps one
  index of every deck's cards (`deckContents`), shared by every card's page:
  the list, then each deck. Upstream moves a deck's `updated_at` on every
  edit through the deck endpoints, so a deck whose `updated_at` is unchanged
  is taken from the index rather than read again. After the first time, a
  refresh is one request plus one per deck changed since. Decks are read one
  at a time, to stay inside the shared rate limit.
- **It is kept half an hour,** and made stale by the app's own deck changes
  (import, delete, adding a card, adding to the collection). Changes to the
  collection leave it alone: they change what is owned, not what a deck
  lists. Each deck it reads also fills that deck's own page.
- **The binder endpoints do not move `updated_at`.** A deck edited through
  them (the CSV import, or the web UI's binder views) keeps its old cards in
  the index until something else changes it. The app's own import makes a
  new deck, which is always read; the rest is rare enough to accept.
- **Only the card itself, not other prints of it.** A deck that lists another
  printing of the same Pokémon is not shown. Matching by name would also
  match unrelated cards (every "Pikachu").
- **Shown only when the card is in a deck.** Nothing while the decks load and
  nothing on an error: it is extra, so it never holds the page up. Each deck
  opens its page.
- **The walkthrough's card is in two decks,** with a year of made-up prices,
  so the card screenshots show both.

## 2026-10-10 — Editing decks, and finding wishlist cards for sale

Decks can now be edited from the app, which the prebuilt decks entry left to
the web UI; and a wishlist card can be looked up on eBay, Cardmarket and
TCGplayer.

- **Edit is a mode of the deck's page,** behind Edit in the header, as in
  iOS lists. Each card gets a stepper for its copies, 0 to 99; 0 takes the
  card out. Above the cards are "Add a card", which opens the catalogue
  search in a sheet (the import's "Not found" sheet, now `CardPickerSheet`),
  and Rename, a system prompt. Delete deck is at the foot, behind a
  confirmation. Format and target size are left to the web UI: nothing in
  the app reads them.
- **The stepper sits beside the row, not inside it,** so VoiceOver reaches
  its buttons; the row itself still opens the card.
- **A run of taps is one request.** The copies are saved once they have
  stayed put for 0.6 s, or when editing ends, so 4 → 1 costs one request,
  not three. The page changes at once and goes back if upstream refuses.
  Changes to one deck go one at a time (a mutation scope), so they land in
  order.
- **A Real Deck is edited the same way.** Upstream reserves a spare owned
  copy for each copy added, and refuses (409) when there is none; the app
  then says a Real Deck needs a copy that is not in another deck, and puts
  the number back. Fewer copies, or a card taken out, leave the copies in the
  collection.
- **Every deck edit marks the deck list and the deck index stale,** as the
  import does. The deck endpoints move `updated_at`, so the index reads only
  the deck that changed.
- **The marketplaces are links, not integrations.** They open in the
  marketplace's app if it is installed (eBay's links are universal links), or
  Safari. No request to the server or to the marketplaces, no API keys, and
  they work offline.
- **eBay searches the phone's own region's site** (ebay.co.uk for a phone set
  to the UK), for local prices and postage, and ebay.com elsewhere. The query
  is "Pokemon", the name and the number as printed ("Pikachu ex 057/198"),
  which is how listings are titled; a card with no set size names the set
  instead. TCGplayer gets the same query without "Pokemon".
- **Cardmarket opens the card's own product page** when TCGdex gave upstream
  its product id (`cardmarket_products`), as upstream's web UI does, preferring
  the ordinary print over a first edition or special foil; otherwise it
  searches by name, set code and number.
- **They are in the wishlist's hold sheet,** with Remove, and in VoiceOver's
  Actions rotor. A line under the total says so, since holding is otherwise
  hidden.

## 2026-10-11 — Finding any card for sale, from its page

The marketplace links started on the wishlist, but nothing about them is
about the wishlist: a card searched for, one being priced, a spare one being
sold, all want them. They are now on every card's page and on the scan
look-up's result too.

- **"Find for sale" is a button,** under the price history on the card's page
  and under the wishlist and open buttons on a look-up's result, opening the
  same three choices in an action sheet (`FindForSale`). A button needs no
  hint to be found, as the wishlist's hold sheet does. The hold sheet stays,
  as a shortcut.
- **The set comes from what is already cached.** The card endpoint names only
  the set's id, and the queries want its size ("057/198") and code. The set
  is taken from an owned copy, an earlier search, then the sets list, in that
  order, and never fetched (`useSetRef`). With none of them, the search is
  the name and the number, and Cardmarket still opens the card's own page
  when its product id is known.

## 2026-10-11 — Sealed products, stage 1: the purchases

Upstream tracks sealed products as purchases typed in by hand (see API.md):
no catalogue, no market price. The first stage lists them, shows each one,
and adds, edits, opens, sells and deletes them. Linking what came out of an
opened one, which is what gives it a value, is stage 2 (PLAN.md §9.2); the
web UI does it meanwhile, and the app shows the result.

- **One request for everything.** `GET /api/products/` returns every product
  with its pulls and history, so the list, each product's page and the
  totals all come from it. The totals are summed as upstream's summary sums
  them (a product with no value counts as what was paid), rather than a
  second request to `/api/products/summary`. A product's page reads the
  list, not `GET /api/products/{id}`.
- **Changes to the collection mark products stale,** as they do everything
  else that shows owned cards: a product's pulls are collection copies.
- **The form follows upstream's rules rather than meeting them as a 409.**
  A product with pulls or history is opened, and offers no status or sale; an
  opened one cannot be sold sealed, so the sale fields are only there for a
  sealed one; a sold one switched to opened has its sale cleared. Clearing a
  sale says "sealed" outright, or upstream would put the product in review.
  One in review is settled on its page ("It was opened" or "Still sealed"),
  not by the form. The checks are a tested function (`readProductForm`).
- **Several identical ones are one request** to `POST /api/products/batch`,
  each its own product, as the web UI makes them. The list shows each one;
  grouping a batch can come later if long lists make it worth it.
- **Amounts are in euros,** as upstream stores them and as every price in the
  app is. The web UI converts from its display currency on entry; the app
  has no currency setting to convert from.
- **Dates are typed, YYYY-MM-DD,** defaulting to today. A native date picker
  would be a new native dependency, and so a new dev client, for one field;
  the format is checked, and so is "not in the future".
- **Text fields can now show an error** in place of their hint, with a red
  edge, and VoiceOver reads it as the field's hint.
- **No product pictures yet.** Upstream serves a typed-in image address
  through `/api/images/product/{id}`; the app would have to load it through
  Cloudflare Access with the session's headers, as it does card photos.
  Left until a product's page has more to show.

## 2026-10-18 — The binders a card is in, editing binders, and printing details folded away

A card's page now says which binders hold it, as it does for decks; a
binder can be edited from its page, as a deck can; and the printing details
start folded away, since most copies have none.

- **Which binders hold a card is an index, like the decks'.** Upstream has
  no lookup by card, so the app reads every binder's cards
  (`binderContents`), shared by every card's page and kept half an hour.
  Upstream does not move a binder's `updated_at` when its cards change, so a
  binder is read again when its `card_count`, `unique_card_count` or
  `updated_at` (which a rename moves) in the binder list has changed. A swap that keeps both counts, made in the web
  UI, is missed until something else changes; the app's own binder changes
  drop that binder from the index, so it is always read again. After the
  first time, a refresh is the binder list plus one request per binder
  changed since. Each binder read also fills that binder's own page.
- **The panel is the decks' panel,** one component for both (`card-lists`):
  each binder's colour, its kind and copies, opening its page. Binders come
  before decks: they have a tab, decks are under More. Nothing while they
  load or on an error.
- **Edit is a mode of the binder's page,** behind Edit in the header, as for
  decks. The tiles become rows with a stepper for each entry's copies, 0 to
  99, saved after 0.6 s; 0 takes the entry out (the copy stays in the
  collection). The stepper row is now one component, `EditableCardRow`,
  shared with decks. Above the cards are Add a card, Rename and Colour;
  Delete binder is at the foot, behind a confirmation.
- **A collection binder takes owned copies only.** Add a card searches the
  catalogue, then asks which owned copy goes in when there are several, as
  "Add to binder" on a card's page does (now one hook,
  `useAddCardToBinder`); a card not owned says so. More copies of an entry
  than are owned and spare is a 409, and the number goes back.
- **The colours are the web UI's eight,** named in an action sheet, with the
  current one marked. A colour set elsewhere is kept until another is
  chosen. Description, type and public sharing are left to the web UI:
  nothing in the app reads the description, and upstream will not change a
  binder's type once it has cards.
- **Printing details fold away under one row** that names what is chosen
  ("None", or "Stamped, Staff"), with a chevron, in "Add copies", editing a
  copy and the scan's copy details. Tapping it opens the chips. It is a
  button with its expanded state, so VoiceOver says both.

## 2026-10-18 — Camera photos follow the screen, not the phone

- **The camera's output orientation comes from the interface.**
  VisionCamera tags photos with the phone's physical orientation by default.
  Held tilted down over a card on a table, the phone can read as landscape
  while the app, locked to portrait, still shows a portrait preview and
  guide; the photo came out sideways, and the guide's portrait crop cut a
  strip across the card. With `orientationSource="interface"` the photo is
  always portrait, like what the screen shows. Auto-capture's frames already
  coped with either (`guideInFrame`).

## 2026-10-20 — Swiping through a batch's photos

- **The opened photo is one page of a horizontal pager,** so checking thirty
  matches is a swipe each, not Done, tap, Done. It is a `FlatList` with
  `pagingEnabled`, not a native pager: JavaScript only, so no new dev
  client. The header has previous and next arrows and "3 of 30", for
  VoiceOver and for anyone who does not think to swipe; off-screen pages are
  hidden from VoiceOver.
- **It pages through the photos that can be opened:** read, and not yet
  added or skipped. The open one stays in the list while it is open, so a
  photo handled in the web UI meanwhile does not vanish under the finger;
  when photos before it come or go, the pager keeps it on screen.
- **Skipping a photo, or reading it again, moves on** to the next one (or
  the one before, from the last) instead of closing the sheet.
- **Only the photo looked at fetches upstream's copy.** The pages either
  side are drawn ready for a swipe, but a `ScanPhoto` asks for the server's
  image only once its page has been on screen, so swiping costs a request
  per photo seen, as tapping did, and only when the phone's copy is gone.
- **Only the photo tapped opens straight into a search** when it has no
  candidates. Swiping onto one shows "Search for it" instead, so a swipe
  never brings up the keyboard. The pager dismisses the keyboard when
  dragged.

## 2026-10-20 — Creating binders

- **Add in the Binders tab's header,** and in the empty list, opens a form:
  a name, the kind (Collection or Planned, with a line saying what each
  holds) and a colour. Description, icon and public sharing stay in the web
  UI, as for editing. Decks are made from More → Decks, so the kinds offered
  are the two binder kinds only.
- **The kind is chosen once.** Upstream will not change a binder's type once
  it has cards, so the form says what each kind is for rather than leaving
  it to be fixed later.
- **The colours are the web UI's eight,** as chips with a swatch beside each
  name (`Chips` takes an optional swatch), red first, as upstream's default.
- **One request.** `POST /api/binders/` returns the binder, which fills its
  page, so the app opens it without reading it again; only the binder list
  is refreshed. An empty binder holds no card, so the index of which
  binders hold a card is left as it is.
- **The simulator walkthrough covers the form;** creating writes, which the
  fake server refuses.

## 2026-10-20 — The wishlist button takes a card off again

- **One button that says what it will do:** "Add to wishlist" until the card
  is on the wishlist, then "Remove from wishlist". A disabled "On your
  wishlist" said where the card was but left no way back short of finding
  it in the wishlist; a button labelled with its action says both, since
  "Remove" only shows for a card that is on it. One `WishlistButton`, on a
  card's page and a look-up's result.
- **No confirmation.** Removing is optimistic and undone by adding again,
  which costs one tap, as in the wishlist's swipe.
- **The card's page reads the wishlist** to know, one request kept half an
  hour, shared with the Wishlist screen and every card. A look-up still
  reads it only from the cache, so it costs no request; a card added there
  without the wishlist cached says "On your wishlist" and cannot be taken
  off from the result.
- **An added card goes straight into a cached wishlist** from upstream's
  reply, so it can be taken off again before the wishlist is read back.

## 2026-10-20 — The wishlist as a grid

- **A list or a grid, switched in the header** with the collection's button
  ("Show as grid", "Show as list"). The grid is the collection's: `CardTile`
  in `useCardColumns` columns, one column of rows at the accessibility text
  sizes. Each tile has its price, or "No price". How many are wanted, when
  more than one, is the collection's ×N badge on the card (VoiceOver: "2
  wanted"): "· 2 wanted" after the price did not fit a third of the screen.
- **The grid has no swipe.** Holding a tile offers the same actions as a
  row (find it for sale, Remove), as does VoiceOver's Actions rotor; the
  header's hint says so in the grid.
- **The choice is remembered,** in AsyncStorage like the Scan tab's mode.
  The collection's toggle is not, yet; the wishlist opens as a list until
  the grid is chosen.

## 2026-10-21 — A scan's candidates as a grid

- **"Which one is it?" is a grid,** in the columns a card grid uses (three,
  two at the large text sizes), and one row per candidate at the
  accessibility sizes, the picture beside its name, as `CardTile` does. All
  of them show at once: there are eight at most, so nothing hides off the
  side of the screen. The same on the Scan tab and in a batch's photo.
- **A wrapping view, not a list.** The candidates were a horizontal
  `FlatList`. Inside the batch's horizontal pager it stacked its tiles one
  per line at a fixed width; the simulator screenshot of the opened photo
  shows it, and it was approved without that being noticed. Eight tiles need
  no virtualisation, and a plain view nests in any list.

## 2026-10-25 — Collection: duplicates, cards in no binder or deck, and folding filters

- **Two on/off chips, Duplicates and Not in a binder or deck,** in their own
  row under the pickers, so they combine with each other and with set,
  rarity, variant and search: loose duplicates are the trade pile. A first
  try made them one "Show" pull-down, which fitted the row but allowed only
  one; an action sheet cannot pick several. A chip is a switch to VoiceOver,
  as the Scan tab's Auto pill is.
- **The pickers, sort and chips fold away** behind a Filters button in the
  header, beside the grid/list toggle, and start folded: browsing is the common case, and two rows of controls push the grid down the screen. The search field stays, as searching is the
  most used of them. The button's symbol fills while a filter is on, as in
  Mail and Files, with a count badge on iOS 26; VoiceOver hears "Show
  filters and sort, 2 on". Sort is not counted: it hides nothing. The badge
  is drawn in the accent, dark on yellow: iOS's own white on red nearly
  failed the Simulator's contrast audit at the largest text size.
- **A Clear button by the count** whenever anything is filtered, search text
  included. With the filters folded away it is also where one shows as on,
  and it undoes five controls in one tap. Its frame is a whole 44 pt tap
  target, reaching into the gaps around the count's line: the audit
  measures the frame, not `hitSlop`, and failed it at 35 by 18.
- **The walkthrough opens the filters** and turns Duplicates on for
  `collection-filters.png`, then clears and folds them, so the grid and
  list screenshots are the screen as it opens.
- **Not a side drawer or a filter sheet, yet.** A drawer is an Android
  pattern iOS has none of. A sheet over the grid (Photos, Mail) would need a
  sheet route or a library and hides the results being narrowed; worth it
  if the filters outgrow two rows. A native header menu with checkmarks
  (`UIMenu`, which expo-router's header items support) suits the toggles and
  sort, but not a list of a hundred sets.
- **A duplicate is a printing owned more than once:** the same card in the
  same variant, counted across entries, so two Near Mint and one Played copy
  are duplicates, but a Normal and a Reverse Holo are not. Upstream's
  `/api/analytics/duplicates` is untyped and a request; the cached
  collection answers it for nothing.
- **"In a binder or deck" means a collection binder or a Real Deck,** the
  two that hold owned copies. A card only planned binders or decks list is
  still loose. It is per card: a card with one copy in a binder and spares
  in a box is not shown (Duplicates finds the spares).
- **The binder and deck indexes are read only once that is switched on.**
  They are the card page's (`useBinderContents`, `useDeckContents`), costing
  a request a binder or deck the first time. Pulling to refresh reads them
  again too while the chip is on.

## 2026-10-28 — Upstream 1.55.1

The addon now runs upstream 1.55.1, so `openapi/` holds its spec in place of
1.51.0's. The typed spec barely moved (a `GET /api/settings/currencies`, and
the exports' `exchange_rate` parameter gone); the changes that matter are in
untyped responses.

- **The spec was exported from upstream's source at the tag,** with its
  pinned requirements on Python 3.11, because the session's network could
  not pull the image's layers. Done the same way, 1.51.0 came out byte for
  byte as committed, so it is the spec the image would give.
- **A 409 on a collection row linked to a sealed product** now carries
  `{ code, message, product_sources }` rather than a string. The client
  shows the message and names the products ("Linked to …"), and still reads
  the string from an older server.
- **A scan candidate's picture can be a custom image on any host,** and the
  app loads it directly, as upstream's web UI does. Telling a custom address
  from catalogue art by its host was tried and dropped: catalogue art is not
  always on TCGdex's CDN (the simulator's fake server serves its own), and
  those pictures then went through the image proxy, a request each.
- **The persisted cache's buster stays `pokecollector-1.51.0`.** Nothing it
  holds changed shape; a new one would make every phone fetch everything
  again for nothing.
- **Not taken up yet:** display currency (`/api/settings/currencies`,
  `/api/settings/exchange-rate`, the `currency` setting; amounts are still
  stored in euros) and `product_sources` on search results' `owned_items`.
  Collection entries have carried `product_sources` since before 1.51.0, so
  a card's page can say which product a copy came from without either.

## 2026-11-11 — Upstream 1.56.0

`openapi/` now holds 1.56.0's spec in place of 1.55.1's, exported from
upstream's source at the tag on Python 3.11 with its pinned requirements, as
for 1.55.1: this session had no Docker. Exported the same way, 1.55.1 came
out byte for byte as committed. The only upstream backend changes are the
holo effects (`api/cards.py`, `api/images.py`, `api/settings.py`,
`schemas.py`), so the typed diff is small and asked nothing of the app:

- `GET /api/images/card/{id}/fingerprint`, new, not used (see "Holo shimmer").
- `lang` on `CardBase`, and `tcg_card_id` on `GET /api/cards/{id}` (an
  untyped response, so not in the diff). Neither is needed yet.
- A per-user `holo_effects_enabled` setting, default `"false"`.

**The addon still runs 1.55.1** until `ha-addons`' `pokecollector/Dockerfile`
moves. Nothing breaks there: the setting is a 404, read as off, and writing
it stores it as an ordinary user setting that 1.55.1's web UI ignores. The
persisted cache's buster stays `pokecollector-1.51.0`: nothing it holds
changed shape.

## 2026-11-11 — Holo shimmer

Upstream 1.56.0's "Advanced Holo effects" lay a moving foil over a card's
art in the web UI. The app has its own, on a card's page only.

- **Our own drawing, not upstream's.** The web UI's effects are
  pokemon-cards-css (GPL-3.0) with its textures, driven by a hand-made mask
  and foil map per card, which upstream fetches from a design publisher on
  its author's host after checking the art's fingerprint. None of that is
  used or copied; the app is Unlicensed, and that CSS would not run in React
  Native anyway. Upstream's code was read only for its behaviour: which
  cards, which variant wins, how motion is calibrated, and when it stops.
- **Which cards.** As upstream: a Holo or Reverse Holo copy, the reverse
  winning when both are owned; Normal and First Edition get nothing, and
  nor does a custom card or the owner's own photo. Upstream needs an owned
  copy; the app also shimmers a card not owned when the catalogue lists only
  foil printings (`defaultVariant` is Holo), so an Ultra Rare looks like one
  in search.
- **Five looks, not twenty.** Upstream's foil profile comes from each card's
  design. Without designs the app picks from the variant and rarity:
  `reverse` (fine stripes) for a reverse holo; for a holo copy `holo` (one
  soft band, upstream's `swholo`/`cosmos`), `sparkle` (band and glitter, its
  V, VMAX, VSTAR, full-art, radiant and shiny profiles), `rainbow` (its
  rainbow, rainbow-alt and amazing) or `gold` (its secret-rare gold, which
  Scarlet & Violet calls hyper rare). An unknown rarity gets plain holo.
  `src/utils/holo.ts`.
- **No new dependency, and no native build.** Skia and `expo-sensors` are
  not installed. Reanimated, already in the build for expo-router, has
  `useAnimatedSensor`, which reads Core Motion's gravity vector on the UI
  thread; `react-native-svg`, already there for charts, draws the gradients.
  Device motion needs no permission and no `Info.plist` key.
- **Cheap per frame.** The layers are drawn once and only moved: each
  reading updates a transform and an opacity on the UI thread, and React
  does not render. The smooth bands are drawn at a quarter size (stripes at
  half) and scaled up, so their bitmaps stay small on older phones. The card
  also leans up to 6°.
- **Calibration** follows the phone: "level" drifts towards how it is held,
  over a couple of seconds, much as upstream recalibrates after a steady
  hold, so reading on a table or lying down needs nothing.
- **When it stops.** No effect, and no sensor, with Reduce Motion on, while
  the card's screen is not focused, or while the app is not active
  (`inactive` too: Control Centre, the app switcher). The sensor component
  is mounted only while all hold; unmounting it unregisters Core Motion.
- **The setting is upstream's,** per account, so it matches the web UI:
  `GET`/`POST /api/settings/holo_effects_enabled`, a Settings → Cards switch.
  Read once per launch for each account used, from Home with the startup
  data, then never stale until the next launch; a card's page only reads the
  cache, so it never costs a request, even if Home's read failed. Written
  optimistically. Not `GET /api/settings/`, which is every setting, the
  Telegram bot token among them.
- **No fingerprint check.** `GET /api/images/card/{id}/fingerprint` lets the
  web UI make sure a hand-made design matches the art under it. The app has
  no per-card designs to misalign, and loads art from TCGdex directly, so the
  hash of the proxy's copy would not even describe what is on screen, at a
  request per card. Worth revisiting only if the app ever uses upstream's
  designs.
- **Colours are decoration,** like `border`: no contrast minimum. The
  Settings switch's tracks are in the contrast test.
- **Not tested on a phone here.** The looks were checked by rendering the
  same gradients and blend modes in Chromium; on the phone, check the blend
  over real art, the frame rate on the oldest iPhone to hand, and that the
  sensor stops (Xcode's energy gauge) when the page is left.

## 2026-11-25 — Upstream 1.59.0

`openapi/` now holds 1.59.0's spec in place of 1.56.0's, the version the
addon's Dockerfile pins. Exported from upstream's source at the tag on
Python 3.11 with its pinned requirements, as for 1.55.1 and 1.56.0: Docker's
client is installed here, but no daemon runs. Exported the same way, 1.56.0
came out byte for byte as committed. The type diff broke nothing; it adds the
endpoints the next changes use (bulk removal, releasing assignments, product
unlinks, the artist checklist and directory) and some the app leaves alone.

- **Removing a copy in a binder or deck is now an object 409.** Since 1.57.0
  `DELETE /api/collection/{id}` is upstream's bulk removal for one id, so
  a copy in a collection binder or Real Deck answers
  `collection_assignment_conflict` with its blockers and the resolutions
  that would clear them, where it used to be a sentence. A copy linked only
  to a product keeps `collection_product_link_conflict`. The client now
  names the binders and decks after the message, as it already named
  products, and keeps the whole object on the error (`ApiError.detail`), so
  a screen can offer upstream's resolutions without the client having to
  know about them. That is what the bulk removal and release flow will read.
- **The fixtures are upstream's own answers,** captured by running its
  `tests/test_bulk_removal.py` harness against SQLite, not hand-written from
  the code, so a test of the shape is a test against what 1.59.0 sends.
- **The persisted cache's buster stays `pokecollector-1.51.0`.** The new card
  and set fields are optional and additive; nothing cached changed shape.
- **Not taken up:** Web Push (`/api/push/*`; the app is not a browser),
  `GET /api/collection/offline-manifest` (the persisted collection already
  covers offline reading, and its image URLs go through the image proxy, a
  request each), `GET /api/cards/{id}/valuation` (a request per card) and
  `translated_name` on sets (shown in the web UI's set overview; worth
  taking up with display languages).
- **Not 1.60.0.** Upstream has released it, but the addon pins 1.59.0, and
  the app is typed against what the addon runs. (Superseded: see
  "Upstream 1.66.1", 2026-12-10.)

## 2026-11-25 — TCGplayer prices when Cardmarket has none

Upstream 1.58.4 (Git-Romer/pokecollector#476) values a card from
TCGplayer's market price when Cardmarket has none, so the web UI's totals
moved and the app's did not.

- **The same rule, in the app's own code.** `priceQuote` in
  `src/utils/pricing.ts` is upstream's `effective_price_quote` at 1.59.0:
  Cardmarket first, unchanged; then, for an English card, or a German one
  the server allows, the matching variant's dollar price times the rate
  upstream saved with it. No borrowing between editions or finishes, and no
  rate means no price, never dollars read as euros. Upstream's
  `TcgplayerValuationTests` are ported case for case
  (`src/utils/__tests__/pricing.test.ts`). `cardValue` now returns its
  amount, so every total the app sums (collection, wishlist, sorting by
  value) moved with it.
- **Not `GET /api/cards/{id}/valuation`.** It answers the same question with
  a request per card, which a grid of cards cannot afford.
- **Labelled wherever it shows.** A TCGplayer price is an English-market
  estimate, not a Cardmarket price. Where there is room (a card's page, its
  owned copies, a scan look-up) it says "TCGplayer, converted from $4.00";
  on a tile or a row, which have no room, it reads "≈€3.60". VoiceOver hears
  "€3.60, a TCGplayer estimate converted from $4.00" rather than "almost
  equal to". The web UI's equivalent is FallbackBadges' amber
  "Price TCGplayer (EN)"; amber is the app's accent and action colour, so
  the app uses words, not a colour.
- **On an older server nothing changes.** The fields are absent and read as
  no price. They are read leniently, since a card failing to parse over a
  fallback price would hide it.
- **The persisted cache's buster stays.** A cached card simply lacks the new
  fields until it is fetched again.
- **The set checklist** now prices with the same rule. It used
  `price_trend ?? price_market`, which let a zero trend hide a market price.

## 2026-11-25 — Safe retries with Idempotency-Key

Upstream 1.58.0 (Git-Romer/pokecollector#474) stores the answer to
`POST /api/collection/`, `POST /api/wishlist/` and
`POST /api/cards/recognize/jobs` under an `Idempotency-Key`, so a write
whose answer was lost can be sent again without adding twice. Until now the
app never resent a write: adding a card twice is worse than an error.

- **One key per user action,** minted where the action starts: each call of
  `addToCollection`, `addToWishlist` or `createScanJob` is one action
  unless the caller passes a key. Every retry reuses it with the same body;
  a different body never gets an old key. 32 characters, from
  `crypto.getRandomValues` where Hermes has it.
- **The client retries, not TanStack Query.** Mutations keep `retry: false`:
  a mutation retry calls the mutation function again, which would mint a new
  key. The client resends after a lost answer, a 5xx, a 429 (after its
  `Retry-After`, at most 30 s, as someone is waiting on the button) and
  upstream's 409 `idempotency_in_progress` (after 2 s), three times at most.
  The UI sees one slower success or one error.
- **Only to a server that honours the key.** Upstream asked for no gating,
  and the headers are not gated: a server before 1.58.0 ignores them.
  Resending is: such a server would add the card again. Upstream's own
  `services/api_info.py` says a backend without `idempotency-v1` "must never
  receive a replay", and `GET /api/health` lists that feature. The app asks
  it only after a keyed write has failed, once per session, so the usual
  path costs nothing. A 404 or an answer without the feature is "no", and
  the write fails as it always did. No answer is "not yet": the client waits
  and asks again, without resending.
- **`X-Expected-User-Id`** is sent from the login's `user.id`, or
  `/api/auth/me`'s when the token came from the connection test. Before
  either, it is left out, as upstream allows. A 409 `wrong_account` says
  "This was sent for a different account than the one signed in, so
  nothing was changed." It cannot happen today, since each account has its
  own client and token; it is for the queued writes to come.
- **`Idempotent-Replayed: true`** is an ordinary 200 with the first answer:
  the client takes it as success without looking at the header.
- **No queued offline writes yet.** This is their foundation; see
  `PLAN.md` §7.2.

## 2026-11-26 — Artist pages

Upstream 1.59.0 (Git-Romer/pokecollector#472) added an artist checklist and
an artist directory. The app has both.

- **Where they are reached.** The illustrator, new on a card's page ("Illustrated by
  …", a link), opens that artist's checklist; Sets has an Artists button
  for the directory. Not Search: its header already carries the filters,
  and Sets is where checklists live.
- **The checklist is the set checklist's grid,** with the same tiles, owned
  and missing, the artist's progress and what the missing cards would cost.
  "Missing only" is a segmented control like the set's, but sent upstream
  (`ownership=missing`) rather than filtered on the phone, because an
  artist's list is paged: a prolific illustrator has hundreds of cards.
  Pages of 60 load as the grid nears its end (`useInfiniteQuery`), and the
  previous answer stays up while the other filter loads, so the toggle
  does not vanish under the finger.
- **Exact names.** The checklist asks with `artist_match=exact`, since the
  name came from a card or the directory; `contains` would fold "Ken
  Sugimori" into "Ken Sugimori, Kagemaru Himeno".
- **The directory searches upstream**, 400 ms after typing stops, as the
  catalogue search does, most complete first, 50 a page. Each row shows the
  artist's most valuable card from `preview_cards`, loaded from TCGdex like
  every other card image.
- **Zod at the boundary.** Both answers are untyped dicts in the spec. The
  schemas were checked against upstream's own answers, captured from its
  `tests/test_artist_index.py` catalogue (`src/api/__tests__/artist-fixtures.ts`).
- **On an older server** the first 404 is remembered for a day, per account,
  in the persisted cache (`useArtistsAvailable`). Meanwhile the illustrator
  is plain text and Sets has no Artists button, so no request is spent
  finding out again; the queries never retry a 404. A day later the links
  return, in case the server has been updated. Asking `GET /api/health` for
  the version first would cost a request on every launch to save one on an
  old server.
- **Cache.** Thirty minutes stale, like a set's checklist, and invalidated
  with it when the collection or wishlist changes.
- **The fake server's 151 subset** now has three made-up illustrators, so
  the walkthrough shows the directory and a partly owned artist.

## 2026-11-26 — Bulk removal, and freeing what blocks a removal

Upstream 1.57.0 (Git-Romer/pokecollector#456) added atomic bulk removal for
the collection, a binder and a deck, and a 409 that says exactly what holds
a collection entry back (a collection binder, a Real Deck, a product) and
how to free it. The app has both.

- **Select, then one action.** Collection, a binder and a deck have a
  Select button in the header, as Photos and Files do. While choosing, a tile or
  row is a checkbox (`accessibilityRole="checkbox"`, checked or not, with a
  check mark drawn so it never rests on colour alone), the header offers
  Select all and Done, and a bar at the bottom says how many entries and
  copies are chosen beside Remove (Collection) or Take out (a binder, a
  deck). Up to 500, upstream's limit; Select all refuses past it and says
  so. Choosing ignores cards filtered away, rather than removing ones not
  on show.
- **The confirmation counts entries and copies**, and says what stays:
  "They stay in your collection" for a binder, "Your collection doesn't
  change" for a deck. The wording follows upstream's web UI, shortened for
  an iOS alert.
- **One conflict sheet, app-wide.** `RemovalConflictSheet` lives in the
  root layout, opened through a small store (`utils/removal-conflict.ts`),
  so the bulk removal and a single copy taken to 0 on a card's page (which
  1.57.0 refuses the same way) share it.
  - It lists each blocked entry and what holds it.
  - It offers upstream's own resolutions, each behind a destructive
    confirmation: "Take out of binders and decks" sends the 409's release
    body as it came, so upstream can tell if anything changed; "Unlink from
    products" only when upstream's resolution says `can_execute`. A link with
    sale or trade history gets a sentence pointing to the product instead.
  - "Remove from collection" stays disabled until nothing holds the copies,
    then sends the same removal again.
  - `collection_assignments_changed` replaces the list, says it changed, and
    asks for every confirmation again.
  - Upstream's web UI (`useBulkRemoval.js`, `BulkRemovalToolbar.jsx`) is
    the model for the steps.
- **Older servers.** A plain 404 from a bulk route means the route does not
  exist; Select is then hidden for a day, as artist pages are after theirs
  (`use-server-feature.ts`, now shared). A 404 with an object `detail` is a
  1.57+ server saying an entry is gone, and is shown as an error, not taken
  for an old server. A single copy taken to 0 on an older server still gets
  its string 409 as a toast, as before.
- **Not the single unlink.** `DELETE /api/products/{id}/cards/{pc}` with its
  `expected_*` guard would unlink one link; the bulk route does one as well,
  atomically, from the same resolution body.
- **The list starts again when choosing starts or ends.** In a list, or
  one-column tiles, the check sits beside the card rather than over it, so
  the text narrows and a long name wraps. FlashList 2.0.2 did not re-measure
  a row that grew in place: the first approved `collection-select.png` had a
  row's price beside its name and the next row's count adrift. Collection
  and a binder now key the list on choosing there, as the binder already
  does for editing. The cost is that Select and Done return to the top of
  the list. Grids are left alone: there the check covers the tile's corner
  and nothing changes size.

## 2026-11-26 — Send every request at least once, whatever NetInfo says

TanStack Query is told about the connection by NetInfo
(`src/session/query.tsx`). With its default network mode, `online`, a query
or mutation started while NetInfo reports no connection is paused: it is
never sent, and waits for NetInfo to report one again. NetInfo's own
documentation says the iOS Simulator can miss network-change notifications,
and a phone could be left the same way.

This was first made to fix a Simulator walkthrough failure, a screen that
opened on "Loading" and never asked the fake server for anything. **It did
not fix that**: the failure still happens with this change, so the cause is
elsewhere (see "Logging where walkthrough requests stall" below). The change
stays because it is the better default on its own merits.

Queries and mutations now use `offlineFirst`: the first attempt is always
sent, and only retries wait for a connection. It suits this app anyway: the
server is often on the home network, where iOS's idea of "connected" says
little about whether it answers, and sending is the only real test.

- **Requests:** no more than before. Offline, a screen costs at most the one
  failed attempt, and its retries wait.
- **What stays on NetInfo:** the "offline" hints that disable adding while
  there is no connection (`useIsOnline`), and the re-probe of primary and
  fallback addresses on a network change.
- **Mutations:** an add while offline is sent once and fails with the
  network error, rather than sitting paused with no feedback. That is the
  behaviour the app's toasts already expect.

## 2026-11-26 — Logging where walkthrough requests stall

The Simulator walkthrough fails now and then because a request never
reaches the fake server: a screen opens on "Loading" and stays there, or
sign-in times out with nothing in the server's log. It is not TanStack
holding the query (`offlineFirst` above rules that out), not the persisted
cache restoring (that happens once, at launch), and not the fake server
losing it (it logged every request it had read in full). Neither side's
output said where the request stopped, so CI now records both ends:

- **The fake server** logs each connection opening and closing, each TLS
  handshake that succeeds or fails, and each request as soon as its headers
  arrive as well as when it is answered. Every line has the time and the
  client's port, so one connection can be followed from start to end.
- **The walkthrough** streams the app's own log from the simulator
  (`log stream`, the app's process, info level) into `<size>-device.log` in
  the run's artifact. That includes iOS's networking: when each request
  starts, which connection it takes, and how it ends. A failed walk prints
  the network and console lines in its job log, after the server's.

No app code changes, and nothing is logged on a phone.

**What it found**, on this change's own run: the request is sent, and stalls
in the TLS handshake on a new connection while iOS checks the fake server's
certificate. After 20 s the app's timeout cancels it (`CERTIFICATE_VERIFY_FAILED`
in the app's log, "certificate unknown" in the server's). Requests on
connections already open went through, which is why the screens before it
loaded.

Keeping TLS sessions resumable for an hour (`sessionTimeout`), so that fewer
connections need the check, did not stop it. Printing trustd's own log found
when it starts: some minutes after boot (7 to 13 in the runs read), the
freshly erased simulator's trustd fetches a trust store update from Apple's
asset servers (the `PKITrustSupplementals` asset) and moves its pinning
database from version 121 to 131 (`Pinning database should update`). Every
handshake before the update succeeded; from about a minute after it, every
new one failed with "certificate unknown", to the end of the walk. Each failed
walk read shows that sequence. The same trustd also downloads Apple's
revocation database from `valid.apple.com`, from scratch
(`validupdate … version=0`), and in some runs its database was locked while
it wrote (`database is locked`), which delays checks further.

**The fix:** the Simulator job points the update hosts at localhost in the
runner's `/etc/hosts` before booting the simulator, which uses the runner's
resolver, so both downloads fail: `valid.apple.com` for the revocation data,
and `mesu.apple.com`, `gdmf.apple.com`, `updates.cdn-apple.com` and
`appldnld.apple.com` for the asset. The fake server's certificate comes from
a throwaway CA that neither update covers, so nothing the walkthrough checks
changes. Every walk prints trustd's update lines and counts the pinning
database updates, the `database is locked` lines and the failed handshakes, so
the block keeps being checked.

Blocking `valid.apple.com` alone was tried first. One run passed, with no
asset download in either walk; on the next, the asset arrived, the pinning
database updated, and the walk failed the same way, with no locked database.
The session change stays: it is harmless and means fewer checks.

This is the CI simulator only. A phone checks a real server's certificate
against the system's, with its revocation data long since downloaded.

## 2026-11-27 — Walkthrough: focus by label, and a price history that lands in place

Two walkthrough failures that were not the app's:

- **Typing stopped after one character.** `type()` retries a field one
  character at a time and checks before each that the field still has the
  keyboard. `hasFocus()` matched the focused field to the field by frame.
  While the keyboard opens, the form scrolls, and two queries a moment apart
  disagree on the frame, so every retry stopped after the first character:
  the username held "a" and was still focused. It now matches by label, which
  is unique on every form; a field without one falls back to the frame.
- **`card-price-history.png` moved from run to run.** `bringToTop()` drags the
  "Price history" heading under the bar and holds, but a drag landed a few
  points apart each time, and the comparison allows 0.1% of pixels to change.
  Approved captures on three branches were each at a different offset. After
  the drag it now measures the heading and corrects with pairs of drags:
  away by 80 points, then back by 80 plus the error, so whatever a drag loses
  before the scroll view takes it cancels out. It stops within a quarter of a
  point, and logs where the heading ended (`CAPTURE bringToTop`).

## 2026-11-27 — Jest's test timeout is 15 seconds

CI failed `deck-edit.test.tsx`, "edits the copies of a card, and saves them",
on Jest's default 5 s timeout, three times on one branch and never locally. It
was not a hang. The first test in a file to render a screen also compiles every
module that screen pulls in, and CI's Jest cache is always empty: on a cold
cache that one test takes about 3.9 s on its own (3.8 s on `main` too), against
0.7 s warm, and with every worker compiling at once it went past 5 s. A cold
local run (`jest --ci --cacheDirectory=<new dir>`) failed it once in four.

`testTimeout` is 15000 in `package.json`. A test that really hangs still
fails, ten seconds later.

## 2026-11-27 — A set's search sits above its list, and each search starts a new list

FlatList did not end the stale rows ("A set's checklist is a FlatList",
2026-10-03). An approval walkthrough at the largest text size again found
Caterpie after "char", a row below the three Char cards, though the field read
"char" and the list's data held only those three. A screen test typing "c",
"ch", "cha", "char" leaves only the Char cards, so React's side is right; with
FlashList and FlatList alike, the native views kept a row the list had
removed. That cannot be debugged without a simulator to hand.

- **The list starts again for each search.** Its `key` holds the columns and
  the trimmed search, so a new search removes the old list whole, every
  native row with it, instead of narrowing it in place. A set is a few
  hundred cards at most, and the first screenful renders at once. A search
  also goes back to the top of the set, where its matches start.
- **So the search field sits above the list,** not in its header: in a list
  that starts again, the field would be made again with each letter and lose
  the keyboard.
- **Rarity, Show and the progress stay in the header** and scroll away. With
  all three fixed above the list as well, the largest text size left the
  cards about 40% of the screen. Show and Rarity are not in the key: the
  header would start again with the list and take VoiceOver's focus off the
  control just chosen. They still narrow the list in place, which has not
  been seen to leave a row; if it does, they need another way.
- **The walkthrough still waits for Caterpie to go** after "char", and
  `set-checklist.test.tsx` covers the search and filters by role and name.
  If the leftover comes back with a list that starts again, the cause is not
  in how a list narrows.

## 2026-11-27 — Walkthrough: no swipes under the keyboard, and Connect pressed for sure

Two sign-in failures were left after "focus by label" (above):

- **The username held "a", focused, with no keyboard.** The system UI's
  tree showed the App Switcher open, with the app as a card in it. The
  walkthrough's `tap()` scrolled a covered field into view with
  `app.swipeUp(velocity: .slow)`, a swipe over the whole screen; with the
  keyboard open over the username field, that slow upward swipe low on the
  screen is the system's App Switcher gesture. `tap()` now scrolls with
  `scrollUp()`, a drag inside what is visible above the keyboard, and
  `type()` brings the app back to the foreground first if it has left it,
  logging `FOREGROUND` when it does. `bringToTop()` and `scrollToEnd()` keep
  `app.swipeUp()`: no keyboard is open there, and changing them would move
  approved screenshots.
- **Every field filled in, the keyboard still up, Connect never pressed.**
  The Return that `type()` sends after the password had not closed the
  keyboard, and the tap on Connect, just under it, did not reach the
  button. Sign-in now closes the keyboard and waits for it to go before
  tapping Connect, and if the form is still there, idle and with no message
  15 seconds after a tap, taps it again (`SIGNIN` in the log), within the
  same two retries a "Could not reach the server" gets.

`type()` also logs each failed attempt (`TYPE`: the value it read back, the
app's state, whether a keyboard was open), and the walkthrough's summary
prints these lines with `CAPTURE` and `AUDIT`.

## 2026-11-27 — A set's search filters once typing pauses

With the list starting again for each search ("A set's search sits above
its list", above), every letter refiltered the set and rebuilt its list. One
walkthrough typing "char" in one go left the field at "c": the other letters
were lost while the app worked. The walkthrough retried and passed, and a
person types far slower than it does, but a slow phone and a quick typist
can meet the same thing.

The field still shows every letter as it is typed; the filter, and with it
the new list, waits until typing has paused for 200 ms
(`useDebouncedValue`, as the catalogue and artist searches use at 400 ms,
shorter here because nothing is fetched). Typing "char" then builds one list,
not four. Clear filters and Show or Rarity are unchanged, apart from the
search's own 200 ms.

## 2026-12-10 — Upstream 1.66.1

The addon's Dockerfile now pins 1.66.1, so the app is typed against it and
`openapi/` holds its spec in place of 1.59.0's: the reason the app stayed on
1.59.0 ("Not 1.60.0" above) no longer holds. Exported from upstream's source
at the tag on Python 3.11 with its pinned requirements, as before; exported
the same way, 1.59.0 came out byte for byte as committed (with
`APP_VERSION` set, since the `VERSION` file sits outside `backend/`). The
type diff broke nothing; what mattered was in behaviour.

- **Printing details broke silently.** Since 1.66.0 a holo effect tag is an
  id, `@holo/cosmos`, named by a label; the app sent the label back, which
  upstream saves as a custom detail in the effect's place. Fixed: see
  "Printing details as ids" below. A copy saved from the app while the
  addon ran 1.66.x without this fix may carry a custom detail named like an
  effect; choosing the effect again in the editor puts it right.
- **Every collection write that carries an effect needs the server to
  reach upstream's effect catalogue,** and so does any `PUT` on a copy that
  has one, a quantity change included. Without it the write is a 503 with
  an explanation, which the app shows. Not worked around: the server, not
  the app, decides.
- **Sign-in (1.61.0).** Upstream can now require single sign-on
  (`AUTH_MODE=oidc-only`), and then password login is a 403. The app signs
  in with a username and password and has no browser flow, so the
  connection test reads `password_login_enabled` from `/api/auth/mode` and
  says why it cannot connect. The addon does not set `AUTH_MODE`, so it is
  `local`. Sessions are still HS256 JWTs with the same key (upstream moved
  from python-jose to joserfc), so signed-in phones stay signed in.
- **Holo effects default to on since 1.64.0.** An account that never set
  `holo_effects_enabled` now reads `"true"`, so the shimmer shows, as the
  web UI's effects do. The app reads the server's answer and needed no
  change.
- **Most valuable (1.63.2)** now ranks single copies, which is what Home's
  tiles already priced, so the label stands.
- **The persisted cache's buster stays.** The new fields are optional and
  additive.
- **Not taken up:** grouping the collection by Pokémon
  (`GET /api/collection/by-species`, 1.60.0), species owned in several
  printings (`GET /api/analytics/species-duplicates`, 1.61.0), the species
  directory (`GET /api/pokedex/directory` and `/species`, 1.62.0), pricing
  warnings for cards that share a Cardmarket product
  (`POST /api/cards/pricing-warnings`, 1.62.0, batched up to 500 cards),
  release notes (`GET /api/releases/`), and a collection binder as a set
  selection's target (it wants an owned copy chosen per card). Still not:
  Web Push, the offline manifest and per-card valuation (see "Upstream
  1.59.0").

## 2026-12-10 — Printing details as ids, and one holo effect per copy

- **Send the value, show the name.** Everything that goes back to upstream
  is the tag's `value` (`@holo/cosmos`, or a custom detail's own name), or
  `name` from a server before 1.66.0, which has no `value`. Everything shown
  is `name`. `src/utils/printing-details.ts`.
- **Only effects published for this card.** The picker offers the effects
  `GET /api/collection/printing-detail-options` lists for the card, its
  language and the chosen finish, not every effect tag the account has used
  (those would be refused for most cards). Asked only when the chips are
  opened, and only for an English or German Holo or Reverse Holo, since
  upstream has none for anything else; kept an hour. A 503 is unknown, not
  none: the picker says it could not check, offers nothing new, and keeps a
  saved effect. Not retried, since upstream briefly keeps the failure. A 404
  is a server before 1.66.0, remembered for a day.
- **A changed finish drops the effect, and says so.** Upstream refuses an
  effect that does not fit the copy's card and finish, and checks the saved
  one even when the edit does not send it. Of the two choices (drop it, or
  send and show upstream's 422) dropping is the one that lets the save
  through: the editor drops the effect as soon as the variant (or, in a
  scan, the card) changes, with "Holo · Cosmos removed: it was for the Holo
  finish." under the picker, read out by VoiceOver. Any other refusal still
  shows upstream's `detail`.
- **One effect at most.** Choosing one clears another, as upstream allows
  only one per copy.
- **Effect chips** carry a small sparkle, as upstream marks mapped labels,
  and VoiceOver hears "Holo · Cosmos, holo effect".

## 2026-12-10 — Adding a set's cards to the wishlist or a binder at once

Upstream 1.65.0 (Git-Romer/pokecollector#507) adds
`POST /api/sets/{id}/selection`: chosen cards from one set to the
wishlist or a binder, in one atomic request.

- **Select on a set's checklist,** then "Select missing" (or "Select all"
  for a complete set), or cards one by one, then "Add to…": Wishlist, a
  planned binder, or a new planned binder. One request however many cards
  (up to upstream's 500), where adding them one at a time would spend the
  shared 60-a-minute limit.
- **Planned binders only.** A collection binder holds exact copies, and
  upstream wants a `collection_item_id` for each card; a checklist does not
  choose copies. Worth adding with a copy picker if it is missed.
- **The binder list is read when "Add to…" is tapped,** from the cache when
  Binders has it, not with the checklist.
- **Safe to resend.** It takes an `Idempotency-Key`, so the client's retry
  layer covers it as it does adding a card.
- **Blocked is all or nothing.** A 409 `set_selection_blocked` names the
  cards (from the checklist) and keeps them chosen. A 404 means a server
  before 1.65.0: Select is hidden for a day, as for the artist pages.

## 2026-12-23 — Upstream 1.67.1

The addon's Dockerfile pins 1.67.1, so the app is typed against it and
`openapi/` holds its spec in place of 1.66.1's, exported from the released
image (the digest the addon pins) with `scripts/export-openapi.sh`. The type
diff is additive and broke nothing.

- **Two notes in `API.md` were wrong by now.** The 60-a-minute limit is per
  client IP and exact URL path, and is enforced since 1.66.8. Since 1.66.4
  the image proxy wants the login for a card made by hand (`is_custom`), so
  the app sends it for those, and keeps the copy on disk per account. Such a
  card normally carries its picture in `images_small`, so this was rarely, if
  ever, seen to fail.
- **Being frugal still matters.** Separate budgets per path make a 429 less
  likely, not a request free: the server is a Home Assistant box.
- **Not taken up:** `GET /api/collection/unfiled-summary` (Collection already
  works out what is in no binder or deck on the phone), and the artwork
  recheck routes, which are for administrators.

## 2026-12-23 — Filing a batch of scans into a binder or Real Deck

Upstream 1.66.17 (Git-Romer/pokecollector#505) files a scan job's cards into
a collection binder or Real Deck as they are added.

- **Batch mode only.** A single scan stays two taps. "File into: None" sits
  under the mode switch, away from the shutter, where it would have shrunk
  the guide.
- **None again after each batch.** The next stack should not follow the last
  one into a binder because nobody looked.
- **Filed only if the server says so.** Every row's words come from
  `binder_allocation`, by its count. A card that was not filed, or not wholly,
  reads "Added · not filed: …" and never as a failure, and one notice at the
  end says so for the run. When the answer to an add was lost, the row says
  "Already added or skipped" and nothing about filing.
- **The version is asked, not guessed.** A server before 1.66.17 ignores
  `binder_id`, so the control is hidden there (`GET /api/health`, once a day),
  and if a job comes back without its binder the app says so.
- **"Search instead" cards** are added by `POST /api/collection/`, which skips
  upstream's filing. For a collection binder the app then files the exact copy
  it just added: one extra request, for those cards only. That request is not
  idempotent, so with no answer it is never repeated, and the row says to check
  the binder. For a Real Deck they are not filed, and the row says so: a deck
  takes any spare copy, not the one just scanned.
- **One refresh at the end of "Add all",** as before. The list filed into is
  also dropped from the binder and deck indexes, since a Real Deck's
  `updated_at` does not change when a scan is filed.

## 2026-12-23 — Planning a card in one finish

Upstream 1.67.1 (Git-Romer/pokecollector#532) lets a planned binder or deck
ask for a finish.

- **Asked after the card is picked,** in the action sheet the app already uses
  for "Which copy?": Any finish first, then the four variants. Any finish is
  sent as no `variant` at all, which is what upstream means by it.
- **Planned lists only.** A collection binder and a Real Deck hold owned
  copies, which have their finish already. Adding a set's cards at once stays
  any finish, and so does a deck list's import.
- **All four finishes are offered,** not only those the catalogue lists for
  the card: upstream accepts any of them for any card.
- **Rows go by the entry's id.** A card can now be listed once per finish. Keys
  and edits already used the entry id, and counts already added up; what did
  not tell the rows apart was their words. So a row says its finish, one for
  any finish says "Any finish" when the same card is also listed for another,
  and the edit steppers carry it in their VoiceOver names.
- **"Add all to the collection"** adds the finish the deck asks for, where it
  used to add the card's usual one, which the deck would then not have counted.
- **Not asked before 1.67.1,** which would ignore the answer.

## 2026-12-23 — Personal artwork, shown but not set

Upstream 1.66.16 (Git-Romer/pokecollector#504) lets each account give a
catalogue card with no picture one of its own.

- **Upstream's order:** TCGdex's picture, the account's artwork, the custom
  image everyone sees, then the photo of the owner's copy. A card with artwork
  counts as having a picture, so its page does not ask for a photo.
- **The login goes to one route only.** The field must be a path under
  `/api/images/card-override/`, and is ignored otherwise: joined blindly to
  the server's address, an odd value could send the login elsewhere.
- **Cached per account, not per address.** Two accounts on one phone never see
  each other's, and the primary and fallback share one copy.
- **Binders and decks show the placeholder** for such a card, since upstream
  leaves the field out there. Filling it in would take a request per card.
- **The holo shimmer stays for official art.**
