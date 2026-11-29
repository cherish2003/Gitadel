import type { Puzzle, PuzzleKind } from '../contract';
import { hashString } from '../shared/random';

/**
 * Elo-style ratings for judgment skills, one per puzzle kind. Ratings are private: they live only in this
 * browser's localStorage and are never sent anywhere.
 */
export const START_RATING = 1000;
const DIFFICULTY_RATING = { easy: 900, medium: 1200, hard: 1500 } as const;
const K = 32;
const KEY = 'gitadel.profile.v1';

export interface PlayRecord {
  best: number;
  /** Score of the first attempt: the only one that moves the rating. */
  first: number;
  attempts: number;
  at: string;
}

export interface Profile {
  version: 1;
  ratings: Record<PuzzleKind, number>;
  /** Keyed by `${repoKey}/${puzzleId}`. */
  played: Record<string, PlayRecord>;
}

export function newProfile(): Profile {
  return { version: 1, ratings: { 'bug-hunt': START_RATING, 'blast-radius': START_RATING }, played: {} };
}

export function puzzleRating(p: Puzzle): number {
  return p.rating ?? DIFFICULTY_RATING[p.difficulty];
}

/** Expected 0..1 score of a player against a puzzle. */
export function expectedScore(player: number, puzzle: number): number {
  return 1 / (1 + Math.pow(10, (puzzle - player) / 400));
}

export function nextRating(player: number, puzzle: number, score: number): number {
  return Math.round(player + K * (score / 100 - expectedScore(player, puzzle)));
}

export function overallRating(p: Profile): number {
  const r = Object.values(p.ratings);
  return Math.round(r.reduce((a, b) => a + b, 0) / r.length);
}

/** Records a result. Only the first attempt at a puzzle changes the rating; replays just track the best score. */
export function recordResult(profile: Profile, key: string, puzzle: Puzzle, score: number, now = new Date()): { profile: Profile; delta: number; first: boolean } {
  const prev = profile.played[key];
  const next: Profile = { ...profile, ratings: { ...profile.ratings }, played: { ...profile.played } };
  if (prev) {
    next.played[key] = { ...prev, best: Math.max(prev.best, score), attempts: prev.attempts + 1, at: now.toISOString() };
    return { profile: next, delta: 0, first: false };
  }
  const before = profile.ratings[puzzle.kind];
  next.ratings[puzzle.kind] = nextRating(before, puzzleRating(puzzle), score);
  next.played[key] = { best: score, first: score, attempts: 1, at: now.toISOString() };
  return { profile: next, delta: next.ratings[puzzle.kind] - before, first: true };
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadProfile(store: Pick<Storage, 'getItem'> | null = storage()): Profile {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return newProfile();
    const p = JSON.parse(raw) as Profile;
    return p.version === 1 ? { ...newProfile(), ...p, ratings: { ...newProfile().ratings, ...p.ratings } } : newProfile();
  } catch {
    return newProfile();
  }
}

export function saveProfile(profile: Profile, store: Pick<Storage, 'setItem'> | null = storage()) {
  try {
    store?.setItem(KEY, JSON.stringify(profile));
  } catch {
    /* storage full or unavailable: ratings stay in memory */
  }
}

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Today's puzzle for this city: the same for everyone on the same day. */
export function dailyIndex(count: number, repo: string, date = new Date()): number {
  return count ? hashString(`${repo}|${day(date)}`) % count : -1;
}
