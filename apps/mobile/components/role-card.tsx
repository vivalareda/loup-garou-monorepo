import { getRoleDescription, type Role } from '@repo/types';
import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  CARD_COLORS,
  CardBackArt,
  CardFrontArt,
} from '@/components/role-card-art';
import { RoleIcon } from '@/components/role-icons';
import { ROLES } from '@/lib/game-labels';
import { palette } from '@/lib/palette';

/**
 * The player's secret role card: a moonlit forest on its back, the role's
 * icon and rules on its face. A tap flips it for a few seconds, then it
 * turns back by itself so the role never stays on screen.
 */

const SHOW_FOR_MS = 3000;
const FLIP_SPRING = { damping: 20, stiffness: 170, mass: 1 };
const PRESS_TIMING = { duration: 180, easing: Easing.bezier(0.23, 1, 0.32, 1) };
const TITLE_FONT = 'BebasNeue_400Regular';

function CardFront({
  role,
  loverPartnerName,
  width,
}: {
  role: Role;
  loverPartnerName: string | null;
  width: number;
}) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={StyleSheet.absoluteFill}>
        <CardFrontArt />
      </View>
      {/* Inset past the top and bottom ornaments */}
      <View style={[styles.frontContent, { paddingVertical: width * 0.2 }]}>
        <RoleIcon name={role} size={width * 0.46} />
        <Text style={styles.roleName}>{ROLES[role].label}</Text>
        <Text style={styles.description}>{getRoleDescription(role)}</Text>
        {loverPartnerName && (
          <View style={styles.lover}>
            <RoleIcon name="LOVER" size={22} />
            <Text style={styles.loverText}>Vous aimez {loverPartnerName}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

export function RoleCard({
  role,
  loverPartnerName,
}: {
  role: Role;
  loverPartnerName: string | null;
}) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const flip = useSharedValue(0);
  const press = useSharedValue(1);
  // 1 when the card turns face up, draining to 0 as it turns back
  const remaining = useSharedValue(0);
  const [isShown, setIsShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Leaves room for the vote button under the card on a short phone
  const cardWidth = Math.min(width * 0.81, height * 0.42, 352);
  const cardHeight = cardWidth * 1.5;

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    },
    []
  );

  const turn = (to: 0 | 1) =>
    reduceMotion
      ? withTiming(to, { duration: 200, easing: Easing.out(Easing.quad) })
      : withSpring(to, FLIP_SPRING);

  const reveal = () => {
    if (isShown) {
      return;
    }

    setIsShown(true);
    flip.set(turn(1));
    remaining.set(1);
    remaining.set(
      withTiming(0, { duration: SHOW_FOR_MS, easing: Easing.linear })
    );
    timer.current = setTimeout(() => {
      flip.set(turn(0));
      setIsShown(false);
    }, SHOW_FOR_MS);
  };

  // The faces swap at the halfway point, so each one only ever shows its front
  const backStyle = useAnimatedStyle(() => ({
    opacity: flip.value < 0.5 ? 1 : 0,
    transform: reduceMotion
      ? []
      : [
          { perspective: 1200 },
          { rotateY: `${interpolate(flip.value, [0, 1], [0, 180])}deg` },
        ],
  }));

  const frontStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? flip.value : flip.value >= 0.5 ? 1 : 0,
    transform: reduceMotion
      ? []
      : [
          { perspective: 1200 },
          { rotateY: `${interpolate(flip.value, [0, 1], [180, 360])}deg` },
        ],
  }));

  const countdownStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: remaining.value }],
  }));

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: press.value }],
  }));

  return (
    <View style={styles.root}>
      <Pressable
        accessibilityHint="Montre votre rôle quelques secondes"
        accessibilityLabel="Votre carte de rôle"
        accessibilityRole="button"
        onPress={reveal}
        onPressIn={() => {
          press.set(withTiming(0.96, PRESS_TIMING));
        }}
        onPressOut={() => {
          press.set(withTiming(1, PRESS_TIMING));
        }}
      >
        <Animated.View
          style={[{ width: cardWidth, height: cardHeight }, pressStyle]}
        >
          <Animated.View
            style={[StyleSheet.absoluteFill, styles.face, backStyle]}
          >
            <CardBackArt />
          </Animated.View>
          <Animated.View
            style={[StyleSheet.absoluteFill, styles.face, frontStyle]}
          >
            <CardFront
              loverPartnerName={loverPartnerName}
              role={role}
              width={cardWidth}
            />
          </Animated.View>
        </Animated.View>
      </Pressable>

      {/* One slot under the card, so nothing shifts: the hint while the
          card is face down, a draining bar until it turns back */}
      <View style={styles.below}>
        {isShown ? (
          <View
            accessibilityLabel="La carte se retourne bientôt"
            style={styles.countdownTrack}
          >
            <Animated.View style={[styles.countdownFill, countdownStyle]} />
          </View>
        ) : (
          <Text style={styles.hint}>Touchez la carte</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', gap: 28 },
  face: { backfaceVisibility: 'hidden' },
  frontContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 14,
  },
  roleName: {
    fontFamily: TITLE_FONT,
    fontSize: 52,
    lineHeight: 54,
    letterSpacing: 2,
    color: CARD_COLORS.cream,
    textAlign: 'center',
  },
  description: {
    fontSize: 15,
    lineHeight: 22,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
  lover: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  loverText: { fontSize: 15, fontWeight: '600', color: palette.rose.DEFAULT },
  hint: {
    fontFamily: TITLE_FONT,
    fontSize: 20,
    letterSpacing: 2.5,
    color: CARD_COLORS.cream,
  },
  below: { height: 24, justifyContent: 'center' },
  countdownTrack: {
    width: 120,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(193, 187, 217, 0.25)',
  },
  countdownFill: {
    flex: 1,
    backgroundColor: CARD_COLORS.cream,
    transformOrigin: 'left',
  },
});
