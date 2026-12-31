import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Path } from 'react-native-svg';

/**
 * The screens before a game (the room screen, the name form): a dusk sky
 * over a sleeping village with the game's title, then the form on the dark
 * ground below. Its own look, kept apart from the cards and the role art
 * of the game itself.
 */

export const CREAM = '#ffe2b5';
export const GROUND = '#141328';

// The village is drawn on a 390x202 grid, scaled to the screen's width
const VILLAGE_RATIO = 390 / 202;

const TREE =
  'M29 81 15 119 21 116 5 148 15 144 0 177H58L42 144 52 148 36 116 43 119Z';

/** Hills, rooftops and fir trees against the moon, lit windows. */
function Village() {
  return (
    <Svg
      height="100%"
      style={styles.village}
      viewBox="0 0 390 202"
      width="100%"
    >
      <G fill={CREAM}>
        <Path d="M64 90l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM307 20l2 6 5 2-5 2-2 6-2-6-5-2 5-2Z" />
        <Circle cx={94} cy={26} r={1.5} />
        <Circle cx={250} cy={93} r={1.4} />
        <Circle cx={152} cy={103} r={1} />
        <Circle cx={351} cy={65} r={1.2} />
        <Circle cx={195} cy={132} r={35} />
      </G>
      <Path
        d="M0 125 62 107 135 144 194 125 240 144 332 99 390 129V202H0Z"
        fill="#564463"
      />
      <Path
        d="M0 112 85 145 143 128 232 168 342 128 390 143V202H0Z"
        fill="#312b4d"
      />
      <G fill={GROUND}>
        <Path d="M0 148 54 168 88 162 88 149 78 152 108 126 139 151 130 150 130 168 156 162 156 143 148 145 175 123 198 143 190 143 190 160 201 158 201 125 196 127 213 88 230 127 225 125 225 155 240 154 240 143 232 145 257 123 286 148 277 146 277 167 321 156 390 133V202H0Z" />
        <Path d={TREE} />
        <Path d={TREE} transform="translate(328 -12)" />
        <Path d={TREE} transform="translate(278 50) scale(.7)" />
        <Path d={TREE} transform="translate(45 67) scale(.63)" />
      </G>
      <Path
        d="M102 148h5v8h-5ZM112 148h5v8h-5ZM169 143h7v10h-7ZM210 125h6v11h-6ZM252 144h6v9h-6ZM263 144h5v9h-5Z"
        fill="#ffc97f"
      />
    </Svg>
  );
}

/**
 * The dusk sky running down to the village, under the status bar; its
 * children sit in the sky above the rooftops.
 */
export function VillageSky({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();

  return (
    <LinearGradient
      colors={['#100f22', '#262345', '#56436c', '#d68060']}
      locations={[0, 0.44, 0.77, 1]}
      style={[styles.sky, { paddingTop: insets.top }, style]}
    >
      {children}
      <View style={{ width: '100%', aspectRatio: VILLAGE_RATIO }}>
        <Village />
      </View>
    </LinearGradient>
  );
}

export function EntryScreen({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  return (
    // Tapping outside the field closes the keyboard; not an a11y target
    <Pressable
      accessible={false}
      onPress={Keyboard.dismiss}
      style={styles.screen}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.fill}
      >
        {/* Takes the space the form leaves, so it gives way to the keyboard */}
        <VillageSky style={styles.fill}>
          <View style={styles.titleBox}>
            <Text style={styles.spark}>✦</Text>
            <Text
              style={[styles.title, { fontSize: Math.min(72, width * 0.17) }]}
            >
              Loup-Garou
            </Text>
          </View>
        </VillageSky>
        <View style={[styles.form, { paddingBottom: insets.bottom + 24 }]}>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Pressable>
  );
}

/** A heading above the form, like the name form's question. */
export function EntryHeading({ children }: { children: string }) {
  return <Text style={styles.heading}>{children}</Text>;
}

export function EntryField({ style, ...props }: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor="#a59fbe"
      selectionColor={CREAM}
      style={[styles.field, style]}
      {...props}
    />
  );
}

