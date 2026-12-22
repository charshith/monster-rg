# Monster Reservations Group: flight details form

Resort guests sign in, tell us when their flight lands, and the details are sent to the resort's CRM so a driver can be arranged. Built with Angular 22 and Firebase.

- **Live app:** https://monster-test-3581d.web.app
- **Test login:** test@gmail.com / test1234 (Google sign-in also works)

## Tech stack

- Angular 22: standalone components, signals, zoneless change detection, reactive forms, functional route guards, lazy-loaded routes
- Firebase Authentication (email/password and Google) and Firebase Hosting
- TypeScript in strict mode, SCSS with no UI library

## Run locally

```bash
npm install
ng serve        # http://localhost:4200
```

Before the first run, fill in `src/environments/environment.ts`:

1. `firebase`: from Firebase console → Project settings → Your apps → Web app.
2. `flightApi.token`: the token from the challenge email.
3. `flightApi.candidateName`: sent in the `candidate` header.

In the Firebase console, enable **Authentication → Sign-in method → Email/Password and Google**, and add a test user under **Authentication → Users**.

## Deploy

```bash
npx firebase login        # one time, opens a browser
npm run deploy            # builds, then deploys to Hosting
```

The project is already linked in `.firebaserc` (`monster-test-3581d`), so there is no `firebase use` step. The site is served at `https://monster-test-3581d.web.app`. Google sign-in works there because that domain is on the project's authorized list (Authentication → Settings → Authorized domains).

## Key decisions and why

**Authentication.** Firebase Auth with email/password and Google. Credentials are checked by Firebase, not stored in the app. Both sign-in methods exist because a guest on a phone may well prefer one tap with Google. The flight page is protected by a route guard (`authGuard`), so typing the URL while signed out redirects to sign-in. Signed-in guests who open the sign-in page go straight to the form (`guestGuard`). The guards wait for Firebase to restore the saved session first, so a refresh never flashes the wrong page.

**Who this is designed for.** A guest on a phone who followed an email link, not a developer. Copy explains why we are asking ("so the resort can arrange your airport pickup"), every screen has one obvious next action, and tap targets are at least 44px. Inputs use 16px text so iOS doesn't zoom on focus.

**Validation.** Errors appear after a field is touched or after the first submit attempt, never while someone is still typing their first character.

| Field | Rule |
| --- | --- |
| Flight number | Required. A two-character airline code (at least one letter, as IATA requires), up to four digits, and an optional letter (`UA 1234`, `6E 2041`). Just the digits (`1234`) is rejected. Spaces are removed and letters upper-cased before sending |
| Airline | Required, up to 60 characters. Any name is accepted, and the suggestions are only there to help |
| Arrival date | Required, no more than a year ahead, and not in the past everywhere on Earth (see below). The chosen date is spelled out ("That's Sunday, January 10, 2027") so day/month mix-ups are easy to spot |
| Arrival time | Required. Combined with the date, it can't be past everywhere on Earth |
| Guests | Whole number from 1 to 20. Plus and minus buttons for thumbs |
| Comments | Optional, up to 500 characters. Only sent if something was entered |

**Airline suggestions.** The airline field suggests matches from about 1,000 active passenger airlines as you type a name or code ("unit" or "UA"). The flight number comes first, because guests read it off their ticket and its first two characters identify the airline. Typing `UA 1234` fills in United Airlines, unless the guest has already typed an airline of their own. Codes shared by more than one airline are never used to guess. The list ships with the app (`public/data/airlines.json`, about 9 KB compressed) instead of coming from a live API. The live APIs all need a key, which would be exposed in the browser, and have small free quotas. A bundled list also means the field can't break because a third-party service is down. The dropdown follows the WAI-ARIA combobox pattern (arrow keys, Enter, Escape, screen reader announcements). Run `npm run airlines:update` to rebuild the list.

**US date format.** Dates and times the app writes ("Sunday, January 10, 2027 at 2:30 PM") always use US format, because the resort team is US-based. The date and time inputs are the browser's own pickers, which follow the visitor's browser language. US visitors see MM/DD/YYYY. The native pickers are kept because they give phones their scroll-wheel picker, and the spelled-out date under the field removes any day/month confusion. The payload sends ISO dates (`2027-01-10`), which every Date parser reads the same way.

