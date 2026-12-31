import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import {
  getRoleDescription,
  POWERS_LOST_WITH_ELDER,
  type Role,
} from '@repo/types';
import { type ReactNode, useEffect, useRef, useState } from 'react';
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
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  CARD_COLORS,
  CardBackArt,
  CardFrontArt,
} from '@/components/role-card-art';
import { CaptainBadge } from '@/components/captain-badge';
import { RoleIcon } from '@/components/role-icons';
import {
  CardAura,
  CardBurst,
  LAND_MS,
  MoonGlow,
  RevealedIcon,
  RevealedName,
  Rise,
} from '@/components/role-reveal';
import { ELDER_NOTES, ROLES } from '@/lib/game-labels';
import { palette } from '@/lib/palette';

/**
 * The player's secret role card: a moonlit forest on its back, the role's
 * icon and rules on its face. A tap flips it for a few seconds, then it
 * turns back by itself so the role never stays on screen. The captain's has a
 * star on its top edge, whichever face is up; the village idiot everyone knows
 * has their role's badge there.
 *
 * The first turn is the reveal: the card is dealt face down, waits for its
 * owner's tap, gathers moonlight, turns slowly, and the role comes alive on
 * it. Phones lie side by side, so the light, the buzz and the timing are the
 * same for every role: only the card itself tells.
 */

const SHOW_FOR_MS = 3000;
const FLIP_SPRING = { damping: 20, stiffness: 170, mass: 1 };
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
const PRESS_TIMING = { duration: 180, easing: EASE_OUT };

/** The reveal: the card is dealt, then a tap gathers the light and turns it. */
const DEAL_DELAY_MS = 250;
const DEAL_SPRING = { duration: 800, dampingRatio: 0.78 };
const GLOW_LOOP = { duration: 1500, easing: Easing.inOut(Easing.quad) };
const GATHER_MS = 450;
const TURN_MS = 850;
const LAND_SPRING = { duration: 500, dampingRatio: 0.7 };

/** Longer than the later turns: the rules are read for the first time. */
const FIRST_SHOW_FOR_MS = 5000;

/** The card's height, and the star's size, for a width of 1. */
const CARD_RATIO = 1.5;
const BADGE_SCALE = 0.27;

/** The part of the star above the card's edge. */
const BADGE_REACH = 0.6;
const BELOW_GAP = 28;
const BELOW_HEIGHT = 24;
const TITLE_FONT = 'BebasNeue_400Regular';

function buzz() {
  impactAsync(ImpactFeedbackStyle.Medium).catch((error) => {
    console.error('Error triggering haptic feedback', error);
  });
}

/** What the card says of its role, as the game has left it. */
function describeRole(role: Role, arePowersLost: boolean) {
  if (arePowersLost && POWERS_LOST_WITH_ELDER.includes(role)) {
    return 'Vous avez perdu votre pouvoir à la mort de l’Ancien. Aidez le village à éliminer les loups-garous.';
  }

  return getRoleDescription(role);
}

