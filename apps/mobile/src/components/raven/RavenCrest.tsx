import Svg, { Circle, Path } from 'react-native-svg';

import { RavenColors } from '@/constants/ravenTheme';

interface RavenCrestProps {
  size?: number;
}

export function RavenCrest({ size = 44 }: RavenCrestProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <Path
        d="M12 48L28 16L44 12L54 20L40 25L44 38L28 50L12 48Z"
        fill={RavenColors.bgSurface}
        stroke={RavenColors.textPrimary}
        strokeWidth={2.3}
        strokeLinejoin="round"
      />
      <Path d="M28 16L37 29L28 50" stroke={RavenColors.textMuted} strokeWidth={1.5} />
      <Circle cx={39} cy={19} r={2.8} fill={RavenColors.crimson} />
    </Svg>
  );
}
