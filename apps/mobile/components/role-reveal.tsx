import { type ReactNode, useEffect, useState } from 'react';
import {
  type StyleProp,
  StyleSheet,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';
import type { Role } from '@repo/types';
import { RoleAnimation } from '@/components/role-animation';
import { CARD_COLORS, CardOutline, SPARK } from '@/components/role-card-art';

/**
 * The pieces of the role's reveal, played by RoleCard: the moon lighting up on
 * the card's back, the light it sends out as it turns, and the role's name
 * arriving on its face. Everything after the halfway point runs on one clock,
 * `arrival`: the milliseconds since the face came into view.
 *
 * No color here depends on the role: the glow reaches the neighbours.
 */

/** When everything on the face has arrived and the card is still. */
export const LAND_MS = 1450;

const easeOut = Easing.bezierFn(0.23, 1, 0.32, 1);

/** How far along (0 to 1, eased) something starting at `at` is. */
function progress(arrival: number, at: number, duration: number) {
  'worklet';

  return easeOut(Math.min(1, Math.max(0, (arrival - at) / duration)));
}

/** A disc of light: its strength at each distance from the center. */
function Halo({ id, stops }: { id: string; stops: [number, number][] }) {
  return (
    <Svg height="100%" viewBox="0 0 100 100" width="100%">
      <Defs>
        <RadialGradient cx="50%" cy="50%" id={id} r="50%">
          {stops.map(([offset, strength]) => (
            <Stop
              key={offset}
              offset={offset}
              stopColor={CARD_COLORS.cream}
              stopOpacity={strength}
            />
          ))}
        </RadialGradient>
      </Defs>
      <Circle cx={50} cy={50} fill={`url(#${id})`} r={50} />
    </Svg>
  );
}

/** The moon's center and the halo around it, for a card width of 1. */
const MOON = { x: 0.5, y: 0.62, halo: 1.2 };

// Brightest just around the moon, whose edge is at 0.53: light laid over the
// moon itself only muddies its dark side
const MOON_STOPS: [number, number][] = [
  [0, 0.08],
  [0.46, 0.12],
  [0.54, 0.75],
  [0.66, 0.34],
  [0.82, 0.1],
  [1, 0],
];

const AURA_STOPS: [number, number][] = [
  [0, 0.6],
  [0.45, 0.27],
  [1, 0],
];

/** The light on the card's back, centered on its moon. */
export function MoonGlow({
  glow,
  width,
}: {
  glow: SharedValue<number>;
  width: number;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: glow.value,
    transform: [{ scale: interpolate(glow.value, [0, 1], [0.96, 1.04]) }],
  }));

  const size = MOON.halo * width;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.floating,
        {
          width: size,
          height: size,
          left: MOON.x * width - size / 2,
          top: MOON.y * width - size / 2,
        },
        style,
      ]}
    >
      <Halo id="moon-halo" stops={MOON_STOPS} />
    </Animated.View>
  );
}

/** The light behind the card, spilling past its edges. */
export function CardAura({
  aura,
  width,
}: {
  aura: SharedValue<number>;
  width: number;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: aura.value,
    transform: [{ scale: interpolate(aura.value, [0, 1], [0.8, 1]) }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.floating,
        {
          width: width * 2.4,
          height: width * 2.4,
          left: width * -0.7,
          top: width * -0.45,
        },
        style,
      ]}
    >
      <Halo id="card-aura" stops={AURA_STOPS} />
    </Animated.View>
  );
}

/**
 * Where each spark goes, for a card width of 1: it leaves the card's edge-on
 * line at height `from` and flies to [x, y].
 */
const SPARKS = [
  { from: -0.6, x: -0.42, y: -0.95, size: 0.085, at: 0 },
  { from: -0.5, x: 0.36, y: -1, size: 0.06, at: 40 },
  { from: -0.4, x: 0.62, y: -0.72, size: 0.1, at: 0 },
  { from: -0.3, x: -0.66, y: -0.56, size: 0.055, at: 70 },
  { from: -0.2, x: 0.7, y: -0.3, size: 0.05, at: 90 },
  { from: -0.05, x: -0.74, y: -0.12, size: 0.09, at: 20 },
  { from: 0.05, x: 0.76, y: 0.1, size: 0.075, at: 30 },
  { from: 0.2, x: -0.68, y: 0.34, size: 0.05, at: 80 },
  { from: 0.3, x: 0.64, y: 0.55, size: 0.095, at: 10 },
  { from: 0.4, x: -0.6, y: 0.74, size: 0.08, at: 0 },
  { from: 0.5, x: 0.34, y: 0.98, size: 0.055, at: 60 },
  { from: 0.6, x: -0.26, y: 1.02, size: 0.07, at: 30 },
];

const SPARK_MS = 1050;

