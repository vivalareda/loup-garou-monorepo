import type { ReactNode } from 'react';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  LinearGradient,
  Path,
  Stop,
  Use,
} from 'react-native-svg';

/**
 * The card's artwork, drawn on a 352x528 grid (the card's 2:3 ratio). The
 * back is the night forest under the moon; the front reuses the same frame
 * around a plain sky so the role icon stands alone. Each face prefixes its
 * ids: on web, every SVG on the page shares one id namespace.
 */

export const CARD_COLORS = {
  cream: '#ffdfb2',
  lilac: '#c1bbd9',
  frame: '#a19ace',
};

// The card outline: a rectangle with its corners cut off
const FRAME = 'M22 3H330L349 22V506L330 525H22L3 506V22Z';

const FIR =
  'M0 0 -17 56 -8 51 -31 100 -16 92 -43 147 -22 135 -53 201 -7 180 -7 240H7V180L53 201 22 135 43 147 16 92 31 100 8 51 17 56Z';

export const SPARK = 'M0 -12 3 -3 10 0 3 3 0 12 -3 3 -10 0 -3 -3Z';

const CORNERS =
  'M1 63V21L21 1H64L26 8 8 26ZM351 63V21L331 1H288L326 8 344 26ZM1 465V507L21 527H64L26 520 8 502ZM351 465V507L331 527H288L326 520 344 502Z';

/** A spark between two tapering lines: the card's top and bottom ornament. */
function Ornament({ y, id }: { y: number; id: string }) {
  return (
    <G fill={CARD_COLORS.cream}>
      <Use href={`#${id}-spark`} x={176} y={y} />
      <Path d={`M54 ${y}H152L102 ${y + 2}ZM298 ${y}H200L250 ${y + 2}Z`} />
    </G>
  );
}

/** The frame both faces share: the sky inside the cut corners, the outline, the brackets. */
function Frame({
  id,
  sky,
  children,
}: {
  id: string;
  sky: [string, string, string];
  children: ReactNode;
}) {
  return (
    <Svg height="100%" viewBox="0 0 352 528" width="100%">
      <Defs>
        <LinearGradient id={`${id}-sky`} x1="0" x2="0" y1="0" y2="1">
          <Stop offset="0" stopColor={sky[0]} />
          <Stop offset="0.64" stopColor={sky[1]} />
          <Stop offset="1" stopColor={sky[2]} />
        </LinearGradient>
        <ClipPath id={`${id}-cut`}>
          <Path d={FRAME} />
        </ClipPath>
        <Path d={FIR} id={`${id}-fir`} />
        <Path d={SPARK} id={`${id}-spark`} />
      </Defs>
      <G clipPath={`url(#${id}-cut)`}>
        <Path d={FRAME} fill={`url(#${id}-sky)`} />
        {children}
      </G>
      <Path d={FRAME} fill="none" stroke={CARD_COLORS.frame} strokeWidth={3} />
      <Path d={CORNERS} fill={CARD_COLORS.cream} />
    </Svg>
  );
}

// Back row of firs, then the front row, each [x, y, scale]
const FAR_FIRS = [
  [30, 247, 0.92],
  [78, 306, 0.7],
  [110, 338, 0.54],
  [145, 368, 0.4],
  [209, 351, 0.62],
  [247, 317, 0.8],
  [298, 274, 0.96],
];

const NEAR_FIRS = [
  [0, 147, 1.44],
  [51, 268, 1],
  [92, 356, 0.65],
  [353, 167, 1.4],
  [303, 251, 1.04],
  [264, 355, 0.68],
];

const STARS = [
  [78, 86],
  [132, 99],
  [215, 77],
  [278, 139],
  [315, 183],
  [41, 208],
  [95, 117],
  [255, 97],
  [35, 74],
  [287, 252],
];

