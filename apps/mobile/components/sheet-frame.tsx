import { type ReactNode, useId, useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

/**
 * The card's frame for a sheet rising from the bottom of the screen: a dark
 * sky inside, a lilac outline, the two top corners cut off with cream
 * brackets on them. The bottom stays square against the screen's edge.
 * Measures itself, so its children set the height.
 */

const CUT = 18;
const BRACKET = 36;

/**
 * The outline, top corners cut off, drawn `inset` inside the box. Its bottom
 * edge runs just past the box, where the SVG clips it, so no line shows there.
 */
function sheetPath(w: number, h: number, inset: number) {
  const i = inset;

  return `M${i} ${h + 4}V${i + CUT}L${i + CUT} ${i}H${w - i - CUT}L${w - i} ${i + CUT}V${h + 4}Z`;
}

/** Cream strokes running along each top corner, past it on both sides. */
function bracketPath(w: number) {
  const c = CUT;
  const b = BRACKET;

  return `M1 ${c + b}V${c}L${c} 1H${c + b}M${w - 1} ${c + b}V${c}L${w - c} 1H${w - c - b}`;
}

export function SheetFrame({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  // SVG ids are global on web, so each frame needs its own
  const id = `sheet${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <View
      onLayout={(event) => {
        const { width: w, height: h } = event.nativeEvent.layout;

        setSize((current) =>
          current.w === w && current.h === h ? current : { w, h }
        );
      }}
      style={[styles.frame, style]}
    >
      {size.w > 0 && size.h > 0 && (
        <Svg height={size.h} style={styles.drawing} width={size.w}>
          <Defs>
            <LinearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor="#24213e" />
              <Stop offset="1" stopColor="#171629" />
            </LinearGradient>
          </Defs>
          <Path
            d={sheetPath(size.w, size.h, 1.5)}
            fill={`url(#${id})`}
            stroke="#a19ace"
            strokeWidth={3}
          />
          <Path
            d={bracketPath(size.w)}
            fill="none"
            stroke="#ffdfb2"
            strokeLinejoin="round"
            strokeWidth={3}
          />
        </Svg>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  // Its own stacking layer, so the drawing below can sit behind every child
  // and still above whatever is behind the sheet. On web an absolute element
  // otherwise paints over unpositioned siblings, such as a text input
  frame: { zIndex: 0 },
  drawing: { ...StyleSheet.absoluteFill, zIndex: -1 },
});
