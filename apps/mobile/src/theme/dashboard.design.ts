import { DashboardColors } from './colors';
import { Radius } from './radius';
import { Spacing } from './spacing';
import { Typography } from './typography';

/**
 * Dashboard design tokens.
 *
 * Elixer's dashboard is a distinct, deep-navy surface family derived from the
 * established brand accent colours. Every dashboard component reads from this
 * module so colour, surface level, radius, elevation, spacing, typography and
 * motion stay consistent. Values intentionally reuse the shared `Radius`,
 * `Spacing` and `Typography` scales rather than introducing a parallel scale.
 */

/** Surface elevation ladder. Level 0 is the page, level 3 is an overlay. */
export const DashboardSurfaces = {
  level0: DashboardColors.background,
  inset: DashboardColors.secondaryBackground,
  level1: DashboardColors.card,
  level2: DashboardColors.elevated,
  level3: DashboardColors.highlight,
} as const;

/** Semantic colours used by dashboard components. */
export const DashboardSemantics = {
  accent: DashboardColors.primaryAccent,
  accentSoft: DashboardColors.primaryAccentSoft,
  secondaryAccent: DashboardColors.secondaryAccent,
  text: DashboardColors.text,
  textSecondary: DashboardColors.textSecondary,
  textMuted: DashboardColors.textMuted,
  textDisabled: DashboardColors.textMuted,
  border: DashboardColors.divider,
  divider: DashboardColors.divider,
  track: DashboardColors.track,
  success: DashboardColors.success,
  warning: DashboardColors.warning,
  error: DashboardColors.error,
  neutral: DashboardColors.textSecondary,
} as const;

/**
 * Status colours. Each is paired with a text label and a dot so status is
 * never conveyed by colour alone. Archived uses a dedicated muted slate that
 * stays above the small-text contrast threshold.
 */
export const DashboardStatusColors = {
  selected: DashboardColors.textSecondary,
  active: DashboardColors.primaryAccent,
  paused: DashboardColors.warning,
  completed: DashboardColors.success,
  archived: DashboardColors.statusArchived,
} as const;

/**
 * Priority colours. These deliberately do not reuse any status colour, so a
 * priority pill can never be mistaken for a status pill.
 */
export const DashboardPriorityColors = {
  low: DashboardColors.priorityLow,
  medium: DashboardColors.priorityMedium,
  high: DashboardColors.priorityHigh,
} as const;

/** Corner radii, all backed by the shared radius scale. */
export const DashboardRadii = {
  hero: Radius['3xl'],
  card: Radius['2xl'],
  tile: Radius.xl,
  control: Radius.lg,
  input: Radius.md,
  badge: Radius.full,
} as const;

/** Border widths used by dashboard surfaces and controls. */
export const DashboardBorders = {
  hairline: 1,
  node: 2,
} as const;

/**
 * Exceptional control dimensions. The badge inset is intentionally 2px: it is
 * the optical inset that keeps compact pills tight around 12px text without
 * falling below the accessible text size.
 */
export const DashboardControl = {
  badgePaddingVertical: Spacing.xxs,
} as const;

/**
 * Shadow specifications. React Native exposes shadow opacity, radius and
 * offset but has no spread property, so `spread` is documented as 0 for
 * platforms that support it and omitted from the native style objects.
 */
export const DashboardShadowSpec = {
  card: {
    color: '#020A14',
    opacity: 0.35,
    offsetX: 0,
    offsetY: 14,
    blur: 24,
    spread: 0,
    elevation: 6,
  },
  hero: {
    color: '#020A14',
    opacity: 0.45,
    offsetX: 0,
    offsetY: 18,
    blur: 30,
    spread: 0,
    elevation: 8,
  },
  button: {
    color: DashboardColors.primaryAccent,
    opacity: 0.4,
    offsetX: 0,
    offsetY: 8,
    blur: 16,
    spread: 0,
    elevation: 4,
  },
  focus: {
    color: DashboardColors.primaryAccent,
    opacity: 0.6,
    offsetX: 0,
    offsetY: 0,
    blur: 14,
    spread: 0,
    elevation: 0,
  },
} as const;

type ShadowSpec = {
  color: string;
  opacity: number;
  offsetX: number;
  offsetY: number;
  blur: number;
  spread: number;
  elevation: number;
};

function toNativeShadow(spec: ShadowSpec) {
  return {
    shadowColor: spec.color,
    shadowOpacity: spec.opacity,
    shadowOffset: { width: spec.offsetX, height: spec.offsetY },
    shadowRadius: spec.blur,
    elevation: spec.elevation,
  };
}

/** Native shadow styles derived from the shadow specification. */
export const DashboardShadows = {
  card: toNativeShadow(DashboardShadowSpec.card),
  hero: toNativeShadow(DashboardShadowSpec.hero),
  button: toNativeShadow(DashboardShadowSpec.button),
  focus: toNativeShadow(DashboardShadowSpec.focus),
} as const;

/**
 * Gaming-inspired visual dimensions.
 *
 * These are structural dimensions for the command-centre language: orbital
 * nodes, journey rails, trajectory markers, and empty-state signals. They are
 * deliberately separate from `DashboardIconSize` so the existing icon scale
 * remains stable.
 */
