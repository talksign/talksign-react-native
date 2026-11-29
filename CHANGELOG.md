# Changelog

## 0.1.1 (unreleased)

- `<EchoPlayer poster>`: a still of the avatar shown from the first render; the videos are revealed on their
  first rendered frame (`onFirstFrameRender`, or shortly after `readyToPlay` on older expo-video), so no black
  or empty view while the idle clip downloads.
- `<EchoPlayer idle>`: an already-known idle clip starts loading on mount, before the stream's first event.

## 0.1.0 (2026-11-29)

- First release.
- `<EchoPlayer stream />`: plays an Echo 2.0 live stream on iOS and Android with two stacked
  `expo-video` players (preload next, 150 ms crossfade, idle loop, captions, interrupt).
- `useEchoStream(client, options)`: opens/closes an `EchoStream` with the component.
- `tokenFetch({ getToken })`: short-lived `tst_…` tokens from your server, refreshed before expiry
  and once on 401. `assertNotSecretKey()` guards against shipping an `sk-` key.
- `PlaybackController`: the platform-independent playback logic, for custom players.
