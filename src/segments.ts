import type { ClipLike } from './types';

/** One thing the player plays: a whole clip, or the in / main-range / out part of a word. */
export interface Segment {
  src: string;
  /** Start position in seconds. */
  start?: number;
  /** Stop (and move on) at this position in seconds. */
  end?: number;
  /** Playback rate (in/out transitions use `in_out_speed`). */
  rate?: number;
  caption?: string;
  /** Loop forever (the idle clip). */
  loop?: boolean;
}

/** Turns one playlist clip into its in -> main[active range] -> out segments. */
export function clipSegments(clip: ClipLike, caption?: string): Segment[] {
  if (!clip.url) return [];
  const rate = clip.in_out_speed || 1;
  if (clip.in_url && clip.out_url) {
    return [
      { src: clip.in_url, rate, caption },
      { src: clip.url, start: clip.active_start_s ?? undefined, end: clip.active_end_s ?? undefined, caption },
      { src: clip.out_url, rate, caption },
    ];
  }
  return [{ src: clip.url, caption }];
}