/** A yes or no next to the fields, changed by a tap. */
export function EntrySwitch({
  value,
  onChange,
  accessibilityLabel,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={[styles.field, styles.switch]}
    >
      <Text style={[styles.switchLabel, !value && styles.switchOff]}>
        {value ? 'Oui' : 'Non'}
      </Text>
    </Pressable>
  );
}

/** One of a few values, each in its own chip. */
export function EntryChoice<T extends number | null>({
  choices,
  value,
  onChange,
  accessibilityLabel,
}: {
  choices: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}) {
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="radiogroup"
      style={styles.choices}
    >
      {choices.map((choice) => {
        const isChosen = choice.value === value;

        return (
          <Pressable
            accessibilityLabel={choice.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: isChosen }}
            key={choice.label}
            onPress={() => onChange(choice.value)}
            style={[styles.choice, isChosen && styles.chosen]}
          >
            <Text style={[styles.choiceLabel, isChosen && styles.chosenLabel]}>
              {choice.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * `cream` is the screen's main action, raised on a darker lip; `outline`
 * the second one; `text` a way back.
 */
export function EntryButton({
  label,
  onPress,
  variant = 'cream',
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: 'cream' | 'outline' | 'text';
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      // On phones, NativeWind's wrapper drops a style given as a function,
      // which left these buttons without a box
      cssInterop={false}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        BUTTONS[variant].box,
        disabled && styles.disabled,
        pressed && variant === 'cream' && styles.creamPressed,
        pressed && variant !== 'cream' && styles.dimmed,
      ]}
    >
      <Text style={[styles.buttonLabel, BUTTONS[variant].label]}>{label}</Text>
    </Pressable>
  );
}

const LIP = 4;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: GROUND },
  fill: { flex: 1 },
  sky: { justifyContent: 'flex-end', overflow: 'hidden' },
  titleBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  spark: { fontSize: 20, color: CREAM, marginBottom: 12 },
  title: {
    fontFamily: 'BebasNeue_400Regular',
    letterSpacing: 2,
    color: CREAM,
  },
  // Overlaps the ground by a pixel, so no seam shows between them
  village: { position: 'absolute', bottom: -1 },
  form: { paddingHorizontal: 28, paddingTop: 8, gap: 14 },
  heading: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 30,
    letterSpacing: 1,
    color: CREAM,
    textAlign: 'center',
    marginBottom: 6,
  },
  field: {
    height: 58,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#4d4966',
    backgroundColor: '#23213c',
    paddingHorizontal: 16,
    fontSize: 20,
    fontWeight: '500',
    color: '#fff4e1',
    textAlign: 'center',
  },
  switch: { alignItems: 'center', justifyContent: 'center' },
  switchLabel: { fontSize: 20, fontWeight: '500', color: '#fff4e1' },
  switchOff: { color: '#a59fbe' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#4d4966',
    backgroundColor: '#23213c',
  },
  chosen: { borderColor: CREAM, backgroundColor: CREAM },
  choiceLabel: { fontSize: 16, fontWeight: '500', color: '#fff4e1' },
  chosenLabel: { color: '#291e38' },
  button: {
    height: 58,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  creamPressed: {
    transform: [{ translateY: LIP / 2 }],
    boxShadow: `0 ${LIP / 2}px 0 #be885e`,
  },
  dimmed: { opacity: 0.6 },
  disabled: { opacity: 0.42 },
  buttonLabel: { fontFamily: 'BebasNeue_400Regular', letterSpacing: 1.5 },
});

const BUTTONS = {
  cream: StyleSheet.create({
    box: { backgroundColor: '#ffdb9f', boxShadow: `0 ${LIP}px 0 #be885e` },
    label: { fontSize: 26, color: '#291e38' },
  }),
  outline: StyleSheet.create({
    box: { borderWidth: 1, borderColor: '#716a93' },
    label: { fontSize: 22, color: '#dfd8f7' },
  }),
  text: StyleSheet.create({
    box: { height: 44 },
    label: { fontSize: 20, color: '#dfd8f7' },
  }),
};
