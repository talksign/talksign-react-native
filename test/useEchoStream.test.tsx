import * as React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { useEchoStream } from '../src';
import { FakeStream } from './fakes';

function fakeClient() {
  const made: { opts: unknown; stream: FakeStream }[] = [];
  return {
    made,
    echo: {
      stream: (opts?: unknown) => {
        const stream = new FakeStream();
        made.push({ opts, stream });
        return stream;
      },
    },
  };
}

describe('useEchoStream', () => {
  it('opens one stream and forwards pushText / flush / interrupt', async () => {
    const client = fakeClient();
    const { result } = await renderHook(() => useEchoStream(client, { avatar: 'arthur', language: 'asl', prefetch: 2 }));
    expect(client.made).toHaveLength(1);
    expect(client.made[0]!.opts).toEqual({ avatar: 'arthur', language: 'asl', prefetch: 2 });
    const s = client.made[0]!.stream;
    expect(result.current.stream).toBe(s);
    await act(async () => {
      result.current.pushText('Hello. ');
      result.current.flush();
      result.current.interrupt();
    });
    expect(s.pushed).toEqual(['Hello. ']);
    expect(s.flushed).toBe(1);
    expect(s.interrupted).toBe(1);
  });

  it('reopens on avatar change and closes on unmount', async () => {
    const client = fakeClient();
    const { rerender, unmount } = await renderHook(({ avatar }: { avatar: string }) => useEchoStream(client, { avatar }), {
      initialProps: { avatar: 'arthur' },
    });
    await rerender({ avatar: 'amara' });
    expect(client.made).toHaveLength(2);
    expect(client.made[0]!.stream.closed).toBe(true);
    await unmount();
    expect(client.made[1]!.stream.closed).toBe(true);
  });

  it('surfaces stream errors and waits for a client', async () => {
    const { result, rerender } = await renderHook(({ c }: { c: ReturnType<typeof fakeClient> | null }) => useEchoStream(c), {
      initialProps: { c: null as ReturnType<typeof fakeClient> | null },
    });
    expect(result.current.stream).toBeNull();
    result.current.pushText('ignored'); // no-op without a stream
    const client = fakeClient();
    await rerender({ c: client });
    const err = new Error('402');
    await act(async () => client.made[0]!.stream.emit('error', { error: err }));
    expect(result.current.error).toBe(err);
  });
});