**Read-backs under the fields.** Where a guest is most likely to slip, the form says their answer back in plain words with a small icon: the date as "Tuesday, December 22" (the year only if it isn't this year), the time as "Lands 2:18 PM local", and the airline as "Filled in from UA" when we filled it in from the flight number. This catches day/month and AM/PM mix-ups, which the browser's own date and time boxes can't, since they follow the visitor's locale. It is kept to those three fields so the form doesn't get noisy.

**Past dates and time zones.** Guests enter the local time where they land, but the app only knows the phone's time zone. A guest in Sydney flying to Honolulu can land on what is "yesterday" for their phone. So an arrival is only rejected once it's more than 26 hours in the past (the widest gap between UTC-12 and UTC+14), meaning it's past everywhere. Stricter checks would block real guests. Exact checks need the arrival airport (see "What I'd add next").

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

**Success.** The form is replaced by a confirmation: what was sent and when, a clear "there's nothing else you need to do", and focus moves to the heading for screen reader users. Two quiet links cover the realistic follow-ups: "Something changed? Update these details" re-opens the form pre-filled, and "Traveling on another flight? Add it" opens a blank one. Both can be cancelled to go back to what was sent.

**Coming back.** Guests often re-open the email link days later and can't remember whether they finished. The last successful submission is saved per user, so they see "See you at arrivals!" with the summary instead of an empty form that invites a duplicate.

**Refresh and shared devices.** A half-finished form survives an accidental refresh (sessionStorage, so it ends with the tab). Signing out clears both the draft and the saved confirmation. That trade-off favors privacy on a shared device over remembering the confirmation. Signing out in another tab, or the session ending, also returns the guest to sign-in, because Firebase syncs auth state across tabs.

**Accessibility.** The full list, and how it is verified, is in the Accessibility section below.

**Where the token lives.** The API requires a token header from the browser, so it ships in the bundle and can't be a true secret. In production the call would go through a Cloud Function that holds it (see below).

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
npm run test:ci        # single run
npm run test:coverage  # single run with a coverage report in ./coverage
```

Vitest through Angular's `@angular/build:unit-test` builder, running in jsdom: 343 tests in 17 suites, about 99% of statements and 96% of branches covered. The component tests use the real DOM the way a guest would (typing into fields, pressing buttons, reading what's on screen) and fake only the edges: Firebase and the HTTP call.

| Suite | What it protects |
| --- | --- |
| `flight-details.validators` | Flight number rules, time-zone-safe date checks, boundary dates (26-hour window, 365-day limit) |
| `flight-info.service` | Exact URL, method, headers and payload. Every failure maps to the right message and error code. 20-second timeout. Offline check |
| `airline-directory.service` | Search ranking, accents, partial words, shared codes never guessed, behavior before or without the data |
| `flight-storage` | Draft and submission round trips, separate per user, corrupt or blocked storage never throws |
| `auth.service` | Friendly sign-in messages, quiet handling of a closed Google popup, neutral password reset |
| `auth.guard` | Signed-out guests can't reach the form. Guards wait for the saved session |
| `app.routes` | The guards are actually attached to the routes, no route is open to everyone, unknown addresses redirect, page titles |
| `airlines-data` | The bundled airline list: right size, valid codes, no junk or cargo rows, sorted, and the common airlines are present and unambiguous |
| `flight-details` (component) | Validation messages and focus, exact payload, double-submit, failure and retry, confirmation, returning visitors, updating, airline fill-in, draft restore |
| `a11y` (axe) | Zero WCAG 2.2 A/AA violations on every state of every page, plus proof the checker really finds problems |
| `announcer.service` | Announcements are debounced, replaced, repeatable and clearable |
| `airline-picker`, `sign-in`, `boarding-pass`, `progress-steps`, `app` | Keyboard and screen reader behavior, sign-in and reset flows, the confirmation pass, step tracker, avatar tooltip, sign-out cleanup |

Dates in tests are built relative to today, so they don't go stale. Test helpers live in `src/testing/` and are excluded from the production build.

## What I'd add next

- **Encrypted, expiring email links** (the production flow) instead of passwords: the guest taps the link in their email, and the booking context pre-fills known details.
- **Proxy the CRM call through a Cloud Function** so the token never reaches the browser, with server-side validation and rate limiting.
- **Time zone awareness** with an arrival airport picker, so arrival time is unambiguous and past-time checks can be exact.
- **Server-side record of submissions**, so "already sent" works across devices and the CRM can de-duplicate updates.
- **Email-app browsers.** Gmail and Outlook often open links in an in-app browser where Google blocks its sign-in popup. Encrypted links would remove this, and until then the app could detect the in-app browser and suggest opening the page in Safari or Chrome.
- **Localization**, since guests are international.
- **A real screen reader pass** (VoiceOver on iPhone and Mac, NVDA on Windows) and a usability session with a guest who relies on one. Automated checks can't tell whether the spoken wording is clear.
- **End-to-end tests** (Playwright) against the Firebase Auth emulator, to cover the real sign-in redirect and a full submission in a browser. The unit tests below stub both.

## AI-assisted development

An AI coding assistant was used throughout. [`docs/ai-assisted-development.md`](docs/ai-assisted-development.md) lists the prompts (condensed, not verbatim), the decisions, where the AI's output was wrong and how that was caught, and what has not been verified.

## Data credit

Airline names and codes come from the [OpenFlights](https://openflights.org/data) airline database, available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1.0/). `public/data/airlines.json` is a filtered version of that database (active passenger airlines with an IATA code) and is offered under the same license. The source was last updated in 2017, so a few names may be out of date. This is why the airline field accepts any name.
