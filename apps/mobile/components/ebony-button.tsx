import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

/**
 * The ebony plank button: a carved wooden face with cut corners and a spark
 * at each end, sitting on a darker lip. Pressing pushes the face down onto
 * the lip. Drawn on the 304x60 grid of the ebony.svg it comes from, scaled
 * uniformly to the button's width so the corners and sparks never stretch.
 */

const GRID_WIDTH = 304;
const GRID_HEIGHT = 60;
const FACE_HEIGHT = 54;
const PRESS_IN = { duration: 90, easing: Easing.out(Easing.quad) };
const PRESS_OUT = { duration: 160, easing: Easing.bezier(0.23, 1, 0.32, 1) };

function Lip() {
  return (
    <Svg
      height="100%"
      style={StyleSheet.absoluteFill}
      viewBox={`0 0 ${GRID_WIDTH} ${GRID_HEIGHT}`}
      width="100%"
    >
      <Path d="M0 14 14 0H290L304 14V46L290 60H14L0 46Z" fill="#100e1b" />
    </Svg>
  );
}

function Face() {
  return (
    <Svg
      height="100%"
      viewBox={`0 0 ${GRID_WIDTH} ${FACE_HEIGHT}`}
      width="100%"
    >
      <Path d="M0 14 14 0H290L304 14V40L290 54H14L0 40Z" fill="#c98f5f" />
      <Path d="M2 15 15 2H289L302 15V39L289 52H15L2 39Z" fill="#43303a" />
      {/* The wood grain: darker streaks, then faint highlights */}
      <Path
        d="M6 18Q34 10 58 16T104 16Q84 23 60 19T6 21ZM10 38Q27 36 40 29T74 30Q55 26 39 35T10 41ZM29 45Q65 29 94 41L69 39ZM297 14Q274 13 250 21T201 18Q227 23 252 17T297 11ZM300 36Q275 30 263 35T215 38Q241 45 263 38T300 40ZM288 46L253 47 267 43Z"
        fill="#361725"
        opacity={0.26}
      />
      <Path
        d="M14 24Q40 15 74 24L43 22ZM43 43L63 40 84 44 62 43ZM297 24Q261 18 235 29L267 25ZM214 44Q230 43 256 47L230 47Z"
        fill="#ffe5a5"
        opacity={0.16}
      />
      <Path
        d="M0 23V14L14 0H56L16 5 5 16ZM304 23V14L290 0H248L288 5 299 16ZM0 31V40L14 54H56L16 49 5 38ZM304 31V40L290 54H248L288 49 299 38Z"
        fill="#ffdfa9"
      />
      <Path
        d="M35 12 38 24 49 27 38 30 35 42 32 30 21 27 32 24ZM269 12 272 24 283 27 272 30 269 42 266 30 255 27 266 24Z"
        fill="#ffdfa9"
      />
    </Svg>
  );
}

export function EbonyButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const pressed = useSharedValue(0);
  // How far the face sinks, all the way onto the lip; known once measured,
  // which only matters by the time someone presses
  const travel = useSharedValue(0);

  const faceStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: pressed.value * travel.value }],
  }));

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onLayout={(event) =>
        travel.set(
          ((GRID_HEIGHT - FACE_HEIGHT) * event.nativeEvent.layout.width) /
            GRID_WIDTH
        )
      }
      onPress={onPress}
      onPressIn={() => {
        pressed.set(withTiming(1, PRESS_IN));
      }}
      onPressOut={() => {
        pressed.set(withTiming(0, PRESS_OUT));
      }}
      // Sized by its proportions, so it has its height from the first frame
      style={[styles.plank, disabled && styles.disabled]}
    >
      <Lip />
      <Animated.View style={[styles.face, faceStyle]}>
        <Face />
        <View style={styles.labelBox}>
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            numberOfLines={1}
            style={styles.label}
          >
            {label}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

/** The quiet alternative next to an EbonyButton: skip, decline. */
export function GhostButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      // NativeWind would drop the style: see EntryButton
      cssInterop={false}
      onPress={onPress}
      style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.6 }]}
    >
      <Text style={styles.ghostLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  plank: { width: '100%', aspectRatio: GRID_WIDTH / GRID_HEIGHT },
  face: { height: `${(FACE_HEIGHT / GRID_HEIGHT) * 100}%` },
  disabled: { opacity: 0.4 },
  labelBox: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    // Clear of the sparks at each end
    paddingHorizontal: '16%',
  },
  label: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 24,
    letterSpacing: 2,
    color: '#ffdfb2',
  },
  ghost: { height: 44, alignItems: 'center', justifyContent: 'center' },
  ghostLabel: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 20,
    letterSpacing: 2,
    color: '#c1bbd9',
  },
});
