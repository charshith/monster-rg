// Checks the color pairs the app actually uses against WCAG 2.2 AA, reading the real values
// from the CSS variables in src/styles.scss, so changing a color there is checked automatically.
//
//   npm run a11y:contrast
//
// Text needs 4.5:1. Anything a guest must see to use the page (field outlines, focus rings) needs 3:1.
// Exits with an error if any pair fails, so it can run in CI.

import { readFile } from 'node:fs/promises';

const STYLES = new URL('../src/styles.scss', import.meta.url);
const TEXT = 4.5;
const GRAPHIC = 3;

const css = await readFile(STYLES, 'utf8');
const tokens = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, hex]) => [name, hex]));

/** A token name ("color-muted") or a literal hex color. */
const color = (ref) => {
  const hex = ref.startsWith('#') ? ref : tokens[ref];
  if (!hex) throw new Error(`No color named "${ref}" in src/styles.scss`);
  return hex;
};

const channel = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
};

// The page behind the cards runs from gradient-start (top) to color-page (bottom), so check both ends.
const surfaces = ['color-surface', 'color-page', 'gradient-start'];

const checks = [
  ...surfaces.flatMap((bg) => [
    ['body text', 'color-ink', bg, TEXT],
    ['muted text (hints, labels)', 'color-muted', bg, TEXT],
    ['links and brand text', 'color-primary', bg, TEXT],
    ['field outline', 'color-border-strong', bg, GRAPHIC],
    ['focus ring', 'color-primary', bg, GRAPHIC],
  ]),
  ['placeholder text', 'color-placeholder', 'color-surface', TEXT],
  ['error text', 'color-error', 'color-surface', TEXT],
  ['error field outline', 'color-error', 'color-surface', GRAPHIC],
  ['alert text', '#5f1511', 'color-error-soft', TEXT],
  ['notice text', 'color-primary-dark', 'color-primary-soft', TEXT],
  ['confirmation text', 'color-primary-dark', 'color-surface', TEXT],
  ['button text', '#ffffff', 'color-primary', TEXT],
  ['button text on hover', '#ffffff', 'color-primary-dark', TEXT],
  ['skip link and tooltip text', '#ffffff', 'color-ink', TEXT],
];

let failures = 0;
for (const [what, fg, bg, needed] of checks) {
  const value = ratio(color(fg), color(bg));
  const ok = value >= needed;
  failures += ok ? 0 : 1;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${value.toFixed(2).padStart(5)}:1  needs ${needed}  ${what}  (${fg} on ${bg})`);
}

console.log(`\n${checks.length - failures} of ${checks.length} pairs pass.`);
if (failures > 0) {
  process.exit(1);
}