export const DashboardVisuals = {
  sigil: 26,
  sigilCore: 8,
  sigilOrbit: 36,
  commandSigil: 66,
  commandOrbit: 88,
  commandOrbitAlt: 108,
  commandCore: 28,
  commandCoreInner: 10,
  sectionNode: 10,
  sectionNodeCore: 4,
  categoryNode: 46,
  categoryOrbit: 60,
  categoryNodeLarge: 58,
  categoryOrbitLarge: 76,
  categoryOrbitDot: 5,
  categoryCore: 34,
  priorityBarWidth: 3,
  priorityBarHeights: [6, 9, 12],
  priorityBarGap: 3,
  trajectoryNode: 7,
  trajectoryTarget: 10,
  trajectorySignal: 5,
  heroTrackNode: 15,
  heroTrackCore: 5,
  heroTrackLine: 2,
  journeyNode: 40,
  journeyNodeCore: 14,
  journeyNodeRing: 2,
  journeyRail: 2,
  journeyPanelMinHeight: 132,
  journeySegment: 4,
  journeySegmentGap: 3,
  capacityGauge: 78,
  capacityGaugeInner: 62,
  capacityGaugeCore: 34,
  capacityTick: 2,
  capacityTickLength: 7,
  insightCore: 42,
  insightCoreInner: 12,
  insightOrbit: 74,
  insightOrbitAlt: 98,
  insightScan: 1,
  anchorOrbit: 180,
  anchorOrbitAlt: 130,
  anchorMetaWidth: 176,
  emptySignal: 40,
  emptySignalCore: 8,
  buttonArrow: 12,
} as const;

/** Icon and ornament dimensions. */
export const DashboardIconSize = {
  mark: 12,
  dot: 6,
  statusDot: 6,
  monogram: 38,
  node: 34,
  avatar: 46,
  avatarRing: 2,
  loadingRing: 72,
  loadingCore: 68,
  insightPanel: 110,
  errorMark: 36,
  orb: 150,
  orbRing: 68,
  ornamentLarge: 280,
  ornamentSmall: 170,
  ornamentGlow: 200,
  connector: 40,
  connectorDot: 4,
  connectorGap: 4,
  marker: 30,
  spine: 3,
} as const;

/**
 * Decorative placement tokens. These are the only sanctioned positions for
 * the ambient backdrop and hero rings; components must not invent offsets.
 */
export const DashboardOrnaments = {
  backdropTop: { size: 520, top: -300, right: -180 },
  backdropMiddle: { size: 460, top: 320, left: -280 },
  heroRingLarge: { size: DashboardIconSize.ornamentLarge, top: -120, right: -80 },
  heroRingSmall: { size: DashboardIconSize.ornamentSmall, top: -60, right: -20 },
  heroGlow: { size: DashboardIconSize.ornamentGlow, top: -110, right: -40 },
  insightDots: [
    { top: '14%', left: '18%', size: 6 },
    { top: '34%', left: '72%', size: 8 },
    { top: '68%', left: '26%', size: 5 },
    { top: '74%', left: '64%', size: 7 },
    { top: '22%', left: '46%', size: 5 },
    { top: '52%', left: '86%', size: 4 },
  ],
} as const;

/** Motion durations for pressed / focus feedback. */
export const DashboardMotion = {
  fast: 120,
  base: 180,
  slow: 240,
  pressedScale: 0.985,
  hoverLift: 2,
  focusScale: 1.01,
} as const;

/** Interaction opacity states shared by dashboard controls. */
export const DashboardOpacity = {
  pressed: 0.9,
  disabled: 0.55,
  decorativeMuted: 0.55,
} as const;

/** Easing curves for any future dashboard transitions. */
export const DashboardEasing = {
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  emphasized: 'cubic-bezier(0.2, 0, 0, 1)',
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
} as const;

/** Letter-spacing tokens for the dashboard type system. */
export const DashboardTracking = {
  eyebrow: 2,
  brand: 4,
  category: 0.6,
  endpoint: 1,
} as const;

/**
 * Dashboard typography scale. Every role names its family, size, line height,
 * weight, letter spacing, transform and intended usage. The shared Elixer font
 * family is the platform system font (`System`), which supports 400-700.
 */
