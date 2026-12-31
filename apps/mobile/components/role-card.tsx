import {
  getRoleDescription,
  POWERS_LOST_WITH_ELDER,
  type Role,
} from '@repo/types';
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
import { CaptainBadge } from '@/components/captain-badge';
import { RoleIcon } from '@/components/role-icons';
import { ROLES } from '@/lib/game-labels';
import { palette } from '@/lib/palette';

/**
 * The player's secret role card: a moonlit forest on its back, the role's
 * icon and rules on its face. A tap flips it for a few seconds, then it
 * turns back by itself so the role never stays on screen. The captain's has a
 * star on its top edge, whichever face is up; the village idiot everyone knows
 * has their role's badge there.
 */

const SHOW_FOR_MS = 3000;
const FLIP_SPRING = { damping: 20, stiffness: 170, mass: 1 };
const PRESS_TIMING = { duration: 180, easing: Easing.bezier(0.23, 1, 0.32, 1) };

/** The card's height, and the star's size, for a width of 1. */
const CARD_RATIO = 1.5;
const BADGE_SCALE = 0.27;

/** The part of the star above the card's edge. */
const BADGE_REACH = 0.6;
const BELOW_GAP = 28;
const BELOW_HEIGHT = 24;
const TITLE_FONT = 'BebasNeue_400Regular';

function CardFront({
  role,
  loverPartnerName,
  arePowersLost,
  width,
}: {
  role: Role;
  loverPartnerName: string | null;
  arePowersLost: boolean;
  width: number;
}) {
  const descriptionSize = Math.min(15, width * 0.05);
  const isPowerLost = arePowersLost && POWERS_LOST_WITH_ELDER.includes(role);

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={StyleSheet.absoluteFill}>
        <CardFrontArt />
      </View>
      {/* Inset past the top and bottom ornaments. Everything scales with
          the card, so the longest description (the witch, with a lover)
          still fits a small phone's card */}
      <View
        style={[
          styles.frontContent,
          { paddingVertical: width * 0.16, paddingHorizontal: width * 0.08 },
        ]}
      >
        <RoleIcon name={role} size={width * 0.38} />
        <Text
          style={[
            styles.roleName,
            { fontSize: width * 0.148, lineHeight: width * 0.155 },
          ]}
        >
          {ROLES[role].label}
        </Text>
        <Text
          style={[
            styles.description,
            { fontSize: descriptionSize, lineHeight: descriptionSize * 1.45 },
          ]}
        >
          {isPowerLost
            ? 'Vous avez perdu votre pouvoir à la mort de l’Ancien. Aidez le village à éliminer les loups-garous.'
            : getRoleDescription(role)}
        </Text>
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
  isCaptain,
  arePowersLost,
  isPardonedIdiot,
  availableHeight = Number.POSITIVE_INFINITY,
}: {
  role: Role;
  loverPartnerName: string | null;
  isCaptain: boolean;
  arePowersLost: boolean;
  /** The village pardoned them: their role is no secret any more. */
  isPardonedIdiot: boolean;
  /** What the rest of the screen leaves to the card and the hint under it. */
  availableHeight?: number;
}) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const flip = useSharedValue(0);
  const press = useSharedValue(1);
  // 1 when the card turns face up, draining to 0 as it turns back
  const remaining = useSharedValue(0);
  const [isShown, setIsShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hasBadge = isCaptain || isPardonedIdiot;
  // As big as the screen allows. The captain's star reaches above the card,
  // which is centered: it takes its height below as well
  const starReach = hasBadge ? 2 * BADGE_SCALE * BADGE_REACH : 0;

  const cardWidth = Math.min(
    width * 0.81,
    height * 0.42,
    352,
    Math.max(0, availableHeight - BELOW_GAP - BELOW_HEIGHT) /
      (CARD_RATIO + starReach)
  );

  const cardHeight = cardWidth * CARD_RATIO;
  const badgeSize = cardWidth * BADGE_SCALE;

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
    // Without the turn, the faces cross-fade instead
    opacity: reduceMotion ? 1 - flip.value : flip.value < 0.5 ? 1 : 0,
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
        accessibilityLabel={
          isPardonedIdiot
            ? 'Votre carte de rôle. Le village sait que vous êtes son idiot'
            : isCaptain
              ? 'Votre carte de rôle. Vous êtes le capitaine'
              : 'Votre carte de rôle'
        }
        accessibilityRole="button"
        onPress={reveal}
        onPressIn={() => {
          // A face-up card ignores taps, so it doesn't give under them either
          if (!isShown) {
            press.set(withTiming(0.96, PRESS_TIMING));
          }
        }}
        onPressOut={() => {
          press.set(withTiming(1, PRESS_TIMING));
        }}
      >
        <Animated.View
          style={[{ width: cardWidth, height: cardHeight }, pressStyle]}
        >
          {/* The faces turn in a box of their own: iOS would otherwise swing
              half of the card in front of the captain's star */}
          <View collapsable={false} style={StyleSheet.absoluteFill}>
            {/* A screen reader only reaches the face that is showing, so it
              can't read the role out while the card is face down */}
            <Animated.View
              accessibilityElementsHidden={isShown}
              importantForAccessibility={
                isShown ? 'no-hide-descendants' : 'auto'
              }
              style={[StyleSheet.absoluteFill, styles.face, backStyle]}
            >
              <CardBackArt />
            </Animated.View>
            <Animated.View
              accessibilityElementsHidden={!isShown}
              importantForAccessibility={
                isShown ? 'auto' : 'no-hide-descendants'
              }
              style={[StyleSheet.absoluteFill, styles.face, frontStyle]}
            >
              <CardFront
                // A pardoned idiot has already used theirs
                arePowersLost={arePowersLost && !isPardonedIdiot}
                loverPartnerName={loverPartnerName}
                role={role}
                width={cardWidth}
              />
            </Animated.View>
          </View>
          {/* Mostly above the edge, clear of the ornament and the role */}
          {hasBadge && (
            <View
              pointerEvents="none"
              style={[styles.captainBadge, { top: -BADGE_REACH * badgeSize }]}
            >
              {isPardonedIdiot ? (
                <RoleIcon name="VILLAGE_IDIOT" size={badgeSize} />
              ) : (
                <CaptainBadge size={badgeSize} />
              )}
            </View>
          )}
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
  root: { alignItems: 'center', gap: BELOW_GAP },
  face: { backfaceVisibility: 'hidden' },
  captainBadge: { position: 'absolute', alignSelf: 'center' },
  frontContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  roleName: {
    fontFamily: TITLE_FONT,
    letterSpacing: 2,
    color: CARD_COLORS.cream,
    textAlign: 'center',
  },
  description: {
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
  below: { height: BELOW_HEIGHT, justifyContent: 'center' },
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
