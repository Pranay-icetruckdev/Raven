import { Platform, type TextStyle } from 'react-native';

export const RavenColors = {
  bgCanvas: '#09090C',
  bgCard: '#111115',
  bgSurface: '#17171D',
  borderHairline: 'rgba(255, 255, 255, 0.08)',
  borderStrong: 'rgba(255, 255, 255, 0.13)',

  crimson: '#B81D2C',
  crimsonPressed: '#991623',
  crimsonHighlight: '#D42A3A',
  crimsonTint: '#2A1216',
  crimsonBorder: 'rgba(184, 29, 44, 0.45)',
  crimsonText: '#E66874',
  crimsonPillText: '#F2B5BC',

  textPrimary: '#F4F4F6',
  textSecondary: '#A1A1AA',
  textMuted: '#71717A',

  userBubbleBg: '#1C1619',
  userBubbleBorder: 'rgba(184, 29, 44, 0.24)',
  codeBg: '#0D0D11',

  glassFill: 'rgba(24, 24, 30, 0.68)',
  glassDrawerFill: 'rgba(18, 18, 24, 0.84)',
  glassCrimsonFill: 'rgba(184, 29, 44, 0.24)',
  glassCrimsonSolid: 'rgba(184, 29, 44, 0.86)',
  glassBorder: 'rgba(255, 255, 255, 0.13)',
  glassRimTop: 'rgba(255, 255, 255, 0.22)',
  glassCrimsonBorder: 'rgba(255, 210, 214, 0.26)',
  scrim: 'rgba(5, 5, 8, 0.66)',
} as const;

export const RavenMonoStyle: TextStyle = {
  fontFamily: Platform.select({
    android: 'monospace',
    ios: 'Menlo',
    default: 'monospace',
  }),
  fontVariant: ['tabular-nums'],
};

export const RavenShadows = {
  float: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.55,
    shadowRadius: 20,
    elevation: 10,
  },
  drawer: {
    shadowColor: '#000000',
    shadowOffset: { width: 12, height: 0 },
    shadowOpacity: 0.72,
    shadowRadius: 24,
    elevation: 18,
  },
  sheet: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -10 },
    shadowOpacity: 0.65,
    shadowRadius: 22,
    elevation: 16,
  },
} as const;
