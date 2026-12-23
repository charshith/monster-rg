/**
 * The resort team is US based, so dates and times read the US way for everyone
 * ("Sunday, January 10, 2027 at 2:30 PM"), whatever the guest's browser language.
 */
export const DISPLAY_LOCALE = 'en-US';

/** Fits a half-width cell on the boarding pass: "Sun, Jan 10, 2027". */
export const PASS_DATE: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
export const SHORT_TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
export const SENT_DATE: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };

/**
 * No timeZone option, so the device's own time zone is used. The zone name is shown
 * ("12:50 AM GMT+5:30") because the guest may be far from the resort, and it says whose clock this is.
 */
export const SENT_TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
