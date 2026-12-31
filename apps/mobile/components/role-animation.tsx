import LottieView, { type LottieViewProps } from 'lottie-react-native';
import type { RoleIconName } from '@/components/role-icons';

/**
 * The animated versions of the role badges (mafia-lottie pack). Each plays
 * once and holds its last frame, so it lands like a reveal rather than a
 * loop competing with the text.
 */

const ANIMATIONS = {
  VILLAGER: require('../assets/role-animations/villager.json'),
  WEREWOLF: require('../assets/role-animations/werewolf.json'),
  SEER: require('../assets/role-animations/seer.json'),
  HUNTER: require('../assets/role-animations/hunter.json'),
  CUPID: require('../assets/role-animations/cupid.json'),
  WITCH: require('../assets/role-animations/witch.json'),
  ELDER: require('../assets/role-animations/elder.json'),
  GUARD: require('../assets/role-animations/guard.json'),
  SCAPEGOAT: require('../assets/role-animations/scapegoat.json'),
  VILLAGE_IDIOT: require('../assets/role-animations/village-idiot.json'),
  LOVER: require('../assets/role-animations/lovers.json'),
} satisfies Record<RoleIconName, LottieViewProps['source']>;

export function RoleAnimation({
  name,
  size,
}: {
  name: RoleIconName;
  size: number;
}) {
  const box = { width: size, height: size };

  return (
    <LottieView
      autoPlay
      loop={false}
      source={ANIMATIONS[name]}
      style={box}
      // On web the player sizes itself from webStyle, not style
      webStyle={box}
    />
  );
}
