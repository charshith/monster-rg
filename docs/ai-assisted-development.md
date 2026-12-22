# AI-assisted development log

This project was built with an AI coding assistant (Kiro, in the IDE). This document records how it was used, so a reviewer can see what was asked, what came back, what was checked, and where the output was wrong and had to be corrected.

> **How to read the prompts.** They are condensed and cleaned up for readability. The originals were shorter and more conversational, and a few were screenshots with a one-line request. Order, intent and constraints are preserved. They are not verbatim transcripts.

## Contents

1. [Approach](#approach)
2. [Prompt log](#prompt-log)
3. [Decisions](#decisions)
4. [Where the AI was wrong](#where-the-ai-was-wrong)
5. [How output was verified](#how-output-was-verified)
6. [Not verified](#not-verified)

## Approach

- **Spec first, then iterate.** The first prompt contained the full challenge brief (email and task document). Every later prompt was a small, reviewable change, not a rewrite.
- **Product questions before code.** For open-ended areas (UX gaps, airline data, accessibility) the assistant was asked to audit or compare options first, and implementation followed only after the trade-offs were stated.
- **Evidence over assertion.** Claims were checked by running something: a build, a test, a probe of the real endpoint, a screenshot at phone and desktop width, an accessibility scan. "It should work" was not accepted.
- **Tests came after the behavior settled.** They were added once the main flow worked, so they describe decisions that were already made. Writing them also surfaced real bugs (see [Where the AI was wrong](#where-the-ai-was-wrong)).
- **Temporary scaffolding was removed.** Throwaway preview pages and scratch scripts used for screenshots were deleted, and each time the repo was searched to confirm nothing remained.

## Prompt log

### 1. Scaffold from the brief
> Build this coding challenge in Angular, the way a senior developer would: current standards, clear naming, readable output. *(brief attached)*

**Result.** Angular 22 standalone app: zoneless change detection, signals, reactive forms, lazy routes, functional guards, a typed API service, Firebase Auth (email/password and Google), Firebase Hosting config, README.
**Checked.** Production build. The endpoint was probed with `curl` before writing the service: CORS is open (browser calls work), and a missing token returns a plain-text `401`, which is why the service reads responses as text.

### 2. Run it
> Run the app.

**Result.** Dev server on `localhost:4200`.
**Notes.** The Angular CLI's analytics prompt blocked the server twice. Analytics were disabled for the CLI.

### 3. Sign-in layout and animation
> Make the login page two columns: an image on the left, the form on the right. Add some animation.

**Result.** Illustration drawn as inline SVG, so there is no stock photo and no licensing question. Staggered entrance, drifting clouds, a plane, rolling waves.
**Checked.** Screenshots. They showed clouds drifting behind the headline and a hard edge on the waves, fixed in the next step.

### 4. Product name
> Use "Monster Reservation Group" as the title instead of "Airport pickup".

**Result.** Brand name in the header, tab title and README. Overlap and wave edge from step 3 fixed. The name was later corrected to "Monster Reservations Group" (step 9).

### 5. UX review, then implementation
> Review this like a senior UX designer: find the gaps and make the flow self-explanatory. Then implement them as a senior developer.

**Result.** The assistant listed gaps first, then fixed them: a three-step progress tracker; a "you've already sent this" view for returning guests; update-or-add-another after sending; the date spelled out under the date field; a time-zone-safe "arrival in the past" rule; password reset; a loading bar; cross-tab sign-out; a failure alert that scrolls into view.
**Checked.** The time-zone rule was exercised with sample dates (a Sydney to Honolulu flight lands "yesterday" on the guest's own clock, so a naive check would reject a valid booking).

### 6. Credentials
> What credentials should I use?

**Result.** The assistant probed the Firebase project instead of inventing a login. It returned `CONFIGURATION_NOT_FOUND`, meaning Authentication was not switched on yet. The answer was a list of console steps, not a made-up password.

### 7. Airline suggestions
> The airline dropdown isn't giving details. Is there an open API for airline names?

**Result.** Options compared (paid APIs with keys that would be exposed in the browser, the IATA search page, OpenFlights data). Decision in [Decisions](#decisions).

### 8. Implement the airline picker
> Yes, add it.

**Result.** Bundled list of 985 active passenger airlines (about 9 KB compressed), a generator script, a searchable ARIA combobox, and filling in the airline from the flight number.
**Checked.** Search results were inspected against the real data, which turned up mid-word noise ("ua" matching "Huaxia"), cargo carriers sharing codes with passenger airlines, and escaped apostrophes in the source file. All three were fixed in the generator or the ranking.

### 9. Follow-up fixes
> US date format. Company name is "Monster Reservations Group". Does forgot-password actually work? If I type "united", will the airlines show? Failed requests need proper messages.

**Result.** US-format text throughout; rename; a table of failure types with plain-language messages and an error code; tests for each failure.
**Checked.** Password reset: Firebase's reset endpoint accepted a request (an email arriving in an inbox was not verified). Dropdown: run in a test with the real airline list. Date format: native date inputs follow the browser's language and cannot be forced, and this limit was reported instead of hidden.

### 10. Confirmation as a boarding pass
> Restyle the success summary as a boarding pass: large flight number with a plane, a small grid, a tear-off stub with a tilted stamp. New headline. Show the sent time in the guest's time zone.

**Result.** A `BoardingPass` component, with the time zone name shown on the stub.
**Changes to the request.** The stamp reads "Pickup requested", not "Pickup sent", because nothing has been dispatched yet. Returning guests keep a heading that says they already sent their details.

### 11 and 12. Account avatar
> Show a circle with the initial instead of the email. On hover, show the email.

**Result.** Avatar with a tooltip that opens on hover, on keyboard focus and on tap.
**Checked.** Screenshots at 320, 375 and desktop widths showed the tooltip clipped on narrow phones. The avatar was moved to the screen edge so it opens inward.

### 13 and 14. Unit tests, then a coverage question
> Add unit test suites. Are all test cases covered?

**Result.** Suites for validators, services, guards, storage, components and routes. The second prompt led to reading the coverage report line by line instead of quoting the headline number, which exposed untested branches. They were covered or explicitly accounted for.
**Checked.** Deliberate bugs were introduced to confirm tests fail (removing the double-submit guard, dropping the token header, zeroing the time-zone window), then reverted.

### 15. Read-backs under fields
> Show highlights under the fields like this. *(screenshot)*

**Result.** A small `FieldConfirmation` component: the date in words, the time in 12-hour form ("Lands 2:18 PM local"), and "Filled in from UA", limited to the three fields where a slip is likely.

### 16 and 17. Visual theme across all pages
> Give pages 2 and 3 this background and card style. *(screenshot)* Apply the same theme to page 1.

**Result.** A fixed teal-to-sand gradient and one shared floating-card style used by all three pages.

### 18. Accessibility
> Add accessibility and screen reader features.

**Result.** An audit first (axe in a real browser, a manual keyboard walkthrough, a computed contrast check), then fixes: skip link, focus management on page changes and after failures, one shared live-region announcer, required-field semantics, stronger focus rings and outlines, a text fade behind the illustration, 44px tap targets, reduced-motion handling. Details are in the README.

### 19. This document
> Add a file describing the prompts used, written the way a careful senior developer would document it.

## Decisions

**Directed by me:** the two-column sign-in; US date and time wording; the company name; the boarding-pass concept and headline; the initial-letter avatar and hover email; the read-back lines under the fields; the teal-to-sand theme; the scope of the accessibility work.

**Recommended by the assistant, accepted after discussion:**

| Decision | Reason |
| --- | --- |
| Bundle the airline list instead of calling an API | Every live API needs a key, which would be exposed in a browser app, and free quotas are small. A bundled file cannot fail because a third party is down. Source is OpenFlights under ODbL, credited in the README. |
| Accept any typed airline | The data is from 2017, so suggestions help but never block. |
| Don't guess an airline when a code is shared | Seventeen codes belong to more than one airline. A wrong guess is worse than an empty field. |
| Reject arrival times only if past everywhere on Earth (26-hour window) | The app knows the device's time zone, not the airport's. A stricter rule would turn away valid guests. |
| Clear saved details on sign-out | The app may run on a shared device. This favors privacy over remembering the confirmation. |
| Same message whether or not an email has an account | Stops the reset form being used to find out who has an account. |
| "Pickup requested", not "Pickup sent" on the stamp | Nothing has been dispatched at that point. |

## Where the AI was wrong

Recorded because catching these is part of the process.

| What went wrong | How it was found | Fix |
| --- | --- | --- |
| Flight-number rule accepted digits only (`1234` read as code "12" plus flight "34") | A unit test written to reject it | Airline codes now need a letter, as IATA requires |
| Past-date check used the device's time zone and would reject valid cross-time-zone bookings | UX review | 26-hour window (see Decisions) |
| An unexpected non-`Error` failure during sign-in showed no message at all | Writing a test for the fallback | Generic message shown instead |
| Clouds drifted behind the headline, waves left a hard edge | Screenshots | Repositioned and widened |
| Account tooltip ran off the screen on narrow phones | Screenshots at 320px | Avatar moved to the edge so the tooltip opens inward |
| Show/Hide password button spoke "Show password" while displaying "Hide" | Accessibility audit | Spoken name now follows the visible word |
| Placeholder text, field outlines and focus ring below WCAG contrast; white text over the illustration at 3.1:1 | Computed contrast, not visual judgment | New color tokens and a text fade, now guarded by a script |
| Focus dropped to the top of the page when a button was disabled during sending | Accessibility review | Focus returns to the button or "Try again" |
| Several of the assistant's own tests were wrong (waiting on the wrong thing, selectors that did not exist, an assertion that locked in a silent failure) | Test failures | Tests corrected. In one case the code was fixed instead (see the third row). |

## How output was verified

- `npm run test:ci`: unit and component tests, including axe checks over every state of every page.
- `npm run test:coverage`: statements, branches and functions, read line by line.
- `npm run a11y:contrast`: computes WCAG contrast for each color pair from the real CSS values, and fails if one drops below the limit.
- `ng build`: production build with no warnings, and a search to confirm no test code or preview scaffolding reached `src/`.
- Screenshots at phone and desktop width, and a keyboard-only walkthrough of each page in a real browser.
- Deliberate-bug checks ("mutation checks") on the riskiest behaviors, to prove the tests can fail.

## Not verified

At the time of writing:

- A complete run against real services: a real Firebase account signing in, and a real submission accepted by the live endpoint with the real token.
- Any testing with a real screen reader (VoiceOver, NVDA). Automated checks cannot judge whether the spoken wording is clear.
- Real phones. Layout was checked with browser emulation.
- A reset email actually arriving. Only that Firebase accepted the request.