export const DashboardTypography = {
  brand: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: DashboardTracking.brand,
    textTransform: 'uppercase',
  },
  eyebrow: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: DashboardTracking.eyebrow,
    textTransform: 'uppercase',
  },
  greeting: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize['2xl'],
    lineHeight: Typography.lineHeight['2xl'],
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: -0.4,
    textTransform: 'none',
  },
  hero: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize['4xl'],
    lineHeight: Typography.lineHeight['4xl'],
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: -0.6,
    textTransform: 'none',
  },
  heroCompact: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize['3xl'],
    lineHeight: Typography.lineHeight['3xl'],
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: -0.6,
    textTransform: 'none',
  },
  section: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize['2xl'],
    lineHeight: Typography.lineHeight['2xl'],
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: -0.3,
    textTransform: 'none',
  },
  cardTitle: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.lg,
    lineHeight: Typography.lineHeight.lg,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: -0.2,
    textTransform: 'none',
  },
  body: {
    fontFamily: Typography.fontFamily.regular,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.regular,
    letterSpacing: 0,
    textTransform: 'none',
  },
  bodyStrong: {
    fontFamily: Typography.fontFamily.semibold,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.semibold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  supporting: {
    fontFamily: Typography.fontFamily.regular,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.regular,
    letterSpacing: 0,
    textTransform: 'none',
  },
  caption: {
    fontFamily: Typography.fontFamily.regular,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.regular,
    letterSpacing: 0,
    textTransform: 'none',
  },
  metadata: {
    fontFamily: Typography.fontFamily.medium,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.medium,
    letterSpacing: 0.3,
    textTransform: 'none',
  },
  chip: {
    fontFamily: Typography.fontFamily.semibold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.semibold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  category: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: DashboardTracking.category,
    textTransform: 'uppercase',
  },
  endpointLabel: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: DashboardTracking.endpoint,
    textTransform: 'uppercase',
  },
  endpointValue: {
    fontFamily: Typography.fontFamily.semibold,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.semibold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  button: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.md,
    lineHeight: Typography.lineHeight.md,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: 0.2,
    textTransform: 'none',
  },
  status: {
    fontFamily: Typography.fontFamily.semibold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.semibold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  action: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  numeric: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.md,
    lineHeight: Typography.lineHeight.md,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  node: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  monogram: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: 0.5,
    textTransform: 'none',
  },
  avatarInitials: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: 0.5,
    textTransform: 'none',
  },
  metric: {
    fontFamily: Typography.fontFamily.regular,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.regular,
    letterSpacing: 0,
    textTransform: 'none',
  },
  metricValue: {
    fontFamily: Typography.fontFamily.semibold,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.semibold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  note: {
    fontFamily: Typography.fontFamily.regular,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.regular,
    letterSpacing: 0,
    textTransform: 'none',
  },
  emptyTitle: {
    fontFamily: Typography.fontFamily.semibold,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.semibold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  emptyBody: {
    fontFamily: Typography.fontFamily.regular,
    fontSize: Typography.fontSize.sm,
    lineHeight: Typography.lineHeight.sm,
    fontWeight: Typography.fontWeight.regular,
    letterSpacing: 0,
    textTransform: 'none',
  },
  journeyLabel: {
    fontFamily: Typography.fontFamily.semibold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.semibold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  journeyLabelCurrent: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.bold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  legend: {
    fontFamily: Typography.fontFamily.semibold,
    fontSize: Typography.fontSize.xs,
    lineHeight: Typography.lineHeight.xs,
    fontWeight: Typography.fontWeight.semibold,
    letterSpacing: 0,
    textTransform: 'capitalize',
  },
} as const;

/** Canonical gradients, built only from brand tokens. */
export const DashboardGradients = {
  backdrop: [
    DashboardColors.secondaryBackground,
    DashboardColors.background,
  ],
  hero: [
    DashboardColors.elevated,
    DashboardColors.card,
    DashboardColors.secondaryBackground,
  ],
  command: [
    DashboardColors.secondaryBackground,
    DashboardColors.card,
  ],
  accent: [
    DashboardColors.primaryAccent,
    DashboardColors.primaryAccentSoft,
  ],
  brand: [
    DashboardColors.primaryAccent,
    DashboardColors.secondaryAccent,
  ],
  complete: [
    DashboardColors.success,
    DashboardColors.primaryAccentSoft,
  ],
  current: [
    DashboardColors.primaryAccent,
    DashboardColors.secondaryAccent,
  ],
} as const;

/**
 * Category identities for the canonical POI catalogue categories. They use a
 * dedicated category palette so category colour never collides with a status
 * or priority colour.
 */
export const DashboardCategoryColors = {
  'Health & Wellness': DashboardColors.categoryHealth,
  'Physical Development': DashboardColors.categoryPhysical,
  'Knowledge Development': DashboardColors.categoryKnowledge,
  'Mental Development': DashboardColors.categoryMental,
  Education: DashboardColors.categoryEducation,
  'Financial Development': DashboardColors.categoryFinancial,
} as const;

export function getCategoryColor(category?: string | null): string {
  const key = category?.trim();

  if (key && key in DashboardCategoryColors) {
    return DashboardCategoryColors[
      key as keyof typeof DashboardCategoryColors
    ];
  }

  return DashboardColors.textSecondary;
}

/** Layout rules shared by every responsive breakpoint. */
export const DashboardLayout = {
  desktopMaxWidth: 1200,
  tabletMaxWidth: 880,
  minTouchTarget: 44,
  heroActionHeight: Spacing['5xl'],
  heroCommandWidth: 300,
  gridGap: Spacing.lg,
  desktopColumns: 3,
  tabletColumns: 2,
  phoneColumns: 1,
  oneColumnWidth: '100%',
  twoColumnWidth: '48.5%',
  threeColumnWidth: '31.8%',
  supportingThreeColumnWidth: '32%',
  supportingTwoColumnWidth: '48.5%',
} as const;
