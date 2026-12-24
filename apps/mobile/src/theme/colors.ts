export const Colors = {
  light: {
    // Brand
    primary: '#2563EB',
    primaryHover: '#1D4ED8',
    secondary: '#0D9488',

    // Gradient
    gradientStart: '#2563EB',
    gradientMiddle: '#0D9488',
    gradientEnd: '#16A34A',

    // Backgrounds
    background: '#F5F8FC',
    surface: '#FFFFFF',
    surfaceSecondary: '#EDF3F8',

    // Text
    text: '#172033',
    textSecondary: '#5D6B80',
    textMuted: '#8A97AA',
    textOnPrimary: '#FFFFFF',

    // Borders
    border: '#DCE5EF',

    // Status
    success: '#15803D',
    warning: '#D97706',
    error: '#DC2626',
  },

  dark: {
    // Brand
    primary: '#60A5FA',
    primaryHover: '#93C5FD',
    secondary: '#2DD4BF',

    // Gradient
    gradientStart: '#60A5FA',
    gradientMiddle: '#2DD4BF',
    gradientEnd: '#4ADE80',

    // Backgrounds
    background: '#0B1220',
    surface: '#111C2E',
    surfaceSecondary: '#18263A',

    // Text
    text: '#F1F5F9',
    textSecondary: '#B0BDD0',
    textMuted: '#8291A8',
    textOnPrimary: '#FFFFFF',

    // Borders
    border: '#29384D',

    // Status
    success: '#4ADE80',
    warning: '#FBBF24',
    error: '#F87171',
  },
} as const;

export type ThemeMode = keyof typeof Colors;
export type ThemeColors = (typeof Colors)[ThemeMode];

/**
 * Dashboard palette.
 *
 * Elixer's primary end-user experience uses a dedicated deep-navy,
 * human-centred visual identity. These tokens are the single source of
 * truth for the dashboard and its components; do not hardcode these
 * colours inside individual components.
 */
export const DashboardColors = {
  background: '#071426',
  secondaryBackground: '#0B1C30',
  card: '#10243B',
  cardSoft: '#0D2033',
  elevated: '#16304B',

  primaryAccent: '#19D8E8',
  primaryAccentSoft: '#3AD9C0',
  secondaryAccent: '#7965F5',
  brandBlue: '#5B9DFF',

  text: '#F3F7FC',
  textSecondary: '#A9BED5',
  textMuted: '#70869E',
  onAccent: '#04121F',

  success: '#35D6A0',
  warning: '#F3B95F',
  error: '#F27683',
  statusArchived: '#9AAFC5',
  divider: '#243B53',

  priorityHigh: '#B49BFF',
  priorityMedium: '#5B9DFF',
  priorityLow: '#8CA0B6',

  categoryHealth: '#5FE0B0',
  categoryPhysical: '#59C7F5',
  categoryKnowledge: '#7FA8FF',
  categoryMental: '#FFB3B3',
  categoryEducation: '#D6E87A',
  categoryFinancial: '#F5C97A',

  track: '#2B445F',
  accentGlow: 'rgba(25, 216, 232, 0.16)',
  accentGlowSoft: 'rgba(25, 216, 232, 0.07)',
  violetGlow: 'rgba(121, 101, 245, 0.16)',
  violetGlowSoft: 'rgba(121, 101, 245, 0.08)',
  highlight: 'rgba(243, 247, 252, 0.08)',
} as const;

export type DashboardPalette = typeof DashboardColors;