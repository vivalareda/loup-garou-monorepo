# Loup-Garou Game Documentation

## Overview

This is a real-time multiplayer implementation of the classic Werewolf (Loup-Garou) party game. The project consists of three main components:

- **Server** (`apps/server`): Node.js game engine speaking JSON over raw WebSockets for real-time communication
- **Worker** (`apps/worker`): the same game engine on Cloudflare Workers, one Durable Object per room code, serving the dashboard from the same origin
- **Mobile App** (`apps/mobile`): React Native/Expo mobile client for players  
- **Dashboard** (`apps/dashboard`): React web dashboard for testing and debugging with mock players

## Game Flow Architecture

### Core Components

#### 1. Segments Manager (`apps/server/src/segments/segments-manager.ts`)
The heart of the game flow. Manages the sequential execution of game phases (segments).

**Key Responsibilities:**
- Orchestrates the game phases in order
- Plays audio files for each segment
- Triggers segment actions via GameActions
- Handles segment progression and looping

**Flow:**
```
Start Game → Play Segment Audio → Execute Segment Action → Wait for Completion → Next Segment
```

#### 2. Game Actions (`apps/server/src/core/game-actions.ts`)
Executes specific actions for each game segment and manages player interactions.

#### 3. Game Class (`apps/server/src/core/game.ts`)
Central game state management including players, roles, teams, and game mechanics.