function CardFront({
  role,
  loverPartnerName,
  arePowersLost,
  isSpareLifeLost,
  width,
  arrival,
}: {
  role: Role;
  loverPartnerName: string | null;
  arePowersLost: boolean;
  isSpareLifeLost: boolean;
  width: number;
  /** Set on the reveal: milliseconds since the face came into view. */
  arrival: SharedValue<number> | null;
}) {
  const descriptionSize = Math.min(15, width * 0.05);

  const nameStyle = [
    styles.roleName,
    { fontSize: width * 0.148, lineHeight: width * 0.155 },
  ];

  const rules: ReactNode = (
    <>
      <Text
        style={[
          styles.description,
          { fontSize: descriptionSize, lineHeight: descriptionSize * 1.45 },
        ]}
      >
        {describeRole(role, arePowersLost)}
      </Text>
      {role === 'ELDER' && (
        <Text
          style={[
            styles.description,
            styles.note,
            { fontSize: descriptionSize, lineHeight: descriptionSize * 1.45 },
          ]}
        >
          {isSpareLifeLost ? ELDER_NOTES.lastLife : ELDER_NOTES.spareLife}
        </Text>
      )}
      {loverPartnerName && (
        <View style={styles.lover}>
          <RoleIcon name="LOVER" size={22} />
          <Text style={styles.loverText}>Vous aimez {loverPartnerName}</Text>
        </View>
      )}
    </>
  );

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
        {arrival ? (
          <>
            <RevealedIcon delay={TURN_MS / 2} role={role} size={width * 0.38} />
            <RevealedName
              arrival={arrival}
              label={ROLES[role].label}
              style={nameStyle}
            />
            <Rise arrival={arrival} at={950} style={styles.rules}>
              {rules}
            </Rise>
          </>
        ) : (
          <>
            <RoleIcon name={role} size={width * 0.38} />
            <Text style={nameStyle}>{ROLES[role].label}</Text>
            {rules}
          </>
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
  isSpareLifeLost,
  isPardonedIdiot,
  isUnseen,
  onSeen,
  availableHeight = Number.POSITIVE_INFINITY,
}: {
  role: Role;
  loverPartnerName: string | null;
  isCaptain: boolean;
  arePowersLost: boolean;
  /** The Ancien survived the werewolves once: only the card's face says so. */
  isSpareLifeLost: boolean;
  /** The village pardoned them: their role is no secret any more. */
  isPardonedIdiot: boolean;
  /** The role was just dealt: the first turn is its reveal. */
  isUnseen: boolean;
  /** The card's owner turned it. */
  onSeen: () => void;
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

  // What the face holds: nothing before its reveal, which `first` animates
  const [face, setFace] = useState<'sealed' | 'first' | 'plain'>(
    isUnseen ? 'sealed' : 'plain'
  );

  const isDealt = isUnseen && !reduceMotion;
  // 0 below the screen, 1 in place
  const deal = useSharedValue(isDealt ? 0 : 1);
  // The light of the moon on the card's back, then of the whole card
  const glow = useSharedValue(0);
  const aura = useSharedValue(0);
  const lift = useSharedValue(1);
  // Milliseconds since the reveal passed its halfway point
  const arrival = useSharedValue(0);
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

  // Once, as the card appears: a later change must not deal it again
  const dealOnMount = useRef(isDealt);

  useEffect(() => {
    if (!dealOnMount.current) {
      return;
    }

    deal.set(withDelay(DEAL_DELAY_MS, withSpring(1, DEAL_SPRING)));
    // The moon breathes until the card is tapped
    glow.set(
      withDelay(
        DEAL_DELAY_MS + DEAL_SPRING.duration,
        withRepeat(withTiming(0.6, GLOW_LOOP), -1, true)
      )
    );
  }, [deal, glow]);

  const turn = (to: 0 | 1) =>
    reduceMotion
      ? withTiming(to, { duration: 200, easing: Easing.out(Easing.quad) })
      : withSpring(to, FLIP_SPRING);

  /** Turns the card back once the bar under it has drained. */
  const hideAfter = (delay: number, duration: number) => {
    remaining.set(
      withDelay(delay, withTiming(0, { duration, easing: Easing.linear }))
    );
    timer.current = setTimeout(() => {
      flip.set(turn(0));
      setIsShown(false);
    }, delay + duration);
  };

  /** The reveal's halfway point: the card is edge-on, its face comes next. */
  const onEdge = () => {
    setFace('first');
    buzz();
    hideAfter(LAND_MS, FIRST_SHOW_FOR_MS);
  };

  const reveal = () => {
    if (isShown) {
      return;
    }

    setIsShown(true);
    remaining.set(1);

    if (face === 'sealed') {
      onSeen();
    }

    if (face === 'sealed' && !reduceMotion) {
      const gather = { duration: GATHER_MS, easing: EASE_IN_OUT };

      glow.set(withTiming(1, gather));
      aura.set(withTiming(0.5, gather));
      lift.set(
        withSequence(
          withTiming(0.94, gather),
          withTiming(1.07, { duration: TURN_MS / 2, easing: EASE_IN_OUT }),
          withSpring(1, LAND_SPRING)
        )
      );
      flip.set(
        withDelay(
          GATHER_MS,
          withTiming(1, { duration: TURN_MS, easing: EASE_IN_OUT })
        )
      );

      return;
    }

    if (face === 'sealed') {
      buzz();
    }

    setFace('plain');
    flip.set(turn(1));
    hideAfter(0, face === 'sealed' ? FIRST_SHOW_FOR_MS : SHOW_FOR_MS);
  };

  const isRevealing = face === 'sealed' && !reduceMotion;

  useAnimatedReaction(
    () => flip.value >= 0.5,
    (isPastEdge, wasPastEdge) => {
      if (!isRevealing || !isPastEdge || wasPastEdge !== false) {
        return;
      }

      arrival.set(
        withTiming(LAND_MS, { duration: LAND_MS, easing: Easing.linear })
      );
      // Out of sight now, and off by the time the back shows again
      glow.set(0);
      aura.set(
        withSequence(
          withTiming(1, { duration: 120, easing: EASE_OUT }),
          withTiming(0, { duration: LAND_MS, easing: Easing.out(Easing.quad) })
        )
      );
      scheduleOnRN(onEdge);
    }
  );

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

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: (1 - deal.value) * height },
      { rotate: `${(1 - deal.value) * -16}deg` },
      { scale: press.value * lift.value },
    ],
  }));

  // Only once the card is clear of it
  const belowStyle = useAnimatedStyle(() => ({
    opacity: interpolate(deal.value, [0.96, 1], [0, 1], 'clamp'),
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
          style={[{ width: cardWidth, height: cardHeight }, cardStyle]}
        >
          {face !== 'plain' && <CardAura aura={aura} width={cardWidth} />}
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
              {face !== 'plain' && <MoonGlow glow={glow} width={cardWidth} />}
            </Animated.View>
            <Animated.View
              accessibilityElementsHidden={!isShown}
              importantForAccessibility={
                isShown ? 'auto' : 'no-hide-descendants'
              }
              style={[StyleSheet.absoluteFill, styles.face, frontStyle]}
            >
              {face === 'sealed' ? (
                <CardFrontArt />
              ) : (
                <CardFront
                  // A pardoned idiot has already used theirs
                  arePowersLost={arePowersLost && !isPardonedIdiot}
                  arrival={face === 'first' ? arrival : null}
                  isSpareLifeLost={isSpareLifeLost}
                  loverPartnerName={loverPartnerName}
                  role={role}
                  width={cardWidth}
                />
              )}
            </Animated.View>
          </View>
          {face !== 'plain' && (
            <CardBurst arrival={arrival} width={cardWidth} />
          )}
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
      <Animated.View style={[styles.below, belowStyle]}>
        {isShown ? (
          <View
            accessibilityLabel="La carte se retourne bientôt"
            style={styles.countdownTrack}
          >
            <Animated.View style={[styles.countdownFill, countdownStyle]} />
          </View>
        ) : (
          <Text style={styles.hint}>
            {face === 'sealed' ? 'Découvrez votre rôle' : 'Touchez la carte'}
          </Text>
        )}
      </Animated.View>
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
  note: { fontStyle: 'italic', color: CARD_COLORS.cream },
  rules: { alignItems: 'center', gap: 10 },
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
