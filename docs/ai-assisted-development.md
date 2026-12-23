# AI-assisted development log

This project was built with an AI coding assistant (Kiro, in the IDE). This document records how it was used, so a reviewer can see what was asked, what came back, what was checked, and where the output was wrong and had to be corrected.

> **How to read the prompts.** They are condensed and cleaned up for readability. The originals were shorter and more conversational, and a few were screenshots with a one-line request. Order, intent and constraints are preserved. They are not verbatim transcripts.

## Contents

1. [Approach](#approach)
2. [Prompt log](#prompt-log)
3. [Decisions](#decisions)
4. [Where the AI was wrong](#where-the-ai-was-wrong)
5. [How output was verified](#how-output-was-verified)
6. [Verified by the developer](#verified-by-the-developer)
7. [Not verified, and not built](#not-verified-and-not-built)

## Approach

- **Spec first, then iterate.** The first prompt contained the full challenge brief (email and task document). Every later prompt was a small, reviewable change, not a rewrite.
- **Product questions before code.** For open-ended areas (UX gaps, airline data, accessibility) the assistant was asked to audit or compare options first, and implementation followed only after the trade-offs were stated.
- **Evidence over assertion.** Claims were checked by running something: a build, a test, a probe of the real endpoint, a screenshot at phone and desktop width, an accessibility scan. "It should work" was not accepted.
- **Tests came after the behavior settled.** They were added once the main flow worked, so they describe decisions that were already made. Writing them also surfaced real bugs (see [Where the AI was wrong](#where-the-ai-was-wrong)).
- **Honest numbers.** When a claim went stale it was corrected, not left. For example, the README said 99% coverage until the new features dropped it to 86.8%, so it was corrected to the measured number and the files behind the gap were named. It was updated again, to 96.0%, once the scanner screen had tests.
- **Things that could not be done were said so.** The assistant could not log in to Firebase, enable billing or get an API key, so it did not deploy, and it left the live flight lookup unbuilt and documented as designed, not built.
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

**Result.** This file, plus a README section linking to it. It was written from the conversation, so the developer was asked to read it and correct anything that didn't match.

### Second round: eleven changes in one request

The next prompt was a single list, with a hired candidate's repository and live site as a reference, and an instruction to deploy and test after each feature. The prompts below are condensed from that list, one per change. Firebase login was not available to the assistant, so nothing could be deployed; each change was built, tested and, where it could be, measured locally. Deploying was left to the developer.

### 20. Console error NG0911 after sign-in
> After sign-in the console shows NG0911. `restoreFocus()` runs after the page has navigated away. Inject `DestroyRef` and return early if it is destroyed. Add a test.

**Result.** The guard is in `sign-in.ts`.
**Checked.** The test was written first and failed with the exact message, "NG0911: View has already been destroyed", before the fix made it pass.

### 21. TypeScript strict mode
> The README says strict mode but `tsconfig.json` doesn't have it. Add `strict` and `strictTemplates` and fix what breaks.

**Result.** Both added. The app, the specs and a full test run produced no errors, as predicted.

### 22. `.gitignore` cleanup
> Remove the `environment.ts` line from `.gitignore`. The file is committed on purpose.

**Result.** No change: the line was not in this copy of the repository, and `environment.ts` was already tracked. Reported as already correct instead of making an edit to look busy.

### 23. Name missing on the success screen
> After Update, then Cancel, the screen says "See you at arrivals!" with no name. It should always show the name when the account has one.

**Result.** The heading no longer depends on whether the guest just finished. The first name is used only when the account really has a name: an email-only account gets no name, rather than "info" guessed from "info@…".
**Checked.** A test follows the reported path (send, update, cancel) and a second covers the email-only case.

### 24. Don't resend an unchanged update
> "Update these details" then "Send updated details" with nothing changed sends a duplicate. Keep the button disabled until something differs, with a hint.

**Result.** The button is disabled with the requested hint, and the submit handler refuses too, so the Enter key can't bypass it. Spaces, letter case and blank notes don't count as changes, because they are cleaned before sending.
**Checked.** Thirteen tests. Making the comparison always return "changed" made five of them fail, so they do detect the guard.

### 25. Flaky auth tests
> 22 tests in `auth.service.spec.ts` fail in the full run because `vi.mock('firebase/auth')` doesn't hold once other specs load the real Firebase. Wrap the Firebase calls in an injectable service and fake that in the spec.

**Result.** `FirebaseAuthClient` wraps the SDK with no logic of its own; `AuthService` keeps the logic and the spec fakes the wrapper through TestBed. No `vi.mock` is left in the project.
**Checked.** The full suite, run twice in a row.

### 26. Candidate header
> Change `candidateName` to `'Harshith Charugulla'` and update any test that checks the old value.

**Result.** Changed. The existing test read the value from the environment, so it never pinned the old name; a test now pins the exact full name, because the brief requires it.

### 27. Add to calendar
> Add an "Add pickup to calendar" button that downloads an `.ics` built in the browser: title, one hour, a description, escaped per RFC 5545, CRLF line endings.

**Result.** A pure builder, a small download service, and the button.
**Checked.** Tests for escaping, folding (counted in bytes, never splitting an emoji), midnight and leap-day roll-over, and the button. The output was also read by an independent iCalendar parser (`ical.js`), which found the title, floating times, one-hour length and escaped text all correct.

### 28. My pickups, history and duplicates
> Store each successful submission in Firestore under `users/{uid}/pickups/{id}` only after the resort returns 200. Rules: a guest reads and writes only their own. Update overwrites the same id; Add creates a new one; the same flight and day asks "Update that pickup instead?". Add a My pickups page behind the guard, in the avatar menu, with Update (before the pickup time) and Remove. Replace the localStorage store. If the resort accepts but Firestore fails, still show success with a note.

**Result.** A thin Firestore wrapper, a `PickupService` holding the logic, `firestore.rules`, the My pickups page, an avatar menu, and the form reworked around "which pickup am I updating". The draft now remembers which pickup it belongs to, so a refresh in the middle of an update stays an update.
**Checked.** 60 tests against the real Firestore emulator, including one that runs the app's real write code against the real rules. Weakening the ownership rule made exactly the five cross-guest tests fail.

### 29. Scan a boarding pass, on the device
> Add "Scan boarding pass": camera on a phone, upload on a desktop. Decode the barcode in the browser with a library, no AI and no server. Parse IATA BCBP, fill the flight number, the date from the Julian day and the airline, leave the time. Show what was filled, and handle no barcode and a denied camera.

**Result.** A BCBP parser, a barcode decoder that loads only when someone scans, a camera service and a scanner panel. The date note says a pass shows the day the flight *leaves*, so a guest who lands the next day knows to check it.
**Checked.** 52 parser tests, and a round trip that draws real PDF417, Aztec and QR barcodes and reads them back.
**Not finished at this point.** The scanner screen had no unit tests, and no real camera was tried. The tests were added in entry 37. A real camera still has not been tried.

### 30. Live flight lookup through a server
> Create a callable Cloud Function that needs a signed-in guest, takes a flight number and date, and calls a flight-data API. The key is a Firebase secret. Show "Look up arrival time", suggest the time, never overwrite what was typed, give up after 5 seconds, cache per flight and day, rate limit per guest.

**Result.** Not built. It needs the Blaze plan and an API key, and the assistant can do neither. The design is in the README so it can be built next.

### 31. "Post login I don't see UI. It says Loading your details."
> *(a bug report)*

**Result.** The assistant asked the project directly instead of guessing, and found "The database (default) does not exist for project monster-test-3581d". Firestore doesn't fail in that case, it retries forever, and the new page waited on it with no limit. Every history read now gives up (5 seconds; 3 for the repeat check; 8 for saves), so the page can't hang.
**Checked.** Tests reproduce the hang with a promise that never settles, for the form, the repeat check and My pickups.

### 32. "Why are we calling Listen/channel on each keystroke?"
> *(a question about network traffic)*

**Result.** The code was read first: Firestore is touched only when the page opens, on Send, and on My pickups. Then it was measured in a real browser: 23 requests in 25 seconds with no typing and none during 30 keystrokes. They were the SDK retrying against the missing database.
**A mistake along the way.** The first measurement showed zero requests even at page load, which looked wrong. The stand-in sign-in used for the test applied to the page but not to the history service, which found nobody and failed instantly. The test was fixed and rerun.

### 33. "I have created the database" (then, "my bad, now Firestore")
> The first link was to a Realtime Database (`…firebaseio.com`).

**Result.** Realtime Database and Cloud Firestore are different products. The assistant checked which one existed instead of taking the link as proof, found Firestore still missing, and said so. After the second message it confirmed Firestore now answered "permission denied", which is the expected locked state until the rules are published.

### 34. "Can't I test locally first?" then "No need to set up locally"
> *(a question, then a reversal)*

**Result.** A local setup with the Auth and Firestore emulators and a stand-in for the resort's endpoint was built, then removed when the developer decided to deploy instead. It was removed completely and the build and tests were rerun, so it adds nothing to the final change.

### 35. "I can see 58 changed files. I need simple options."
> *(a request to simplify)*

**Result.** The changes were counted (56 files, 31 of them new, 16 of them tests) and two simple ways to commit them were offered, with the deploy commands. One commit was recommended. It was explained that the work can't be split cleanly by feature, because one file holds the code for several of them.

### 36. The README and this file
> Update the README and this file.

**Result.** The README's stale sections were rewritten, and numbers were re-measured before being written down. Coverage was 86.8%, not the 99% the old text claimed.

### 37. Scanning the same flight while updating
> On My pickups I clicked Update on the first pickup, then uploaded the boarding pass for the same flight. "Send updated details" should be enabled, because it is the same flight that is in the database. Handle this and add tests, for the camera and for the photo upload.

**What was found.** The case was reproduced before anything was changed. After the scan every answer was exactly as sent, so the button stayed disabled with "Nothing has changed yet". Directly above it, a box said "Filled from your boarding pass" and told the guest to check the date. The two messages contradicted each other.
**What was not done, and why.** The button was **not** enabled. The details are identical, so sending would put the same pickup in the resort's system twice. That is the duplicate the earlier "don't resend an unchanged update" rule prevents, and the repeated-flight question treats an exact repeat the same way. The developer was told this plainly and can overrule it.
**Result.** A pass for the flight already sent, on the same day, now says "That's the flight you already sent: 6E 2016, Dec 31" and "Nothing is different yet", restores the flight, airline and date if the guest had changed them, and keeps the landing time and guests. If the guest has other changes it says "Your other changes are still there." This now agrees with the hint under the button.
**Checked.** The scanner screen, which had no tests, got 34: upload and camera side by side, including a blocked camera, no barcode, a pass with several flights, the camera turning off, and two reads never overlapping. 51 more tests in the form run every case through both a photo upload and the camera, and one test checks both give the same state. With the recognition switched off, 12 tests failed, 6 through each route.
## Decisions

**Directed by me:** the two-column sign-in; US date and time wording; the company name; the boarding-pass concept and headline; the initial-letter avatar and hover email; the read-back lines under the fields; the teal-to-sand theme; the scope of the accessibility work. In the second round: saving history only after the resort accepts, the Firestore layout and ownership rule, "update overwrites, add creates", the repeated-flight question, editing only before the pickup, the calendar file's contents, reading boarding passes on the device and without AI, and the design of the live flight lookup.

**Recommended by the assistant, accepted after discussion:**

| Decision | Reason |
| --- | --- |
| Bundle the airline list instead of calling an API | Every live API needs a key, which would be exposed in a browser app, and free quotas are small. A bundled file cannot fail because a third party is down. Source is OpenFlights under ODbL, credited in the README. |
| Accept any typed airline | The data is from 2017, so suggestions help but never block. |
| Don't guess an airline when a code is shared | Seventeen codes belong to more than one airline. A wrong guess is worse than an empty field. |
| Reject dates and times before now on the guest's clock (earlier: a 26-hour window) | The 26-hour window let yesterday through, which looked like a bug. The cost is that a rare date-line flight can't enter its landing day until the airport's zone is known. |
| Clear saved details on sign-out | The app may run on a shared device. This favors privacy over remembering the confirmation. |
| Same message whether or not an email has an account | Stops the reset form being used to find out who has an account. |
| "Pickup requested", not "Pickup sent" on the stamp | Nothing has been dispatched at that point. |
| History is saved after the resort accepts, and a failed save doesn't undo success | The resort is the source of truth. A guest who has told the resort must not be shown an error because a side record failed. |
| Every Firestore read and save has a time limit | Firestore retries silently forever when it can't connect, so without a limit one missing database froze the page. |
| An exact repeat sends nothing, and a near repeat asks | The aim was to never send the resort the same pickup twice by accident. |
| Remove from list never says "cancel" | It only clears the guest's list. The resort already has the details, and the screen says so before the guest confirms. |
| Update only until the arrival time, on the guest's clock | The airport's time zone is unknown. A small error in whether a button is shown is acceptable. |
| Greet by name only when the account has a real name | Guessing "info" from "info@…" reads wrongly. |
| The date from a boarding pass is flagged as the departure date | A pass has no arrival date. A long flight lands on a later day, so the guest is told to check. |
| Parse the barcode, don't use AI | The format is exact and documented. A parser is free, works offline after loading, and a photo of a boarding pass (name, booking reference) never leaves the phone. |
| The scanner is loaded only when used | The library is about 1 MB. A guest who types their flight shouldn't pay for it. |
| Test the Firestore rules in the real emulator, with the app's real write code | Fakes can't show whether the rules and the app agree. A mismatch would otherwise appear as a silent "couldn't save to your history". |
| Pin `firebase-tools` to version 15 | Version 16 needs Java 25. Version 15 runs the emulator on Java 21, so reviewers can run the rules tests. |
| A scan of the flight already sent changes nothing, and the button stays disabled | The developer expected it to be enabled. Enabling it would let the guest re-send identical details, which the update rule exists to stop. The conflict was explained and left for the developer to overrule. |
| Leave the live flight lookup unbuilt, and design it in the README | It needs billing and an API key the assistant can't create. A documented design is better than a half-built feature. |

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
| The page waited forever for the guest's history: there was no time limit, so a Firestore that never answered froze it on "Loading your details…" | A bug report from the developer, then a direct check of the project, which showed the database didn't exist | Every read and save has a time limit, with tests that reproduce a request that never settles |
| `PickupService.get` and `remove` threw immediately when nobody was signed in, while its other methods rejected a promise | A test for the signed-out case | Both made `async`, so every method fails the same way |
| "Add a flight" from My pickups had no Cancel button, so the guest had no way back | A test for going back failed | The page now treats that link like Edit: Cancel returns to My pickups |
| The first measurement of Firestore network traffic was invalid (zero requests, even at page load) | Zero was implausible. The stand-in sign-in applied to the page but not to the history service | Provided at route level, then rerun. The real result was 23 requests idle and none while typing |
| The README claimed 99% coverage, which the new features made untrue (86.8%) | Re-running coverage before updating the README | The README states the measured numbers and names the untested files |
| After scanning the flight already sent, the page said it had "filled in" details that were already there, directly above a button saying nothing had changed | The developer's report, then a reproduction before any change | The scan now recognises the flight already sent and says so, and agrees with the button |
| Several of the assistant's own tests were wrong (waiting on the wrong thing, selectors that did not exist, an assertion that locked in a silent failure) | Test failures | Tests corrected. In one case the code was fixed instead (see the third row). |

## How output was verified

- `npm run test:ci`: unit and component tests, including axe checks over every state of every page.
- `npm run test:coverage`: statements, branches and functions, read line by line.
- `npm run a11y:contrast`: computes WCAG contrast for each color pair from the real CSS values, and fails if one drops below the limit.
- `ng build`: production build with no warnings, and a search to confirm no test code or preview scaffolding reached `src/`.
- Screenshots at phone and desktop width, and a keyboard-only walkthrough of each page in a real browser.
- Deliberate-bug checks ("mutation checks") on the riskiest behaviors, to prove the tests can fail: the unchanged-update guard (5 tests failed), the Firestore ownership rule (5 emulator tests failed), the time-zone window, the double-submit guard and the token header.
- `npm run test:rules`: 60 tests in the Firestore emulator, loading the real `firestore.rules` and running the app's real write code against them.
- `npm run test:barcode`: 15 tests that draw real PDF417, Aztec and QR barcodes, read them back with the app's library and options, and parse the result.
- An independent iCalendar parser (`ical.js`) reading the generated `.ics` files.
- Direct checks of the real Firebase project over its public API (is Authentication on, does the Firestore database exist), instead of assuming.
- Network traffic measured in a real browser, with and without typing.
- `npm run test:ci`: 669 tests in 23 suites. `npm run test:coverage` reported 96.0% of statements and 89.7% of branches.

## Verified by the developer

These were checked by the developer, not by the assistant:

- A real submission to the live endpoint returned **HTTP 200**, seen in the browser's DevTools Network tab. This was previously listed as not verified.

## Not verified, and not built

At the time of writing:

- **Firestore history on the real project.** The database was created, but the assistant could not log in to Firebase, so the security rules and the new build had not been deployed by it. Saving, reloading and My pickups against the real project have not been seen. They are tested against the emulator.
- **The boarding pass scanner on a real camera.** The parser, the barcode reading and the scanner screen are tested, but with a fake camera. No real phone camera was tried.
- **The live flight lookup is not built.** It needs the Blaze plan and an API key.
- **Any testing with a real screen reader** (VoiceOver, NVDA). Automated checks cannot judge whether the spoken wording is clear.
- **Real phones.** Layout was checked with browser emulation.
- **A reset email actually arriving.** Only that Firebase accepted the request.
- **The README's test login** has to be filled in by the developer.
