# Loup-Garou (Werewolf Game)

A real-time multiplayer implementation of the classic social deduction game "Werewolf" (Loup-Garou) built with TypeScript, React Native, and WebSockets.

## About

Loup-Garou is a digital adaptation of the popular party game where players are secretly assigned roles as either villagers or werewolves. The game consists of day and night phases where players must use deduction, strategy, and social skills to identify and eliminate the opposing team.

**Game Features:**
- Real-time multiplayer gameplay via WebSockets
- Multiple character roles (Villager, Werewolf, Seer, Hunter, Cupid, Witch), and optional ones the creator turns on (Ancien, Salvateur, Bouc émissaire, Idiot du village)
- Audio-guided game segments
- Interactive role assignments and special actions
- Cross-platform mobile support

## Project Structure

This is a **Turborepo monorepo** containing three main applications:

```
loup-garou/
├── apps/
│   ├── mobile/          # React Native mobile app (Expo)
│   ├── server/          # Node.js backend (raw WebSockets via `ws`)
│   └── dashboard/       # React web dashboard for testing
├── packages/
│   ├── types/           # Shared TypeScript types + wire protocol
│   └── realtime/        # Typed WebSocket client used by every app
└── turbo.json          # Turborepo configuration
```

### Applications

- **Mobile App** (`apps/mobile/`) - React Native mobile client for players
- **Server** (`apps/server/`) - Node.js backend handling game logic and WebSocket connections
- **Dashboard** (`apps/dashboard/`) - Web-based testing interface with mock players for development

## Tech Stack

- **TypeScript** - Type safety across the entire stack
- **React Native + Expo** - Cross-platform mobile development
- **WebSockets** - Real-time bidirectional communication (JSON frames, `ws` on the server)
- **Node.js** - Backend server runtime
- **Zustand** - State management
- **TailwindCSS** - Utility-first styling
- **Turborepo** - Monorepo build system and task runner

## Getting Started

### Prerequisites
- Node.js 22.13+ (24.3+, 26+)
- pnpm package manager
- On each phone, an Expo Go that supports SDK 58, or a development build

### Installation

```bash
# Install dependencies
pnpm install
```

### Development

```bash
# Start all applications in development mode
pnpm dev

# Or start individual applications:
pnpm dev:server    # Backend server
pnpm dev:mobile    # Mobile app (Expo)
pnpm --filter dashboard dev # Testing dashboard, and the narrator on Linux
```

### Playing a game

1. Run `pnpm dev` and select `mobile` with the arrow keys to see Expo's QR
   code. The phones must be on the same Wi-Fi as this machine, and its
   firewall must let them reach ports 3000 (game server) and 8081 (Expo).
2. Open the dashboard (<http://localhost:5173>) on the machine with the
   speakers and click **Play narration here**. On macOS and Windows the server
   plays the narration itself; there, only do this with `NARRATOR=dashboard`.
3. Scan Expo's QR code with every phone. The first player taps **Créer une
   partie** and becomes the host; the others join with the code. Once everyone
   is in (4 to 32 players), the host taps **Lancer la partie**. If the creator
   entered a number of players, the game starts by itself once they are all
   connected. Either way it waits for a narrator, unless the host taps
   **Lancer sans narrateur**. Under **Options de la partie**, the creator may
   also choose the number of werewolves, play without a captain, limit the
   debate and the werewolves' vote, and turn off the buzz at each turn.
4. To play again, everyone taps **Quitter la partie** and one player creates
   a new game. The narrator does not follow: on the TV, press Back twice and
   enter the new code. Or keep the same room: once everyone has quit, join
   again with the same code, which keeps its options and its narrator.
5. Short on players? In the dashboard, check **Mock players play by
   themselves** and use **Batch Add Players** to fill the remaining seats.

### Environment Setup

Everything runs without any `.env` in development. Each app's `.env.example`
documents what can be set: timers (server), another game
server such as the Worker (mobile, dashboard).

## Available Scripts

- `pnpm dev` - Start all applications in development mode
- `pnpm build` - Build all applications for production
- `pnpm check-types` - TypeScript type checking across all apps
- `pnpm lint` - Lint all applications
- `pnpm -s room-log <room code>` - What happened in a room's last game on the deployed server, secrets included (owner only, see [What happened in a game?](#what-happened-in-a-game))
- `pnpm clean` - Clean build outputs and node_modules

## What happened in a game?

When a game did something odd, give an AI the room's code and ask it to run
this, from this folder, and to explain what happened:

```bash
pnpm -s room-log K7MQ3XPD           # the last game, or the one being played
pnpm -s room-log K7MQ3XPD --list    # every game played in that room
pnpm -s room-log K7MQ3XPD --game 2  # one of them
```

It prints everything that players did, were asked or were refused, and what the
game decided without telling anyone: the roles, who voted for whom, every death
and its cause, every attack that killed nobody and why. It works during a game,
and for 30 days after. Reading it needs a private key; setting that up is in
[the worker's README](apps/worker/README.md#room-logs).

## Game Development

The dashboard (`apps/dashboard/`) provides a testing environment where you can:
- Create multiple mock players with individual socket connections
- Batch add players for testing
- Monitor game state and player interactions
- Test role assignments and special actions

This makes it easy to develop and test multiplayer game features without needing multiple physical devices.