export function CardBackArt() {
  const id = 'back';

  return (
    <Frame id={id} sky={['#24213e', '#514b91', '#8c80d6']}>
      <Path
        d="M0 180 92 119 66 143 200 86 140 135 0 216M352 206 257 260 305 245 181 322 352 257"
        fill="#393664"
      />
      <G fill={CARD_COLORS.cream}>
        <Use href={`#${id}-spark`} x={57} y={137} />
        <Use href={`#${id}-spark`} x={301} y={89} />
        {STARS.map(([cx, cy]) => (
          <Circle cx={cx} cy={cy} key={`${cx}-${cy}`} r={1.6} />
        ))}
      </G>
      <Ornament id={id} y={50} />

      {/* The crescent moon badge, from the role icon set */}
      <G transform="translate(48 93)">
        <Circle cx={128} cy={125} fill="#777ee6" r={113} />
        <Path
          d="M15 126Q73 176 152 135T240 110A113 113 0 0 1 15 126Z"
          fill="#4746a7"
        />
        <Path
          d="M135 15 99 52 89 91 104 132 140 157 184 161 221 144 246 113 234 167 206 207 162 232 110 237 60 214 24 170 13 116 30 68 72 31Z"
          fill="#151322"
        />
        <Path
          d="M135 15 79 43 44 80 32 122 43 164 69 200 110 237 60 214 24 170 13 116 30 68 72 31Z"
          fill={CARD_COLORS.cream}
        />
        <Path
          d="M60 98 65 143 89 174 81 152 126 187 174 191 214 171 185 203 135 219 92 203 110 204 72 174 54 134Z"
          fill="#534056"
        />
        <Path
          d="M135 15 99 52 89 91 104 132 140 157 184 161 221 144 246 113 220 155 182 174 136 169 96 138 78 91 91 49Z"
          fill={CARD_COLORS.cream}
        />
        <Path
          d="M167 41 179 80 211 94 179 106 167 143 155 106 123 94 155 80Z"
          fill="#151322"
        />
        <Path
          d="M167 41 179 80 211 94 177 92 167 143 159 96 123 94 155 80Z M208 32 213 48 228 54 213 59 208 76 203 59 188 54 203 48Z M125 53 128 63 138 67 128 70 125 81 122 70 112 67 122 63Z"
          fill={CARD_COLORS.cream}
        />
      </G>

      {/* The forest: hills, two rows of firs, the dark ground and its path */}
      <Path
        d="M0 276 79 343 111 326 185 386 278 313 290 325 352 261V528H0Z"
        fill="#37305c"
      />
      {FAR_FIRS.map(([x, y, s]) => (
        <Use
          fill="#292447"
          href={`#${id}-fir`}
          key={`far-${x}`}
          transform={`translate(${x} ${y}) scale(${s})`}
        />
      ))}
      {NEAR_FIRS.map(([x, y, s]) => (
        <Use
          fill="#151322"
          href={`#${id}-fir`}
          key={`near-${x}`}
          transform={`translate(${x} ${y}) scale(${s})`}
        />
      ))}
      <Path d="M0 370 115 412 193 439 287 395 352 366V528H0Z" fill="#151322" />
      <Path
        d="M135 401 194 421 177 427 238 451 128 444 163 434 148 428 170 421Z"
        fill="#534056"
      />
      <Ornament id={id} y={483} />
    </Frame>
  );
}

/** The front's frame and ornaments; the role's icon and text sit on top of it. */
export function CardFrontArt() {
  const id = 'front';

  return (
    <Frame id={id} sky={['#24213e', '#1d1b33', '#171629']}>
      <Ornament id={id} y={50} />
      <Ornament id={id} y={483} />
    </Frame>
  );
}

/** The card's outline alone, for the wave of light its reveal sends out. */
export function CardOutline() {
  return (
    <Svg height="100%" viewBox="0 0 352 528" width="100%">
      <Path d={FRAME} fill="none" stroke={CARD_COLORS.cream} strokeWidth={4} />
    </Svg>
  );
}
