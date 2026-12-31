import Svg, { Circle, G, Path } from 'react-native-svg';

/** The captain's star, drawn on a 128x128 grid. */
export function CaptainBadge({ size }: { size: number }) {
  return (
    <Svg height={size} viewBox="0 0 128 128" width={size}>
      <Path
        d="M64 10 81 36 112 37 98 65 112 93 81 94 64 120 47 94 16 93 30 65 16 37 47 36Z"
        fill="#151322"
        stroke="#151322"
        strokeLinejoin="round"
        strokeWidth={9}
      />
      <Path
        d="M64 7 81 33 112 34 98 62 112 90 81 91 64 117 47 91 16 90 30 62 16 34 47 33Z"
        fill="#edac4f"
      />
      <Path
        d="M64 7 64 62 47 33ZM112 34 64 62 81 33ZM112 90 64 62 98 62ZM64 117 47 91 64 62ZM16 90 30 62 64 62ZM16 34 47 33 64 62Z"
        fill="#ffe5ac"
      />
      <Path
        d="M64 62 112 90 81 91ZM64 62 64 117 81 91ZM64 62 16 90 47 91ZM64 62 30 62 16 34Z"
        fill="#a75a32"
      />
      <G fill="#ffda88" stroke="#151322" strokeWidth={4}>
        <Circle cx={64} cy={9} r={6} />
        <Circle cx={110} cy={35} r={6} />
        <Circle cx={110} cy={89} r={6} />
        <Circle cx={64} cy={115} r={6} />
        <Circle cx={18} cy={89} r={6} />
        <Circle cx={18} cy={35} r={6} />
      </G>
      <Circle
        cx={64}
        cy={62}
        fill="#251e33"
        r={29}
        stroke="#ffdc92"
        strokeWidth={4}
      />
      <Path
        d="M64 38 70 55 85 62 70 68 64 86 58 68 43 62 58 55Z"
        fill="#ffdf9e"
      />
      <Path
        d="M64 38 70 55 64 62 85 62 70 68 64 86 64 62 43 62 58 55 64 62Z"
        fill="#cd793a"
      />
    </Svg>
  );
}
