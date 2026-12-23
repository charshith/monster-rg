# Monster Reservations Group: flight details form

Resort guests sign in, tell us when their flight lands, and the details are sent to the resort's CRM so a driver can be arranged. Each flight is also kept in the guest's own history, where they can change it until the plane lands. Built with Angular 22 and Firebase.

- **Live app:** https://monster-test-3581d.web.app
- **Test login:** test@gmail.com / test1234 (Google sign-in also works)

**What a guest can do**

- Sign in with email and password or Google, then enter flight details, or **scan a boarding pass** to fill them in.
- See a confirmation, **add the pickup to their calendar**, and come back later from any device to see it again.
- Open **My pickups** from the avatar menu to see every flight sent, change one before it lands, or remove it from the list.

## Tech stack

- Angular 22: standalone components, signals, zoneless change detection, reactive forms, functional route guards, lazy-loaded routes
- Firebase Authentication (email/password and Google), Cloud Firestore (each guest's pickup history) and Firebase Hosting
- [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) for reading boarding pass barcodes in the browser (loaded only when someone scans)
- TypeScript in strict mode (`strict` and `strictTemplates`), SCSS with no UI library

## Run locally

```bash
npm install
ng serve        # http://localhost:4200
```

Before the first run, fill in `src/environments/environment.ts`:

1. `firebase`: from Firebase console → Project settings → Your apps → Web app.
2. `flightApi.token`: the token from the challenge email.
3. `flightApi.candidateName`: sent in the `candidate` header.

In the Firebase console:

1. **Authentication → Sign-in method:** enable Email/Password and Google, and add a test user under **Authentication → Users**.
2. **Firestore Database → Create database** (production mode). This is a one-time step. Without the database, the app still works, but the page waits about 5 seconds for the history before showing the form.

## Deploy

```bash
npx firebase login        # one time, opens a browser
npm run deploy            # builds, then publishes Hosting and the Firestore rules
```

The project is already linked in `.firebaserc` (`monster-test-3581d`), so there is no `firebase use` step. The site is served at `https://monster-test-3581d.web.app`. Google sign-in works there because that domain is on the project's authorized list (Authentication → Settings → Authorized domains).

`npm run deploy` publishes `firestore.rules` as well as the site. A new Firestore database starts locked, so until the rules are published signed-in guests are refused: the form still works, but each send shows "Sent to the resort. We couldn't save it to your history."

## Key decisions and why

**Authentication.** Firebase Auth with email/password and Google. Credentials are checked by Firebase, not stored in the app. Both sign-in methods exist because a guest on a phone may well prefer one tap with Google. The flight page is protected by a route guard (`authGuard`), so typing the URL while signed out redirects to sign-in. Signed-in guests who open the sign-in page go straight to the form (`guestGuard`). The guards wait for Firebase to restore the saved session first, so a refresh never flashes the wrong page.

**Who this is designed for.** A guest on a phone who followed an email link, not a developer. Copy explains why we are asking ("so the resort can arrange your airport pickup"), every screen has one obvious next action, and tap targets are at least 44px. Inputs use 16px text so iOS doesn't zoom on focus.

**Validation.** Errors appear after a field is touched or after the first submit attempt, never while someone is still typing their first character.

| Field | Rule |
| --- | --- |
| Flight number | Required. A two-character airline code (at least one letter, as IATA requires), up to four digits, and an optional letter (`UA 1234`, `6E 2041`). Just the digits (`1234`) is rejected. Spaces are removed and letters upper-cased before sending |
| Airline | Required, up to 60 characters. Any name is accepted, and the suggestions are only there to help |
| Arrival date | Required, no more than a year ahead, and not before today (see below). The chosen date is spelled out ("That's Sunday, January 10, 2027") so day/month mix-ups are easy to spot |
| Arrival time | Required. Combined with the date, it can't already have passed |
| Guests | Whole number from 1 to 20. Plus and minus buttons for thumbs |
| Comments | Optional, up to 500 characters. Only sent if something was entered |

**Airline suggestions.** The airline field suggests matches from about 1,000 active passenger airlines as you type a name or code ("unit" or "UA"). The flight number comes first, because guests read it off their ticket and its first two characters identify the airline. Typing `UA 1234` fills in United Airlines, unless the guest has already typed an airline of their own. Codes shared by more than one airline are never used to guess. The list ships with the app (`public/data/airlines.json`, about 9 KB compressed) instead of coming from a live API. The live APIs all need a key, which would be exposed in the browser, and have small free quotas. A bundled list also means the field can't break because a third-party service is down. The dropdown follows the WAI-ARIA combobox pattern (arrow keys, Enter, Escape, screen reader announcements). Run `npm run airlines:update` to rebuild the list.

**US date format.** Dates and times the app writes ("Sunday, January 10, 2027 at 2:30 PM") always use US format, because the resort team is US-based. The date and time inputs are the browser's own pickers, which follow the visitor's browser language. US visitors see MM/DD/YYYY. The native pickers are kept because they give phones their scroll-wheel picker, and the spelled-out date under the field removes any day/month confusion. The payload sends ISO dates (`2027-01-10`), which every Date parser reads the same way.

**Read-backs under the fields.** Where a guest is most likely to slip, the form says their answer back in plain words with a small icon: the date as "Tuesday, December 22" (the year only if it isn't this year), the time as "Lands 2:18 PM local", and the airline as "Filled in from UA" when we filled it in from the flight number. This catches day/month and AM/PM mix-ups, which the browser's own date and time boxes can't, since they follow the visitor's locale. It is kept to those three fields so the form doesn't get noisy.

**Past dates and time zones.** The date picker starts at today, and an arrival time that has already passed is rejected, both on the guest's own clock. The app only knows the phone's time zone, not the arrival airport's. So a guest flying across the date line (Sydney to Honolulu can land on what is "yesterday" for their phone) cannot enter that landing day, and has to wait or use the day shown on their phone. An earlier version allowed a 26-hour window to avoid that, but it let past dates through, which looked like a bug. Exact checks need the arrival airport (see "What I'd add next").

**One look across all three pages.** Sign-in, the form and the confirmation share a teal-to-sand gradient that fills the screen and a white card with a large corner radius and a soft, wide shadow. The card is one shared style (`.card` in `styles.scss`), so the pages can't drift apart. On the confirmation the card sits in the middle of the screen, and on phones the sign-in card overlaps the banner slightly.

**Knowing where you are.** A three-step indicator (Sign in → Flight details → All set) appears on every screen, so the guest always knows how much is left. The sign-in copy says what comes next and that it takes about a minute. A thin loading bar shows while the app checks the saved session, instead of a blank page.

**Sign-in help.** "Forgot password?" sends a Firebase reset link to the email already typed in. The message is the same whether or not the account exists, so the form can't be used to discover accounts. A hint says which email to use (the one the booking confirmation went to).

**Submitting.** The button disables and shows progress while the request is in flight, which prevents double submits. The fields lock too. Each failure gets a short title and a plain-language next step, and the guest's answers are kept. The button becomes "Try again", and the alert scrolls into view so it isn't hidden behind a phone keyboard. Requests time out after 20 seconds instead of hanging.

| What happened | What the guest sees |
| --- | --- |
| Device offline (checked before sending) | "You're offline": check Wi-Fi or mobile data |
| No response (network, blocker extension) | "We couldn't reach the booking system" |
| Timeout | "This is taking too long" |
| 400 / 422 | "The booking system couldn't accept these details" |
| 401 / 403 (our token refused) | "Sending isn't working right now": clearly says it's not their fault |
| 429 | "Too many attempts": wait a minute |
| 5xx | "The booking system is having trouble" |

HTTP failures also show a small error code (for example `HTTP 503`) that the guest can quote to the resort team.

**Success.** The form is replaced by a confirmation: what was sent and when, a clear "there's nothing else you need to do", and focus moves to the heading for screen reader users. The heading greets the guest by first name, "See you at arrivals, Harshith!", every time the account has a name. Accounts with only an email get "See you at arrivals!" instead, because guessing a name from an email address ("info@" becoming "info") reads wrongly. Follow-ups are quiet links: "Something changed? Update these details" (until the plane lands), "Traveling on another flight? Add it", and "See all my pickups".

**Coming back.** Guests often re-open the email link days later and can't remember whether they finished. The confirmation reads the guest's latest pickup from Firestore, so it appears on any device and after signing out and back in, instead of an empty form that invites a duplicate. While it loads the page says "Loading your details…", and if Firestore doesn't answer within 5 seconds the form is shown, so the guest is never stuck.

**Refresh and shared devices.** A half-finished form survives an accidental refresh (sessionStorage, so it ends with the tab). The draft remembers which pickup it was an update to, so a refresh in the middle of an update stays an update. Signing out clears the draft. Sent pickups are not kept on the device at all: they live in the guest's account. Signing out in another tab, or the session ending, also returns the guest to sign-in, because Firebase syncs auth state across tabs.

**Accessibility.** The full list, and how it is verified, is in the Accessibility section below.

**Where the token lives.** The API requires a token header from the browser, so it ships in the bundle and can't be a true secret. In production the call would go through a Cloud Function that holds it (see below).

### My pickups, history and duplicates

Each successful send is saved to Firestore at `users/{uid}/pickups/{pickupId}`.

- **The resort first, history second.** The details are saved only after the resort's endpoint has accepted them (HTTP 200). If the endpoint refuses, nothing is saved. If the endpoint accepts but the history can't be saved, the guest still sees the confirmation, because the resort is the source of truth, with a small note: "Sent to the resort. We couldn't save it to your history." Saves give up after 8 seconds, so being offline can't leave the guest waiting.
- **Update or add.** "Update these details" overwrites the same pickup: same id, same `createdAt`, new `updatedAt`. "Add another flight" creates a new pickup with a new id.
- **A repeated flight.** If a new flight has the same flight number and the same day as an earlier pickup, the guest is asked "You already sent UA1234 for Dec 22. Update that pickup instead?" with **Update** or **Add as new**. Nothing is sent until they answer, and changing any answer withdraws the question. If the details are exactly what was sent before, nothing is sent at all, and the guest is told so. Sending the resort the same pickup twice by accident was the thing to avoid.
- **No resend of an unchanged update.** While updating, "Send updated details" stays disabled until at least one answer differs from what was sent, with the hint "Nothing has changed yet. Edit a field, or keep what you sent before." Cosmetic differences (spaces, letter case, blank notes) don't count, because they are cleaned before sending.
- **Confirmation after an update.** Straight after an update goes through, the page says "Pickup updated!", the stamp reads "Pickup updated ✓" and screen readers hear "Pickup updated.". It is shown only for that moment: returning later, opening the pickup from My pickups, or choosing "Cancel and keep what I sent before" shows the regular "See you at arrivals" confirmation with "Pickup requested".
- **Change until it lands.** Update is offered only while the arrival time is in the future. The app can't look up the airport's time zone, so each pickup records the guest's UTC offset when the arrival time was entered (`utcOffsetMinutes`, allowed by `firestore.rules`). The arrival is read in that zone, so a flight entered in India stops being editable at the same moment for a guest who opens the app in Chicago. An update that leaves the arrival time alone keeps the original zone. Pickups saved before this was recorded fall back to the device's clock. If the airport is in a third zone, the check can still be off by that difference, which is acceptable for deciding whether a button is worth showing.
- **Cancel pickup / Remove from list.** A pickup that hasn't landed shows **Cancel pickup** and asks "Are you sure you want to cancel this pickup?". One that has landed shows **Remove from list**. Both only take the pickup off the guest's list, because the resort's endpoint has no way to cancel. The cancel confirmation is just the question, by design, so it does not say the resort isn't told. A real cancel needs an endpoint from the resort (see "What I'd add next").
- **My pickups page.** Newest first by last change. It has loading, empty ("No pickups yet" with an "Add a flight" button) and error states, and sits behind the same sign-in guard as the form. It is reached from the avatar menu, which also shows the signed-in email and Sign out.

**Firestore security rules** (`firestore.rules`). A signed-in guest can read and write only their own pickups (`request.auth.uid == uid`). Everything else is closed. The rules also check the shape of each document (known fields only, sizes and types that match the form) and make both timestamps the server's clock, so a guest can't back-date their history. An update must keep the original `createdAt`. The rules are tested against the real Firestore emulator, using the same write code the app runs (see Tests).

### Add to calendar

The confirmation has an "Add pickup to calendar" button. It downloads an `.ics` file built in the browser: no library, no API, nothing uploaded. The title is "Airport pickup – UA1234", it starts at the arrival date and time and lasts an hour, and the description lists the airline, guests, any notes, and "Your driver will be waiting at arrivals." Text is escaped and long lines are folded as RFC 5545 requires, with CRLF line endings. Times are "floating" (no time zone), because the airport's zone is unknown: a floating time shows as the same wall-clock time wherever the calendar is, and never claims a zone that could be wrong. The same flight on the same day always gets the same event id, so importing it twice updates one event.

### Scan a boarding pass (on the device, no AI)

"Scan boarding pass" above the form fills in the flight from the barcode on a boarding pass. On a phone it opens the camera. On a computer it asks for a photo or screenshot of a mobile boarding pass. If the camera is blocked or missing, it falls back to the upload.

- **How it works.** Boarding passes carry a standard barcode (IATA BCBP, as PDF417, Aztec or QR). The barcode is decoded in the browser with a library, then a small parser reads the fixed-width text: airline code, flight number and the day of the year the flight leaves. The airline is looked up in the bundled list. Nothing is sent anywhere and there is no key or server. The library is fetched from the app itself the first time someone scans, and after that scanning needs no connection.
- **Why not AI.** The barcode is an exact, documented format, so a parser is both free and correct, and a photo of a boarding pass contains a name and a booking reference that shouldn't leave the guest's phone. An AI model would be slower, cost money, need a server and a key, and sometimes guess.
- **What it fills, and what it can't.** Flight number, airline and date. A boarding pass has no landing time, so that is left for the guest ("Add your landing time from your ticket."). The date on a pass is the day the flight **leaves**, so the form says so and asks the guest to change it if they land on another day. The pass has no year, so the one that puts the flight closest to today is used.
- **Scanning the flight you already sent.** While updating a pickup, a pass for the same flight on the same day changes nothing, and the page says so: "That's the flight you already sent: 6E 2016, Dec 31. Nothing is different yet…". "Send updated details" stays disabled, with the same explanation under it. Sending would put the exact same details in the resort's system a second time, which is what the update rule is there to prevent, so a scan doesn't count as a change on its own. The guest can still change the landing time or guests and send. Scanning a different flight, or the same flight on another day, fills the form in and enables the button. This is tested for both the camera and a photo upload.
- **Checking the result.** The form shows what it filled ("Filled from your boarding pass: UA 1234, Dec 22"). A pass with several flights asks which one lands where the guest wants to be collected. A barcode that isn't a boarding pass, or no barcode at all, gets a clear message and the form is left alone.
- **Size.** The library and its 959 KB WebAssembly file are loaded only when someone scans, so the first page load is unchanged. The `.wasm` is served from the app itself, not a CDN.

### Live flight lookup (designed, not built)

This is not in the app yet. It needs the Firebase Blaze plan and an API key for a flight-data service, and neither exists yet. The design, so it can be built next:

- An HTTPS **callable Cloud Function** that requires a signed-in guest, takes a flight number and date, and asks a flight-data API (AeroDataBox or AviationStack) for the scheduled landing time.
- The API key is a **Firebase secret**, never in the app or the repository. That is the whole reason for a server: the browser would expose a key.
- The form offers "Look up arrival time" once the flight number and date are valid, and suggests "Scheduled to land 3:03 PM at MYR – use this?". It **never overwrites** what the guest typed without asking. After 5 seconds, or on any failure, it shows nothing alarming and the guest just types the time.
- Results are **cached per flight and day** (on the server, and in memory in the page), and each guest is **rate limited**, so one guest can't use up the API's quota.
- Tests would mock the API for the function, and fake the function for the form's states.

## Accessibility

Built and checked against WCAG 2.2 level AA. The goal is that a guest using a screen reader, only a keyboard, a magnifier or high contrast can finish the form as easily as anyone else.

**Keyboard.** A "Skip to main content" link is the first Tab stop. Tab order follows the page. Every control shows a solid teal focus ring with a white gap (6:1 against the page), which also works in Windows High Contrast mode. The airline list works with arrow keys, Enter and Escape. Escape also hides the account tooltip (WCAG 1.4.13).

**Screen readers.**
- *Page changes.* This is a single-page app, so nothing reloads. When the page changes, focus moves to the new heading so it is read out, and the browser tab title changes too.
- *Read-backs are spoken.* "Tuesday, December 22", "Lands 2:18 PM local" and "Airline filled in as United Airlines" are announced, once typing pauses, through one polite live region that is always in the page. A live region created at the same moment as its text is often not announced, which is why each component doesn't add its own.
- *Problems are counted.* On a failed submit, focus goes to the first problem and the screen reader also hears "4 answers need fixing before you can send: Flight number, Airline, Arrival date, Arrival time."
- *Focus isn't lost.* A button that is disabled while sending would drop focus to the top of the page. After a failed sign-in, focus returns to the button. After a failed send it moves to "Try again". While waiting, "Signing you in…" and "Sending your details…" are announced.
- *Names and states.* Required fields are marked, errors are linked to their fields, and the airline list follows the ARIA combobox pattern. The Show/Hide password button's spoken name always matches the word on it. Decorative icons and the stamp are hidden.

**Color and contrast.** Measured with the real colors, not by eye. Text is at least 4.5:1, and field outlines, focus rings and step markers at least 3:1. The first audit found placeholder text (3.0:1), field outlines (1.6:1) and the focus ring (1.7:1) falling short, and white text over the illustration (3.1:1), so those were fixed. `npm run a11y:contrast` re-checks every pair from the CSS variables and fails if one slips.

**Motion.** Every animation, transition and smooth scroll is switched off for guests who ask their device for less motion.

**Touch and reflow.** Every button, link and field is at least 44px tall (measured in a browser, including the small "Forgot password?" link, whose tap area is extended without moving anything). At 320px wide none of the pages scroll sideways, including the form with errors showing. Text sizes are in `rem`, so larger text settings carry through.

**How it's verified.** The unit tests run the axe engine over every state of every page: first load, errors, sending, failure, read-backs, open airline list, confirmation and update (WCAG 2.0, 2.1 and 2.2, A and AA). I also ran axe in a real browser, where color contrast can be measured, and tabbed through each page. What automated tools can't judge, such as whether the spoken wording is clear, is not proven. A pass with a real screen reader (VoiceOver, NVDA) before launch is listed under "What I'd add next".

## Tests

```bash
npm test               # watch mode while developing
npm run test:ci        # unit and component tests, single run
npm run test:coverage  # the same, with a coverage report in ./coverage
npm run test:rules     # Firestore rules and the app's real write code, in the emulator
npm run test:barcode   # real barcode images, read back and parsed
npm run a11y:contrast  # WCAG contrast for every color pair
```

**Unit and component tests:** 669 tests in 23 suites, Vitest through Angular's `@angular/build:unit-test` builder, in jsdom. They use the real DOM the way a guest would (typing, pressing buttons, reading what's on screen) and fake only the edges: Firebase Auth, Firestore and the HTTP call. Each is faked through TestBed (`FirebaseAuthClient`, `FirestorePickupClient`) with a plain object, never `vi.mock`, so the tests give the same result in a full run as alone. An earlier `vi.mock` version failed in full runs.

**Coverage is 96.0% of statements and 89.7% of branches.** What is left uncovered is mostly code that only runs in a real browser or against a real database: the barcode decoder (it loads a WebAssembly file), the camera service (it needs a camera), and `pickup-store.ts` (the real Firestore calls, which the emulator tests exercise but the coverage report doesn't include).

**Emulator tests (`npm run test:rules`, 60 tests).** They load the real `firestore.rules` into the Firestore emulator and check who can read, create, update and delete, and every way a guest could try to cheat: someone else's data, back-dated timestamps, extra fields, too many guests, over-long notes. A second file runs the app's real write code (`pickup-store.ts`) against those rules, with documents made by the real form-cleaning function, so the app and the rules can't disagree without a test failing. Needs Java 21 or newer and no Firebase login. The project pins `firebase-tools` 15, because version 16 needs Java 25.

**Barcode tests (`npm run test:barcode`, 15 tests).** Real PDF417, Aztec and QR barcodes are drawn from boarding pass strings, read back with the same library and options the app uses, and parsed. Blank images and noise return nothing, and a QR code holding a web address is read and then refused by the parser.

| Suite | What it protects |
| --- | --- |
| `flight-details.validators`, `flight-answers` | Flight number rules, time-zone-safe date checks, boundary dates; cleaning typed answers into what is sent; what counts as "unchanged" |
| `flight-info.service` | Exact URL, method, headers (including the candidate name) and payload. Every failure maps to the right message and error code. 20-second timeout. Offline check |
| `airline-directory.service`, `airlines-data` | Search ranking, accents, shared codes never guessed; the bundled list's size, codes, and no junk rows |
| `auth.service`, `auth.guard`, `app.routes` | Friendly sign-in messages, neutral password reset; signed-out guests can't reach the form or My pickups; no route is open to everyone |
| `pickup.service`, pickup rules | Create, update in place, newest first, repeated-flight lookup, own data only; every read gives up after 5 seconds (3 for the repeat check) and saves after 8; editable only before landing |
| `flight-details` (component) | Validation and focus, exact payload, double-submit, failure and retry; the guest's name; unchanged updates sent never; history saved only after the resort accepts; the history-save-failed note; update versus add; the repeated-flight question; opened from My pickups; refresh mid-update; what a scan does to the form, from a photo and from the camera, on a new flight and while updating |
| `my-pickups` | Loading, list, empty and error states; Update only before landing; Cancel/Remove asks first and says the resort isn't told; failures keep the pickup |
| `pickup-calendar`, `file-downloader` | RFC 5545 escaping, line folding by bytes (never splitting an emoji), CRLF, rolling over midnight and leap days, stable event ids, the download itself |
| `bcbp-parser` | The IATA example, single and multi-flight passes, variable sections, flight-number forms, day-of-year to date across New Year and leap years, and everything that is not a usable pass |
| `boarding-pass-scanner` | The camera and the photo upload, tested side by side: opening, no barcode, not a pass, a pass with several flights, a blocked or missing camera, the camera turning off, never two reads at once, and both routes giving exactly the same result |
| `sign-in` | Sign-in and reset flows, focus restored after a failure, no error after navigating away (NG0911) |
| `a11y` (axe) | Zero WCAG 2.2 A/AA violations on every state of every page, plus proof the checker really finds problems |
| `airline-picker`, `boarding-pass`, `progress-steps`, `announcer.service`, `app` | Keyboard and screen reader behavior, the confirmation pass, step tracker, announcements, the account menu and sign-out cleanup |

**How the tests were checked.** A test that has never failed proves little, so the riskiest ones were run against deliberately broken code: the unchanged-update guard (5 tests failed), the Firestore ownership rule (5 emulator tests failed, exactly the cross-guest cases), the time-zone window, the double-submit guard and the token header. The calendar file was also read back by an independent iCalendar parser.

Dates in tests are built relative to today, so they don't go stale. Test helpers live in `src/testing/` and are excluded from the production build.

## What I'd add next

- **A real cancel.** "Cancel pickup" only removes the pickup from the guest's list, because the resort's endpoint takes flight details and has no cancel call. With a cancel endpoint (or a status field) it could tell the resort too, and the confirmation could say so.
- **The live flight lookup** described above. It is the one requested feature not built, and it needs the Blaze plan and an API key.
- **A real-camera check** on an iPhone and an Android phone. Everything around the camera is tested with a fake one, but the phone's own camera, permission prompt and focus behavior have not been tried.
- **Stop the retrying when Firestore is unreachable.** When the database is missing or the guest is offline, the Firestore SDK keeps retrying in the background after the page has given up waiting. Reading history through a listener that is cancelled on timeout would stop that traffic. It only matters when Firestore is down.
- **Encrypted, expiring email links** (the production flow) instead of passwords: the guest taps the link in their email, and the booking context pre-fills known details.
- **Proxy the CRM call through a Cloud Function** so the token never reaches the browser, with server-side validation and rate limiting. The same function could write the history, which would remove the "sent but not saved" case.
- **Time zone awareness** with an arrival airport picker, so arrival time is unambiguous, past-time checks can be exact, and a boarding pass's destination airport can be used.
- **Email-app browsers.** Gmail and Outlook often open links in an in-app browser where Google blocks its sign-in popup, and the camera may be blocked too. Encrypted links would remove the first, and until then the app could detect the in-app browser and suggest opening the page in Safari or Chrome.
- **Firebase App Check** on Firestore and the function, so only the real app can call them.
- **Localization**, since guests are international.
- **A real screen reader pass** (VoiceOver on iPhone and Mac, NVDA on Windows) and a usability session with a guest who relies on one. Automated checks can't tell whether the spoken wording is clear.
- **End-to-end tests** (Playwright) against the Firebase emulators, to cover the real sign-in redirect and a full submission in a browser. The unit tests stub both.

## AI-assisted development

An AI coding assistant was used throughout. [`docs/ai-assisted-development.md`](docs/ai-assisted-development.md) lists the prompts (condensed, not verbatim), the decisions, where the AI's output was wrong and how that was caught, and what has not been verified.

## Data credit

Airline names and codes come from the [OpenFlights](https://openflights.org/data) airline database, available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1.0/). `public/data/airlines.json` is a filtered version of that database (active passenger airlines with an IATA code) and is offered under the same license. The source was last updated in 2017, so a few names may be out of date. This is why the airline field accepts any name.

Boarding pass barcodes are read with [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT), a WebAssembly build of the ZXing-C++ barcode library. The format being parsed is IATA Resolution 792 (Bar Coded Boarding Pass).
