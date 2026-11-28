/**
 * Structural types for the parts of the `talksign` JS SDK this package uses.
 * They match `talksign` >= 0.1 (Clip, IdleClip, EchoStream) without importing it at runtime,
 * so any compatible stream (or a test fake) works.
 */

/** One word of a realtime playlist (see `Clip` in the `talksign` package). */
export interface ClipLike {
  gloss: string;
  letter?: string | null;
  url: string | null;
  in_url?: string | null;
  out_url?: string | null;
  active_start_s?: number | null;
  active_end_s?: number | null;
  in_out_speed?: number | null;
}

/** The avatar's rest-pose loop (`idle` on realtime and avatar responses). */
export interface IdleClipLike {
  url: string;
  expires_at?: string;
}

export type EchoEventLike =
  | { type: 'sentence'; index: number; text: string }
  | { type: 'clip'; clip: ClipLike; sentenceIndex?: number; clipIndex?: number; last?: boolean }
  | { type: 'idle'; idle: IdleClipLike | null }
  | { type: 'interrupted' }
  | { type: 'error'; error: unknown; sentenceIndex?: number; text?: string }
  | { type: 'done' };

/** What the player needs from an `EchoStream`. */
export interface EchoStreamLike {
  idle?: IdleClipLike | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(type: any, fn: (e: any) => void): () => void;
  pushText(chunk: string): void;
  flush(): void;
  interrupt(): void;
  close(): Promise<void>;
}

/** What `useEchoStream` needs from a `Talksign` client. */
export interface EchoClientLike {
  echo: { stream(opts?: EchoStreamOptionsLike): EchoStreamLike };
}

export interface EchoStreamOptionsLike {
  avatar?: string;
  language?: string;
  maxChars?: number;
  idleFlushMs?: number;
  prefetch?: number;
  request?: Record<string, unknown>;
}
