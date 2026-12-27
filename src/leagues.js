// Leagues: small private leaderboards for friends.
//
// A league is a name and a six-character code. Anyone with the code can join,
// and the daily board can be narrowed to a league's members. Players still
// only ever appear under their made-up nickname (leaderboard.js); the league
// name is the one thing here a player types, so it is cleaned and kept short.
//
// Nothing is stored apart from events ('league_create', 'league_join',
// 'league_leave') in the same log as everything else, so both stores work
// unchanged. The current leagues are rebuilt by replaying those events.

import { GameError } from './engine.js';

export const LEAGUE_LIMITS = {
  nameChars: 24, // longest league name
  perVisitor: 5, // leagues one player can be in at once
  members: 200, // players in one league
  createsPerDay: 5, // new leagues one player can make in a day
};

// No 0/O or 1/I, so a code read aloud or copied by hand can't be mistyped.
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

// Control characters, plus the invisible and text-direction characters that
// could hide or reorder a name other players will read.
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

/** A league name as it will be stored: cleaned, 1 to 24 characters. Throws if nothing usable is left. */
export function cleanLeagueName(raw) {
  if (typeof raw !== 'string') throw new GameError('bad_name', 'Give your league a name.');
  // Whitespace first, so a tab or a line break becomes a space instead of vanishing.
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').replace(UNSEEN, '').replace(/ {2,}/g, ' ').trim();
  const length = [...name].length; // count characters, not UTF-16 halves
  if (length < 1) throw new GameError('bad_name', 'Give your league a name.');
  if (length > LEAGUE_LIMITS.nameChars) throw new GameError('bad_name', `Keep the league name to ${LEAGUE_LIMITS.nameChars} characters.`);
  return name;
}

/** A typed code, tidied (case, spaces, dashes), or null if it can't be a code. */
export function cleanLeagueCode(raw) {
  if (typeof raw !== 'string') return null;
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  return CODE_RE.test(code) ? code : null;
}

/**
 * A fresh random code. 32 letters divide a byte evenly, so every code is
 * equally likely. Uses the platform's secure random source because the code
 * is the only thing that lets someone into a league.
 */
export function newLeagueCode() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/**
 * The leagues an events log describes. Reads the log from where it stopped
 * last time, so it stays cheap as the log grows (the log is append-only).
 *   const leagues = leagueIndex();
 *   leagues.read(events).get(code) -> { code, name, createdBy, members: Set<visitorId> } | undefined
 * A league whose last member has left is closed: it keeps its code (so the
 * code is never handed out again) but can't be joined or seen.
 */
export function leagueIndex() {
  const byCode = new Map();
  let log = null;
  let cursor = 0;
  return {
    read(events) {
      if (events !== log || events.length < cursor) { // a different log: start over
        byCode.clear();
        log = events;
        cursor = 0;
      }
      for (; cursor < events.length; cursor += 1) {
        const e = events[cursor];
        if (e.type === 'league_create' && !byCode.has(e.code)) {
          byCode.set(e.code, { code: e.code, name: e.name, createdBy: e.visitorId, members: new Set([e.visitorId]), closed: false });
        } else if (e.type === 'league_join') {
          const l = byCode.get(e.code);
          if (l && !l.closed) l.members.add(e.visitorId);
        } else if (e.type === 'league_leave') {
          const l = byCode.get(e.code);
          if (l) {
            l.members.delete(e.visitorId);
            if (!l.members.size) l.closed = true;
          }
        }
      }
      return {
        /** An open league by code, or undefined. */
        get: (code) => (byCode.get(code)?.closed ? undefined : byCode.get(code)),
        /** Has this code ever been used? */
        taken: (code) => byCode.has(code),
        /** The open leagues a visitor is in, oldest first. */
        of: (visitorId) => [...byCode.values()].filter((l) => !l.closed && l.members.has(visitorId)),
      };
    },
  };
}

/** What a member may see of a league. Member ids never leave the server; only the count does. */
export function publicLeague(league, visitorId) {
  return { code: league.code, name: league.name, members: league.members.size, mine: league.createdBy === visitorId };
}
