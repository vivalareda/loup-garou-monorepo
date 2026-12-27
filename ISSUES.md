# Known issues — deferred, to triage

Items from the 2026-08-04 functionality audit that were deliberately NOT
fixed yet. Each entry says what is wrong, what it costs, and where to
start. Items 1–3 (dead targets in werewolf lists, silent rejections, join
flow), 4–9 (lovers' victory, parity rule, Seer, countdowns, spectator death
screen, day discussion) from that audit are already fixed.

## 10. No auth on admin events + wide-open CORS

`apps/server/src/server/sockets.ts` uses `origin: '*'` with
`credentials: true`, and every `admin:*` / mock event in
`apps/server/src/server/server-events.ts` is callable by any connected
socket (`admin:start-game`, `admin:next-segment`, mock scenarios…).

- Cost: fine on a LAN; on any public deployment, anyone can start/derail
  games.
- Fix sketch: `plans/023-restrict-socket-cors.md` already covers CORS via
  a `CORS_ORIGIN` env var. Gate admin/mock handlers behind
  `NODE_ENV !== 'production'` or a shared admin token.

## 11. No runtime payload validation or rate limiting

Socket payloads are trusted to match their TypeScript types. Only
`player:join` validates its payload shape at runtime; other handlers
pass strings straight into game logic. There is no rate limiting on any
event.

- Cost: a malformed or hostile client can throw inside handlers or spam
  events; TypeScript types do not validate network input.
- Fix sketch: small runtime guards (typeof checks or zod at the socket
  boundary in `server-events.ts`), plus a per-socket event budget. Also
  add a top-level error boundary so one throwing handler cannot crash the
  process.

## 12. No clip for a lovers' victory

The two lovers can win together, but no narration was recorded for it: the
screens announce that victory in silence. `audio-manager.ts` skips it on
purpose (`playWinnerAudio`); add the clip under
`apps/dashboard/public/audio/End-game/` and play it there.
