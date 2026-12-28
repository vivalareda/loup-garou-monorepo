import { getRoleDescription, isGamePlayer } from '@repo/types';
import { clsx } from 'clsx';
import { type ReactNode, useEffect } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Pressable,
  Text,
  View,
} from 'react-native';
import { Avatar, Backdrop, Banner, Button, Eyebrow } from '@/components/ui';
import { VillageNews } from '@/components/village-news';
import { useCardFlip } from '@/hooks/use-card-flip';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { ROLES } from '@/lib/game-labels';
import { palette } from '@/lib/palette';
import { socket } from '@/utils/sockets';

const { width, height } = Dimensions.get('window');

// The news and the vote button must fit under the card on a short phone
const CARD_WIDTH = Math.min(width * 0.72, height * 0.36);
const CARD_HEIGHT = CARD_WIDTH * 1.35;

/**
 * One side of the flipping card. NativeWind ignores a className on
 * Animated.View, so that one only moves and the View in it has the looks.
 */
function CardFace({
  children,
  className,
  opacity,
  rotateY,
}: {
  children: ReactNode;
  className: string;
  opacity: Animated.AnimatedInterpolation<number>;
  rotateY: Animated.AnimatedInterpolation<string>;
}) {
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        transform: [{ rotateY }],
        opacity,
        backfaceVisibility: 'hidden',
      }}
    >
      <View
        className={clsx(
          'flex-1 items-center justify-center overflow-hidden rounded-[28px] border',
          className
        )}
      >
        {children}
      </View>
    </Animated.View>
  );
}

export default function GameInterface() {
  const { player, isAlive } = usePlayerStore();

  const { countdown, actionError, setActionError, loverPartnerName, news } =
    useGameStore();

  const { isRevealed, flipCard, animations } = useCardFlip();

  // Socket listeners (game events + store listeners) are mounted once in
  // app/(game)/_layout.tsx so they outlive this screen; refresh the roster
  // when the interface appears
  useEffect(() => {
    socket.emit('lobby:get-players-list');
  }, []);

  useEffect(() => {
    if (!actionError) {
      return;
    }

    const timer = setTimeout(() => setActionError(null), 6000);

    return () => clearTimeout(timer);
  }, [actionError, setActionError]);

  const isDiscussionActive = countdown?.phase === 'DAY-DISCUSSION';

  if (!player) {
    return (
      <Backdrop>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={palette.moon.DEFAULT} />
        </View>
      </Backdrop>
    );
  }

  if (!isGamePlayer(player)) {
    return null;
  }

  const role = ROLES[player.role];

  return (
    <Backdrop>
      <View className="flex-1 px-6">
        <View className="flex-row items-center gap-3 pt-2">
          <Avatar dead={!isAlive} name={player.name} size={40} />
          <View>
            <Eyebrow>Joueur</Eyebrow>
            <Text className="text-lg font-bold text-moon-100">
              {player.name}
            </Text>
          </View>
        </View>

        {/* The secret role card: face down until tapped, then flips back */}
        <View className="flex-1 items-center justify-center">
          <Pressable
            accessibilityHint="Montre votre rôle quelques secondes"
            accessibilityLabel="Votre carte de rôle"
            accessibilityRole="button"
            disabled={isRevealed}
            onPress={flipCard}
            style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}
          >
            <CardFace
              className="border-moon/30 bg-ink-800"
              opacity={animations.frontOpacity}
              rotateY={animations.frontInterpolate}
            >
              <View className="h-28 w-28 rounded-full bg-moon/90" />
              <Text className="mt-8 text-xl font-bold text-moon-100">
                Votre rôle
              </Text>
              <Text className="mt-2 px-8 text-center text-sm text-ink-300">
                Cachez l'écran, puis touchez la carte pour la retourner
              </Text>
            </CardFace>

            <CardFace
              className="border-moon bg-ink-900 p-6"
              opacity={animations.backOpacity}
              rotateY={animations.backInterpolate}
            >
              <Text className="text-7xl">{role.emblem}</Text>
              <Text className="mt-4 text-3xl font-bold text-moon">
                {role.label}
              </Text>
              <View className="my-4 h-px w-16 bg-moon/40" />
              <Text className="text-center text-base leading-6 text-ink-200">
                {getRoleDescription(player.role)}
              </Text>
              {loverPartnerName && (
                <Text className="mt-4 text-center text-base text-rose">
                  💘 Vous aimez {loverPartnerName}
                </Text>
              )}
            </CardFace>
          </Pressable>
        </View>

        {/* The last news, and what the player can act on */}
        <View className="gap-3 pb-4">
          {actionError && <Banner tone="error">{actionError}</Banner>}
          {news && <VillageNews news={news} />}
          {isAlive && isDiscussionActive && (
            <Button
              label="Passer au vote"
              onPress={() => socket.emit('day:start-vote')}
            />
          )}
          {isAlive && !isDiscussionActive && (
            <Text className="text-center text-sm text-ink-400">
              Posez votre téléphone, il vibrera quand ce sera à vous.
            </Text>
          )}
        </View>
      </View>
    </Backdrop>
  );
}
