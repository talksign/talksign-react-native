import * as React from 'react';
import type { EchoClientLike, EchoStreamLike, EchoStreamOptionsLike } from './types';

export interface UseEchoStreamResult {
  /** Pass to `<EchoPlayer stream={...} />`. Null until the client is ready. */
  stream: EchoStreamLike | null;
  /** Adds agent / caption text (any chunk size). */
  pushText: (chunk: string) => void;
  /** Sends the pending partial sentence now. */
  flush: () => void;
  /** Stops signing now and fades back to the idle loop. */
  interrupt: () => void;
  /** Last error the stream reported (a failed sentence), if any. */
  error: unknown;
}

/**
 * Opens an Echo 2.0 live stream for as long as the component is mounted
 * (a new one when `client`, `avatar` or `language` change).
 *
 * ```tsx
 * const echo = useEchoStream(client, { avatar: 'arthur', language: 'asl' });
 * echo.pushText('Hello! How can I help?');
 * return <EchoPlayer stream={echo.stream} />;
 * ```
 */
export function useEchoStream(
  client: EchoClientLike | null | undefined,
  options: EchoStreamOptionsLike = {},
): UseEchoStreamResult {
  const { avatar, language } = options;
  const optsRef = React.useRef(options);
  optsRef.current = options;
  const [stream, setStream] = React.useState<EchoStreamLike | null>(null);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (!client) return;
    const s = client.echo.stream({ ...optsRef.current, avatar, language });
    const off = s.on('error', (e: { error: unknown }) => setError(e.error));
    setStream(s);
    return () => {
      off();
      s.interrupt();
      void s.close().catch(() => undefined);
      setStream((cur) => (cur === s ? null : cur));
    };
  }, [client, avatar, language]);

  const pushText = React.useCallback((chunk: string) => stream?.pushText(chunk), [stream]);
  const flush = React.useCallback(() => stream?.flush(), [stream]);
  const interrupt = React.useCallback(() => stream?.interrupt(), [stream]);
  return { stream, pushText, flush, interrupt, error };
}