#### 4. Game Record (`apps/server/src/core/game-record.ts`)
What happened in a room's games, one line per event, to explain a game
afterwards: every event in and out (`WebSocketHost` reports them), and a note
(`game.record.note(...)`) wherever the game decides something nobody is told.
Add a note with every new rule of that kind. Only the Worker keeps it;
`pnpm -s room-log <code>` prints it (see [its README](apps/worker/README.md#room-logs)).

## Segment Architecture Patterns

### Established Architecture Pattern

The current segment system follows a specific pattern that should be maintained for consistency:

#### **Pattern 1: Simple Action Segments (Cupid)**
For segments that only require triggering an action without tracking completion:
```typescript
// segments-manager.ts
case SEGMENT_TYPE.CUPID:
  this.gameActions.cupidAction(); // Just triggers the action
  break;
```

#### **Pattern 2: Event-Driven Completion Segments (Werewolf, Lovers)**
For segments that require player interaction and completion tracking:

**Step 1 - Segment Trigger** (`segments-manager.ts`):
```typescript
case SEGMENT_TYPE.WEREWOLF:
  this.gameActions.werewolfAction(); // Triggers player prompts
  break;
```

**Step 2 - Event Handling** (`events.ts`):
```typescript
socket.on('werewolf:player-voted', (targetPlayer: string) => {
  this.game.handleWerewolfVote(socket.id, targetPlayer);
  if (this.game.hasAllWerewolvesVoted()) {
    this.segmentsManager.finishSegment(); // Direct completion check
  }
});
```

**Step 3 - Game State Management** (`game.ts`):
```typescript
handleWerewolfVote(socketId: string, targetPlayer: string) {
  // Update game state
}

hasAllWerewolvesVoted(): boolean {
  // Check completion condition
}
```

**Step 4 - Action Processing** (`game-actions.ts`):
```typescript
handleWerewolfVote(socketId: string, targetPlayer: string) {
  this.game.handleWerewolfVote(socketId, targetPlayer);
  this.broadcastWerewolfVotes(); // Handle side effects
}
```

### **❌ Anti-Pattern to Avoid**
Do NOT return boolean completion status from GameActions:
```typescript
// DON'T DO THIS
if (gameActions.handleWerewolfVote(socketId, targetPlayer)) {
  segmentsManager.finishSegment();
}
```

### **✅ Preferred Pattern**
Keep completion logic in events.ts for clear separation:
```typescript
// DO THIS
gameActions.handleWerewolfVote(socketId, targetPlayer);
if (game.hasAllWerewolvesVoted()) {
  segmentsManager.finishSegment();
}
```

### **Segment Responsibilities**

- **SegmentsManager**: Orchestration, audio, segment progression
- **GameActions**: Player notifications, action processing, broadcasting
- **Game**: State management, validation, completion conditions  
- **Events**: Socket handling, completion detection, segment finishing

## Game Segments

The game follows a structured sequence of segments that repeat each night/day cycle:

### Night Segments (First Night Only)
1. **CUPID** - Cupid selects two players to become lovers
2. **LOVERS** - Selected lovers are notified of their bond

### Night Segments (Every Night)
3. **SEER** - Seer investigates a player's role
4. **GUARD** - The guard, when one was dealt, protects a player from the werewolves
5. **WEREWOLF** - Werewolves agree on a victim
6. **WITCH-HEAL**, **WITCH-POISON** - Witch can use each potion once
7. **HUNTER** - A hunter doomed in the night takes his last shot

### Day Segments
8. **DAY** - The deaths are announced, the cards of the dead turn over on the TV, then the vote opens by itself

## Socket Events

### Server to Client Events

#### Lobby Events
- **`lobby:player-data`** `(player: Player)` - Sends player's own data after joining
- **`lobby:player-left`** `(playerName: string)` - Notifies when a player leaves  
- **`lobby:update-players-list`** `(player: PlayerListItem)` - Adds new player to client's list
- **`lobby:players-list`** `(playersList: LobbyPlayer[], hostSocketId: string | null, settings: LobbySettings, hasNarrator?: boolean)` - Sends the complete players list (once the game started, its living players), the host, the creator's settings, and whether a narrator is connected
- **`lobby:villagers-list`** `(villagers: string[])` - Sends list of villagers for voting

#### Game Events  
- **`player:role-assigned`** `(role: Role)` - Assigns role to player at game start
- **`game:countdown`** `(phase: CountdownPhase, remainingMs: number | null)` - The day's debate or a segment starts waiting; `null` when it has no time limit

#### Village News
What every phone is told, living or dead, until the next night. It only shows what the day changes (a tied vote, a pardon, lost powers, who may vote) and, to the dead, what killed them: the players tell the table the rest. A reconnecting player gets it back in `game:snapshot` (`news`).
- **`night:deaths-announced`** `(deaths: DeathInfo[])` - Who died in the night (empty: nobody), once the narrator has said it. Without the cause, which only the dead player's own phone gets
- **`day:deaths-announced`** `(deaths: DeathInfo[])` - Who died during the day so far: the vote, then the deaths that follow from it. Who voted for whom only goes to the narrator (`narrator:votes`)
- **`day:idiot-pardoned`** `(playerName: string)` - The village condemned its idiot, who lives on without a vote
- **`day:night-waits-for`** `(playerNames: string[])` - The day is told: night falls once each of these living players is ready (see [The End of the Day](#the-end-of-the-day)). Sent again when they change; `nightWaitsFor` in `game:snapshot`

#### Cupid Events
- **`cupid:pick-required`** `()` - Prompts Cupid to select lovers

#### Guard Events
- **`guard:pick-required`** `(targets: PlayerListItem[])` - Prompts the guard to protect one of the players, sent again when these change

#### Werewolf Events  
- **`werewolf:pick-required`** `()` - Prompts werewolves to vote for victim
- **`werewolf:current-votes`** `(votes: WerewolvesVoteState, voters?: WerewolvesVoters)` - Tells the living werewolves, and nobody else, how many of them want each player and their names. Sent again when a vote changes, and when anyone leaves or reconnects during their turn. The vote of a werewolf who is away does not count and is left out

#### Alert Events
- **`alert:player-is-lover`** `(loverName: string)` - Notifies player they are a lover
- **`alert:lovers-can-close-alert`** `()` - Allows lover to close the alert notification

#### Captain Events
- **`day:vote-tie`** `(tiedPlayerNames: string[], captainName?: string)` - The day vote ended in a tie, which the captain settles; without a captain, nobody dies
- **`captain:badge-changed`** `(isCaptain: boolean)` - Tells one player that they are the captain, or no longer
- **`captain:pick-required`** `(targets: PlayerListItem[])` - Prompts the captain to eliminate one of the tied players

#### Ancien Events
- **`elder:powers-lost`** `(elderName: string)` - The villagers lost their powers for good, `elderName` being the Ancien their own side killed
- **`elder:spare-life-lost`** `()` - Tells the Ancien, and nobody else, that they survived the werewolves' attack and won't survive the next one. Older apps ignore it

#### Scapegoat Events
- **`day:scapegoat-pays`** `(tiedPlayerNames: string[], scapegoatName: string)` - The day vote ended in a tie, and the living scapegoat dies for it
- **`scapegoat:pick-required`** `(targets: PlayerListItem[])` - Prompts the scapegoat to choose who may vote the next day
- **`day:vote-limited`** `(limit: VoteLimit)` - Who may vote, today or tomorrow, among the living; sent again when one of them dies

### Client to Server Events

#### Day Events
- **`day:ready-for-night`** `()` - This player has talked enough about the day; ignored unless the night waits for them

#### Lobby Events
- **`lobby:get-players-list`** `()` - Requests current players list
- **`player:join`** `(playerName: string, settings?: LobbySettings | null, abilities?: ClientAbilities)` - Player joins the waiting room; the first one in may set the game's options (see [Lobby Settings](#lobby-settings))
- **`lobby:start-game`** `(options?: { withoutNarrator?: boolean })` - The host starts the game; refused with no narrator connected unless `withoutNarrator` is set
- **`lobby:leave`** `()` - Gives up the lobby seat (a mere disconnect keeps it for `LOBBY_GRACE_MS`)

#### Cupid Events
- **`cupid:lovers-pick`** `(selectedPlayers: string[])` - Cupid submits lover selection

#### Seer Events
- **`seer:picked-player`** `(targetSid: string)` - Seer looks at a player's role
- **`seer:closed-vision`** `()` - Seer has read the vision. The night waits for it, for at most `SEER_VISION_MS` (10 seconds)

#### Guard Events
- **`guard:picked-player`** `(targetSid: string)` - The guard protects a player for the night

#### Werewolf Events
- **`werewolf:player-voted`** `(targetPlayer: string)` - Werewolf votes for victim, replacing their previous vote
- **`werewolf:player-update-vote`** `(targetPlayer: string, oldVote: string)` - Werewolf changes their vote

#### Alert Events  
- **`alert:lover-closed-alert`** `()` - Lover confirms they've seen the alert

#### Captain Events
- **`captain:picked-player`** `(targetSid: string)` - The captain eliminates one of the tied players

#### Scapegoat Events
- **`scapegoat:picked-voters`** `(voterSids: string[])` - The scapegoat names everyone who may vote the next day

## Roles & Game Mechanics

### Available Roles

#### Villager Team
- **VILLAGER** - Basic villager with no special abilities
- **SEER** - Can investigate one player's role each night
- **HUNTER** - Can eliminate another player upon death  
- **CUPID** - Selects two lovers, other than themself, on the first night
- **WITCH** - Has healing and poison potions (one-time use each)
- **ELDER** (Ancien, optional) - Survives the first werewolf attack; see [Ancien](#ancien)
- **GUARD** (Salvateur, optional) - Protects one player from the werewolves each night
- **SCAPEGOAT** (optional) - Dies instead of the tied players, then chooses who votes the next day
- **VILLAGE_IDIOT** (optional) - Survives being voted out, once revealed, but no longer votes

#### Werewolf Team  
- **WEREWOLF** - Eliminates villagers each night

### Role Distribution Logic
Based on player count (`apps/server/src/core/role-assignment.ts`), from 4 to
32 players:

- **Werewolves**: the number the lobby's creator chose (capped by `maxWerewolfCount`), else 1 per 3 players, rounded down
- **Always**: 1 Cupid, 1 Witch, 1 Hunter
- **5+ players**: 1 Seer
- **Optional roles** the creator turned on: one of each, as long as seats are left (`optionalRoleSeats`); chance picks which when there are too few
- The remaining players are Villagers

### Optional Roles
Roles the creator may turn on, listed in `OPTIONAL_ROLES` (`packages/types/src/role.ts`). An entry there, with the role in `roles`, its description and its label (`apps/mobile/lib/game-labels.ts`), is enough for its switch to appear in the options, for the waiting room to name it, and for it to be dealt. What the role does is up to the server's segments. The type checker lists the other places that need it: its icon, its animation, the dashboard's badge, and the line the narrator says over its card (`ALONE` in `apps/server/src/server/death-story.ts`). On the TV, its card also needs a face: `apps/tv/web/card-face-<role>.jpg` (440 × 660), named in `FACES` (`apps/tv/src/effects/reveal.js`).

#### Village Idiot (`VILLAGE_IDIOT`)
1. When the village condemns them, by its vote or by the captain's choice after
   a tie, the narrator turns their card over and they live on: nobody dies, and
   night falls. The phones say it only after him (`day:idiot-pardoned`, then
   `pardonedIdiotName` in `game:snapshot`)
2. From then on they neither vote nor can be voted for
   (`Player.canVoteByDay`), and the vote doesn't wait for them
3. If they were the captain, another one is drawn at once, and they are never
   captain again
4. Everything else kills them like anyone else. If they had been pardoned, the
   narrator has another line for their card, which everyone knows already
5. They count as a living villager for the victory conditions. When only
   werewolves are left with a pardoned one, however many they are, they have
   nobody to vote for but each other (`Game.isVotePointless`): the day ends
   without a debate or a vote, and they eat the idiot the next night. A werewolf
   in love with the idiot still needs the others gone, so then the vote stays.
   When a departure leaves only them, the debate, the vote or the captain's
   choice under way ends at once, and nobody is executed

### Lobby Settings
The creator's options (`LobbySettings`), all optional. The server checks them, and a missing one has its default:

| Setting | Default | |
|---------|---------|---|
| `expectedPlayers` | none | The game starts by itself once this many are connected |
| `werewolfCount` | 1 per 3 players | Capped by `maxWerewolfCount` |
| `hasCaptain` | `true` | A captain settles tied votes |
| `debateSeconds` | none | Time to talk before the vote opens. Without it, the vote opens as soon as the narrator calls it |
| `werewolfSeconds` | none | Without an agreement by then, the most voted victim dies (nobody on a tie) |
| `buzzOnTurn` | `true` | Phones buzz as soon as their player has something to answer |
| `waitBeforeNight` | `true` | After the vote, night falls once every living player is ready (see [The End of the Day](#the-end-of-the-day)) |
| `optionalRoles` | none | Those of `OPTIONAL_ROLES` to deal |

The two time limits are kept between 30 seconds and an hour. The day vote has no time limit: it closes once every connected living player has voted.

### Special Mechanics

#### The End of the Day
Once the vote and everything that follows from it is told, whether or not
someone died, the village keeps talking for as long as it likes. Night falls when
every living player has tapped "Aller dormir" on their phone. There is no time
limit; the phones show who is still awaited. As for the vote, nobody waits for a
player whose phone is disconnected, until it comes back. A vote that ends the
game waits for nobody. With `waitBeforeNight` off, night falls right away.

#### Lovers System
1. Cupid selects two players on the first night
2. If one lover dies, the other dies immediately  
3. A werewolf and a villager in love win together, against everyone else

#### Guard (Salvateur)
An optional role (`GUARD`).

1. Each night, after the Seer and before the werewolves, the guard protects one
   living player, themself included, but not the one they protected the night
   before. A night without a choice protects nobody and lifts that restriction
2. When the werewolves choose the protected player, nobody dies of them. The
   protection stops neither poison, nor the hunter's shot, nor grief
3. Nobody is told, not even the guard. The Witch hears of no victim, so she keeps
   her healing potion
4. When they die alone, the narrator turns their card over with its own line
   (`reveal/guard`). The card is `apps/tv/web/card-face-guard.jpg`

#### Captain
A title on top of the secret role, on unless the lobby's creator turns it off
(`LobbySettings.hasCaptain`).

1. The server draws the captain among the living players whose app supports it
   (`canBeCaptain`, sent with `player:join`). Nobody is told but the captain,
   by a star on their role card
2. Their vote counts once, like the others'. When the day vote ends in a tie,
   everyone is told who the captain is, and the captain chooses which of the
   tied players is eliminated. There is no time limit
3. A tied captain is spared: the only other tied player is eliminated at once,
   or the captain chooses among the others
4. When the captain leaves the game before choosing, nobody dies
5. When the captain dies, another is drawn once every death that follows from it
   is settled
6. Without a captain (setting off, or no app that supports it), nobody dies of a
   tie

#### Ancien
1. The first time the werewolves devour them, they live, and the village isn't
   told: the dawn has one death fewer. Only the Ancien learns it, once the dawn
   is told: their phone buzzes, and a line in italics on the face of their card
   says so for the rest of the game (`elder:spare-life-lost`, `isSpareLifeLost`
   in `game:snapshot`). Nothing shows while the card is face down. An attack the
   witch heals doesn't count, and they aren't told of it
2. When the day vote (or the captain), the poison or the hunter's shot kills
   them, the villagers lose their powers for the rest of the game
   (`Game.arePowersLost`): no more turns for the seer, the Salvateur and the
   witch, no last shot for the hunter. The village idiot is no longer pardoned,
   and the scapegoat no longer pays for a tie: the captain settles it. A pardon
   or a choice of voters made before stands. The second attack, grief and
   leaving the game cost nothing
3. The narrator tells everyone (`elder/powers-are-lost`) right after the cards of
   the dead turned over, and the phones show it until the night, but never how
   the Ancien died. Poison takes effect in the night, so a hunter who dies that
   same night doesn't shoot
4. When they die alone, the narrator turns their card over with its own line
   (`reveal/elder`), true whatever killed them. The card is
   `apps/tv/web/card-face-elder.jpg`

#### Scapegoat
An optional role.

1. While they are alive, a tied day vote kills them, tied or not, and spares the
   tied players. The captain settles nothing. Everyone is told: their card turns
   over on the TV during `day/scapegoat-pays` itself, so only the cards of those
   who die with them turn over afterwards. When they die in any other way, their
   card has its own line, `reveal/scapegoat`
2. Before dying, they choose at least one living player, other than themself:
   only those may vote the next day. There is no time limit
3. When they leave the game before choosing, everyone votes the next day
4. The choice is public and lasts one day. Players without the vote still take
   part in the debate and can still be voted for. The narrator says
   that the vote is limited (`day/only-the-chosen-vote`) as the debate begins,
   or as the vote opens when there is no debate
5. When none of the chosen players is left to vote, the day ends without a debate
   or a vote, and nobody is executed
6. Two chosen players can tie: the captain settles it, even without the right to
   vote

#### Team Victory Conditions
- **Villagers**: Eliminate all werewolves
- **Werewolves**: Eliminate all villagers, special roles included. Being as many
  as them, or more, is not enough: the game is played to the end
- **Lovers**: A mixed couple are the last two alive

## Development Architecture

### Monorepo Structure
```
packages/types/          # Shared TypeScript types
├── src/
│   ├── event.ts        # Socket event definitions
│   ├── wire.ts         # WebSocket frame format and room URLs
│   ├── player.ts       # Player type definitions  
│   ├── role.ts         # Role definitions and descriptions
│   └── segment.ts      # Game segment definitions

apps/server/            # Node.js game server
├── src/core/          # Game logic
├── src/segments/      # Segment management
├── src/game-runtime.ts # Builds one game on a ConnectionHost (shared with the Worker)
└── src/server/        # HTTP + WebSocket server (websocket-host.ts, websocket-server.ts)

apps/worker/            # Cloudflare Worker: /room/<code> → GameRoom Durable Object
├── src/index.ts       # Routing (code validation, 400/426), static dashboard
├── src/game-room.ts   # One in-memory game per room (WebSocketHost + DashboardNarrator)
└── test/              # Workers-runtime tests (@cloudflare/vitest-plugin)

packages/realtime/      # Typed WebSocket client (reconnect, heartbeat, acks)

packages/narrator/      # The TV narrator: voice recordings (audio/), 3D model, lip-sync

apps/mobile/           # React Native player app  
├── app/(game)/       # Game interface screens
├── hooks/            # Game state management hooks
└── utils/           # Socket connection utilities

apps/dashboard/        # React testing dashboard
├── src/components/   # UI components
├── src/store/       # Mock player state management  
└── src/utils/      # Socket utilities for mock players
```

### Key Design Patterns

#### Event-Driven Architecture
- Socket events (JSON frames over WebSockets) drive all game interactions
- Segments manager orchestrates game flow via events
- Asynchronous event handling for real-time gameplay

#### State Management
- **Server**: Centralized game state in Game class
- **Mobile**: Zustand stores for local player state  
- **Dashboard**: Zustand stores for mock player testing

#### Type Safety
- Shared TypeScript types across all applications
- Strongly typed socket events prevent runtime errors
- Consistent data structures for players, roles, and events

## Testing & Development

### Dashboard Mock Players
The dashboard allows creating multiple mock players for testing:

- **Individual Socket Connections**: Each mock player has its own WebSocket connection
- **Real-time State Tracking**: Monitor player states, role assignments, lover status
- **Interactive Testing**: Send events, close alerts, observe game flow
- **Multi-client Simulation**: Test scenarios with multiple concurrent players

### Development Workflow
1. **Everything**: Start with `pnpm dev`
2. **Server only**: Start with `pnpm dev:server` (or `pnpm dev:worker` for the
   Workers version on http://localhost:8787, which also serves the dashboard)
3. **Mobile only**: Start with `pnpm dev:mobile`
4. **Create Mock Players**: Use dashboard to simulate multiplayer scenarios
5. **Test Game Flow**: Trigger segments and observe event handling

## Future Enhancements

### Planned Features
- **Advanced Roles**: Mayor, Little Girl, Wild Child, etc.
- **Game Variants**: Different rule sets and role combinations
- **Game Statistics**: Player performance tracking and game history

### Technical Improvements
- **Persistent Game State**: Database integration for game recovery
- **Scalability**: Multi-room support for concurrent games (done on the
  Worker, one Durable Object per room; the Node server still hosts one game)
- **Mobile Features**: Push notifications, offline mode
- **Audio Enhancements**: Custom voice packs, volume controls
- **UI/UX**: Enhanced mobile interface, accessibility features

---

*This documentation reflects the current state of the Loup-Garou implementation and will be updated as new features are added.*