function Spark({
  spark,
  arrival,
  width,
}: {
  spark: (typeof SPARKS)[number];
  arrival: SharedValue<number>;
  width: number;
}) {
  const size = spark.size * width;

  const style = useAnimatedStyle(() => {
    const elapsed = (arrival.value - spark.at) / SPARK_MS;
    const gone = progress(arrival.value, spark.at, SPARK_MS);

    return {
      opacity: interpolate(elapsed, [0, 0.03, 0.45, 1], [0, 1, 1, 0], 'clamp'),
      transform: [
        { translateX: spark.x * width * gone },
        { translateY: (spark.from + (spark.y - spark.from) * gone) * width },
        { rotate: `${gone * 90}deg` },
        { scale: interpolate(elapsed, [0, 0.2, 1], [0.5, 1, 0.4], 'clamp') },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        styles.floating,
        {
          width: size,
          height: size,
          left: (width - size) / 2,
          top: (width * 1.5 - size) / 2,
        },
        style,
      ]}
    >
      <Svg height="100%" viewBox="-12 -12 24 24" width="100%">
        <Path d={SPARK} fill={CARD_COLORS.cream} />
      </Svg>
    </Animated.View>
  );
}

const WAVE_MS = 900;

/** What the card throws out as its face appears: a wave of light and sparks. */
export function CardBurst({
  arrival,
  width,
}: {
  arrival: SharedValue<number>;
  width: number;
}) {
  // It opens with the card, from the edge-on line, and passes it
  const waveStyle = useAnimatedStyle(() => {
    const spread = progress(arrival.value, 0, WAVE_MS);

    return {
      opacity: interpolate(
        arrival.value,
        [0, 20, WAVE_MS * 0.8],
        [0, 0.9, 0],
        'clamp'
      ),
      transform: [
        { scaleX: interpolate(spread, [0, 1], [0.05, 1.4]) },
        { scaleY: interpolate(spread, [0, 1], [1, 1.25]) },
      ],
    };
  });

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      <Animated.View style={[StyleSheet.absoluteFill, waveStyle]}>
        <CardOutline />
      </Animated.View>
      {SPARKS.map((spark) => (
        <Spark arrival={arrival} key={spark.from} spark={spark} width={width} />
      ))}
    </View>
  );
}

/**
 * The role's icon coming to life, once the card is flat: loading it mid-turn
 * could make the turn stutter, and on web it would measure itself on a
 * slanted card and stay squashed.
 */
export function RevealedIcon({
  role,
  size,
  delay,
}: {
  role: Role;
  size: number;
  delay: number;
}) {
  const [isFlat, setIsFlat] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsFlat(true), delay);

    return () => clearTimeout(timer);
  }, [delay]);

  return (
    <View style={{ width: size, height: size }}>
      {isFlat && <RoleAnimation name={role} size={size} />}
    </View>
  );
}

const RISE_MS = 450;

/** Fades in and rises into place, `at` milliseconds into the arrival. */
export function Rise({
  arrival,
  at,
  style,
  children,
}: {
  arrival: SharedValue<number>;
  at: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const rise = useAnimatedStyle(() => {
    const risen = progress(arrival.value, at, RISE_MS);

    return { opacity: risen, transform: [{ translateY: (1 - risen) * 10 }] };
  });

  return <Animated.View style={[style, rise]}>{children}</Animated.View>;
}

const LETTERS_AT = 450;
const LETTER_STAGGER_MS = 35;

function Letter({
  letter,
  at,
  arrival,
  style,
}: {
  letter: string;
  at: number;
  arrival: SharedValue<number>;
  style: StyleProp<TextStyle>;
}) {
  const rise = useAnimatedStyle(() => {
    const risen = progress(arrival.value, at, RISE_MS);

    return {
      opacity: risen,
      transform: [
        { translateY: (1 - risen) * 18 },
        { scale: interpolate(risen, [0, 1], [1.25, 1]) },
      ],
    };
  });

  return <Animated.Text style={[style, rise]}>{letter}</Animated.Text>;
}

/** The role's name, landing letter by letter. Words never break in two. */
export function RevealedName({
  label,
  arrival,
  style,
}: {
  label: string;
  arrival: SharedValue<number>;
  style: StyleProp<TextStyle>;
}) {
  const words = label.split(' ');

  return (
    <View accessibilityLabel={label} accessible style={styles.name}>
      {words.map((word, wordIndex) => {
        const before = words.slice(0, wordIndex).join(' ').length;

        return (
          <View key={`${word}-${before}`} style={styles.word}>
            {[...word].map((letter, index) => (
              <Letter
                arrival={arrival}
                at={LETTERS_AT + (before + index) * LETTER_STAGGER_MS}
                // oxlint-disable-next-line react/no-array-index-key -- a letter is its place in the name
                key={index}
                letter={letter}
                style={style}
              />
            ))}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  floating: { position: 'absolute' },
  name: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 12,
  },
  word: { flexDirection: 'row' },
});
