// Which item plays today. Days roll over at midnight Eastern time.
import { SCENARIOS } from './scenarios.js';

// Day #1 unless a launch date is set (HAGGLE_LAUNCH_DATE, a YYYY-MM-DD day).
export const LAUNCH_DATE = '2026-12-15';
const TZ = 'America/New_York';

const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** A launch date setting, used only when it is a real YYYY-MM-DD day. A bad one is reported and ignored. */
export function launchDateFrom(value, { warn = console.warn } = {}) {
  if (isDay(value)) return value;
  if (value !== undefined && value !== null && value !== '') warn(`HAGGLE_LAUNCH_DATE "${value}" is not a YYYY-MM-DD day; using ${LAUNCH_DATE}.`);
  return LAUNCH_DATE;
}

/** YYYY-MM-DD for a moment, in Eastern time. */
export function etDate(at = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

function dayNumber(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function addDays(isoDate, n) {
  const ms = (dayNumber(isoDate) + n) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  return dayNumber(b) - dayNumber(a);
}

/** The day's puzzle: number, date and scenario. */
export function puzzleFor(isoDate, launchDate = LAUNCH_DATE) {
  const index = Math.max(0, daysBetween(launchDate, isoDate)); // days before launch play item 1
  const scenario = SCENARIOS[((index % SCENARIOS.length) + SCENARIOS.length) % SCENARIOS.length];
  return { day: isoDate, number: Math.max(1, index + 1), scenario };
}

/** Offset of Eastern time from UTC in minutes for a moment (e.g. -300 in winter). */
function etOffsetMinutes(at) {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName').value; // "GMT-5"
  const m = part.match(/GMT([+-]\d+)(?::(\d+))?/);
  if (!m) return 0;
  const h = Number(m[1]);
  return h * 60 + Math.sign(h) * Number(m[2] || 0);
}

/** The moment the next item unlocks (next midnight Eastern). */
export function nextResetAt(at = new Date()) {
  const tomorrow = addDays(etDate(at), 1);
  const [y, m, d] = tomorrow.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  // Use the offset in force at that midnight (handles daylight saving changes).
  const offset = etOffsetMinutes(new Date(guess - etOffsetMinutes(new Date(guess)) * 60000));
  return new Date(guess - offset * 60000);
}
