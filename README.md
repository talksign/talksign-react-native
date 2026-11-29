# Talksign for React Native

Play live **Echo 2.0** sign-language video in your React Native or Expo app, on iOS and Android.
Your app pushes text (an AI agent's reply, captions, a chat message); an avatar signs it, clip by clip,
with seamless transitions and an idle loop between sentences.

- `<EchoPlayer stream={...} />`: two stacked `expo-video` players. One plays while the other preloads the
  next clip; they swap with a ~150 ms crossfade. Idle loop between sentences, optional captions, instant interrupt.
- `useEchoStream(client)`: opens a live stream for as long as the component is mounted.
- `tokenFetch({ getToken })`: authenticates with short-lived `tst_…` tokens minted by **your** server.
  A secret `sk-` key never goes in the app.

Built on the [`talksign`](https://github.com/talksign/talksign-node) JavaScript SDK (client + `EchoStream`).

## Install

```bash
npx expo install @talksign/react-native talksign expo-video
```

Requirements: React Native 0.74+ (New Architecture or old), React 18+, `expo-video` 2+.
Bare React Native apps: install Expo modules first (`npx install-expo-modules@latest`), then the line above.

**Why expo-video?** It is the video player Expo maintains and recommends today (it replaced `expo-av`'s
`Video`), it works in Expo Go, dev builds and bare apps, and its player objects can be created and
preloaded independently of the view, which is exactly what gapless clip-to-clip playback needs.

## 1. Your server: mint a short-lived token

The app must never contain your secret key. Add one endpoint to your backend that calls
`POST /v1/tokens` with the secret key and returns the token. Tokens last 60 to 3600 seconds
(default 600), can only call `POST /v1/speech-to-sign/realtime` and `GET /v1/avatars[/{id}]`, and bill to
your account like the parent key.

```ts
// server.ts (Node / Express). TALKSIGN_API_KEY=sk-live-… lives only here.
import express from 'express';

const app = express();
app.post('/talksign-token', requireSignedInUser, async (_req, res) => {
  const r = await fetch(`${process.env.TALKSIGN_BASE_URL ?? 'https://api.talksign.co'}/v1/tokens`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.TALKSIGN_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expires_in: 600 }),
  });
  if (!r.ok) return res.status(502).json({ error: 'could not mint token' });
  const { token, expires_at } = await r.json(); // { object: 'token', token: 'tst_…', expires_at, expires_in, scopes }
  res.set('Cache-Control', 'no-store').json({ token, expires_at });
});
```

Protect the endpoint with your own sign-in (`requireSignedInUser` above), so only your users can get tokens.
Server SDKs ([Python](https://github.com/talksign/talksign-python), [Go](https://github.com/talksign/talksign-go),
[Java](https://github.com/talksign/talksign-java)) also mint tokens in one call.

## 2. The app

```tsx
import * as React from 'react';
import { Button, View } from 'react-native';
import { Talksign } from 'talksign';
import { EchoPlayer, tokenFetch, useEchoStream } from '@talksign/react-native';

async function getToken() {
  const res = await fetch('https://your-backend.example.com/talksign-token', { method: 'POST' });
  return res.json(); // { token: 'tst_…', expires_at: '…' }
}

export default function SignView() {
  const client = React.useMemo(
    () => new Talksign({ apiKey: 'tst_pending', fetch: tokenFetch({ getToken }) }),
    [],
  );
  const echo = useEchoStream(client, { avatar: 'arthur', language: 'asl' });

  return (
    <View style={{ flex: 1 }}>
      <EchoPlayer stream={echo.stream} captions="gloss" />
      <Button title="Sign" onPress={() => { echo.pushText('Hello! How can I help?'); echo.flush(); }} />
      <Button title="Stop" onPress={echo.interrupt} />
    </View>
  );
}
```

`tokenFetch` puts the current token on every request, fetches one from your server when it has none,
refreshes it 30 s before `expires_at`, shares one refresh between parallel calls, and retries a request once
with a new token if the API answers 401 (`token_expired`). It refuses an `sk-` key if your endpoint ever returns one.

Stream AI agent output as it arrives: call `echo.pushText(chunk)` for every chunk; complete sentences are sent
right away (one realtime call per sentence, the next one prefetched) and `flush()` sends the rest at the end of
the turn. `echo.interrupt()` (e.g. the user starts talking) drops everything queued and fades back to idle.

## `<EchoPlayer />` props

| Prop | Default | |
|---|---|---|
| `stream` | | The `EchoStream` to play (`useEchoStream().stream` or `client.echo.stream()`). |
| `crossfadeMs` | `150` | Crossfade between clips. |
| `captions` | `false` | `'gloss'` shows the sign word (or fingerspelled letter), `'text'` the sentence. |
| `contentFit` | `'contain'` | `'contain'`, `'cover'` or `'fill'`. |
| `background` | `'transparent'` | Colour behind the video. |
| `style` | 9:16, full width | Container style. |
| `poster` | | Still of the avatar (URL or `Image` source) shown at once; the videos stay hidden until their first frame renders. |
| `idle` | | The avatar's idle clip URL, if known (e.g. from `avatars.get`): starts loading on mount instead of after the stream's first event. |
| `onStateChange` | | `'idle'` / `'signing'`. |
| `onError` | | A clip failed to load; playback skips to the next one. |

Playback details: each word can come as in → main (from `active_start_s` to `active_end_s`) → out; the player
plays the in/out parts at `in_out_speed`. Between sentences it loops the avatar's `idle` clip (from the realtime
response, and also on avatar responses). Videos are muted (sign video has no audio).

Custom player? `PlaybackController` is the same logic with no UI: give it a `VideoDriver` (`load`, `play`, `pause`)
and forward `onEnd` / `onTime` / `onFail`.

## Errors and retries

API errors come from the `talksign` SDK: `AuthenticationError` (401), `PermissionDeniedError` (403, e.g.
`insufficient_scope`), `InsufficientBalanceError` (402), `RateLimitError` (429), `BadRequestError`, `NotFoundError`,
`APIConnectionError`, all extending `TalksignError`. 429 / 5xx / network errors are retried with exponential backoff
(honouring `Retry-After`, 2 retries by default, `maxRetries` to change). A sentence that still fails is reported as
an `error` event (`useEchoStream().error`) and the player goes on with the next sentence.

## Staging / your own proxy

```ts
new Talksign({ apiKey: 'tst_pending', baseURL: 'https://api-staging.example.com', fetch: tokenFetch({ getToken }) });
```

The default host is `https://api.talksign.co`. On the server, `TALKSIGN_BASE_URL` overrides it in every Talksign SDK.

## Example

`example/` is a minimal Expo app (`npm install && npx expo start` in that folder, with
`EXPO_PUBLIC_TOKEN_URL` pointing at your token endpoint).

## Development

```bash
npm install
npm run typecheck && npm test && npm run build
```

Tests are offline: `expo-video` is replaced by a fake (`__mocks__/expo-video.tsx`) and the stream by a fake emitter.

## License

Apache-2.0
