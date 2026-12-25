/// <reference types="jest" />

import { DashboardColors } from '@/theme/colors';
import {
  DashboardBorders,
  DashboardCategoryColors,
  DashboardEasing,
  DashboardIconSize,
  DashboardLayout,
  DashboardMotion,
  DashboardOpacity,
  DashboardOrnaments,
  DashboardPriorityColors,
  DashboardRadii,
  DashboardShadowSpec,
  DashboardShadows,
  DashboardStatusColors,
  DashboardTypography,
  DashboardTracking,
  DashboardVisuals,
  getCategoryColor,
} from '@/theme/dashboard.design';
import { Radius } from '@/theme/radius';
import { Spacing } from '@/theme/spacing';
import { Typography } from '@/theme/typography';

describe('dashboard palette', () => {
  it('preserves the approved surface and brand values', () => {
    expect(DashboardColors.background).toBe('#071426');
    expect(DashboardColors.secondaryBackground).toBe('#0B1C30');
    expect(DashboardColors.card).toBe('#10243B');
    expect(DashboardColors.elevated).toBe('#16304B');
    expect(DashboardColors.highlight).toBe('rgba(243, 247, 252, 0.08)');
    expect(DashboardColors.primaryAccent).toBe('#19D8E8');
    expect(DashboardColors.primaryAccentSoft).toBe('#3AD9C0');
    expect(DashboardColors.secondaryAccent).toBe('#7965F5');
    expect(DashboardColors.brandBlue).toBe('#5B9DFF');
  });

  it('preserves the approved text and status values', () => {
    expect(DashboardColors.text).toBe('#F3F7FC');
    expect(DashboardColors.textSecondary).toBe('#A9BED5');
    expect(DashboardColors.textMuted).toBe('#70869E');
    expect(DashboardColors.success).toBe('#35D6A0');
    expect(DashboardColors.warning).toBe('#F3B95F');
    expect(DashboardColors.error).toBe('#F27683');
  });

  it('keeps every category colour out of the status palette', () => {
    const statusValues = new Set<string>(Object.values(DashboardStatusColors));

    for (const colour of Object.values(DashboardCategoryColors)) {
      expect(statusValues.has(colour)).toBe(false);
    }
  });

  it('keeps every priority colour out of the status palette', () => {
    const statusValues = new Set<string>(Object.values(DashboardStatusColors));

    for (const colour of Object.values(DashboardPriorityColors)) {
      expect(statusValues.has(colour)).toBe(false);
    }
  });

  it('keeps category, priority and status values internally distinct', () => {
    const categoryValues = Object.values(DashboardCategoryColors);
    const priorityValues = Object.values(DashboardPriorityColors);

    expect(new Set(categoryValues).size).toBe(categoryValues.length);
    expect(new Set(priorityValues).size).toBe(priorityValues.length);
    expect(new Set(Object.values(DashboardStatusColors)).size).toBe(
      Object.values(DashboardStatusColors).length,
    );
  });

  it('resolves known categories and falls back for unknown ones', () => {
    expect(getCategoryColor('Health & Wellness')).toBe(
      DashboardColors.categoryHealth,
    );
    expect(getCategoryColor(' Financial Development ')).toBe(
      DashboardColors.categoryFinancial,
    );
    expect(getCategoryColor('Unknown domain')).toBe(
      DashboardColors.textSecondary,
    );
    expect(getCategoryColor(null)).toBe(DashboardColors.textSecondary);
  });
});

describe('dashboard shape and spacing tokens', () => {
  it('uses only the approved dashboard radii', () => {
    expect(DashboardRadii).toEqual({
      hero: 32,
      card: 24,
      tile: 20,
      control: 16,
      input: 12,
      badge: Radius.full,
    });
  });

  it('uses the approved icon dimensions', () => {
    expect(DashboardIconSize.node).toBe(34);
    expect(DashboardIconSize.monogram).toBe(38);
    expect(DashboardIconSize.avatar).toBe(46);
    expect(DashboardIconSize.mark).toBe(12);
    expect(DashboardIconSize.statusDot).toBe(6);
    expect(DashboardIconSize.spine).toBe(3);
  });

  it('uses the approved spacing values inside the dashboard', () => {
    expect(DashboardLayout.gridGap).toBe(Spacing.lg);
    expect(DashboardLayout.gridGap).toBe(16);
    expect(DashboardLayout.minTouchTarget).toBe(44);
    expect(DashboardBorders.hairline).toBe(1);
    expect(DashboardBorders.node).toBe(2);
  });

  it('uses the approved responsive layout limits', () => {
    expect(DashboardLayout.desktopMaxWidth).toBe(1200);
    expect(DashboardLayout.tabletMaxWidth).toBe(880);
    expect(DashboardLayout.desktopColumns).toBe(3);
    expect(DashboardLayout.tabletColumns).toBe(2);
    expect(DashboardLayout.phoneColumns).toBe(1);
    expect(DashboardLayout.oneColumnWidth).toBe('100%');
    expect(DashboardLayout.twoColumnWidth).toBe('48.5%');
    expect(DashboardLayout.threeColumnWidth).toBe('31.8%');
  });

  it('uses the approved tracking values', () => {
    expect(DashboardTracking.eyebrow).toBe(2);
    expect(DashboardTracking.brand).toBe(4);
    expect(DashboardTracking.category).toBe(0.6);
    expect(DashboardTracking.endpoint).toBe(1);
  });

  it('centralizes decorative placement', () => {
    expect(DashboardOrnaments.backdropTop.size).toBe(520);
    expect(DashboardOrnaments.backdropMiddle.size).toBe(460);
    expect(DashboardOrnaments.insightDots).toHaveLength(6);
  });

  it('centralizes the gaming visual dimensions', () => {
    expect(DashboardVisuals.categoryNode).toBe(46);
    expect(DashboardVisuals.journeyNode).toBe(40);
    expect(DashboardVisuals.journeyPanelMinHeight).toBe(132);
    expect(DashboardVisuals.priorityBarHeights).toHaveLength(3);
    expect(DashboardVisuals.anchorMetaWidth).toBe(176);
    expect(DashboardLayout.heroCommandWidth).toBe(300);
    expect(DashboardLayout.heroActionHeight).toBe(48);
  });
});

describe('dashboard motion tokens', () => {
  it('uses the approved durations and pressed scale', () => {
    expect(DashboardMotion.fast).toBe(120);
    expect(DashboardMotion.base).toBe(180);
    expect(DashboardMotion.slow).toBe(240);
    expect(DashboardMotion.pressedScale).toBe(0.985);
    expect(DashboardMotion.hoverLift).toBe(2);
    expect(DashboardMotion.focusScale).toBe(1.01);
  });

  it('defines easing curves centrally', () => {
    expect(DashboardEasing.standard).toBe('cubic-bezier(0.2, 0, 0, 1)');
    expect(DashboardEasing.emphasized).toBe('cubic-bezier(0.2, 0, 0, 1)');
    expect(DashboardEasing.exit).toBe('cubic-bezier(0.4, 0, 1, 1)');
  });

  it('centralizes interaction opacity states', () => {
    expect(DashboardOpacity.pressed).toBe(0.9);
    expect(DashboardOpacity.disabled).toBe(0.55);
    expect(DashboardOpacity.decorativeMuted).toBe(0.55);
  });
});

describe('dashboard shadow tokens', () => {
  it('documents every shadow value including zero spread', () => {
    expect(DashboardShadowSpec.card).toEqual({
      color: '#020A14',
      opacity: 0.35,
      offsetX: 0,
      offsetY: 14,
      blur: 24,
      spread: 0,
      elevation: 6,
    });
    expect(DashboardShadowSpec.hero).toEqual({
      color: '#020A14',
      opacity: 0.45,
      offsetX: 0,
      offsetY: 18,
      blur: 30,
      spread: 0,
      elevation: 8,
    });
    expect(DashboardShadowSpec.button).toEqual({
      color: DashboardColors.primaryAccent,
      opacity: 0.4,
      offsetX: 0,
      offsetY: 8,
      blur: 16,
      spread: 0,
      elevation: 4,
    });
    expect(DashboardShadowSpec.focus).toEqual({
      color: DashboardColors.primaryAccent,
      opacity: 0.6,
      offsetX: 0,
      offsetY: 0,
      blur: 14,
      spread: 0,
      elevation: 0,
    });
  });

  it('derives native shadow styles from the specification', () => {
    expect(DashboardShadows.card).toEqual({
      shadowColor: '#020A14',
      shadowOpacity: 0.35,
      shadowOffset: { width: 0, height: 14 },
      shadowRadius: 24,
      elevation: 6,
    });
    expect(DashboardShadows.focus.shadowRadius).toBe(14);
  });
});

describe('dashboard typography scale', () => {
  const roles = [
    { role: 'hero', fontSize: 36, lineHeight: 44, weight: '700' },
    { role: 'greeting', fontSize: 24, lineHeight: 32, weight: '700' },
    { role: 'section', fontSize: 24, lineHeight: 32, weight: '700' },
    { role: 'cardTitle', fontSize: 18, lineHeight: 28, weight: '700' },
    { role: 'body', fontSize: 14, lineHeight: 20, weight: '400' },
    { role: 'supporting', fontSize: 14, lineHeight: 20, weight: '400' },
    { role: 'metadata', fontSize: 12, lineHeight: 16, weight: '500' },
    { role: 'button', fontSize: 16, lineHeight: 24, weight: '700' },
    { role: 'status', fontSize: 12, lineHeight: 16, weight: '600' },
    { role: 'numeric', fontSize: 16, lineHeight: 24, weight: '700' },
    { role: 'emptyTitle', fontSize: 14, lineHeight: 20, weight: '600' },
    { role: 'emptyBody', fontSize: 14, lineHeight: 20, weight: '400' },
  ] as const;

  it.each(roles)(
    'defines the $role role with the approved family and metrics',
    ({ role, fontSize, lineHeight, weight }) => {
      const token = DashboardTypography[role];

      expect(Object.values(Typography.fontFamily)).toContain(token.fontFamily);
      expect(token.fontSize).toBe(fontSize);
      expect(token.lineHeight).toBe(lineHeight);
      expect(token.fontWeight).toBe(weight);
      expect(typeof token.letterSpacing).toBe('number');
      expect(typeof token.textTransform).toBe('string');
    },
  );

  it('defines an uppercase eyebrow and category treatment', () => {
    expect(DashboardTypography.eyebrow.textTransform).toBe('uppercase');
    expect(DashboardTypography.eyebrow.letterSpacing).toBe(2);
    expect(DashboardTypography.category.textTransform).toBe('uppercase');
    expect(DashboardTypography.category.letterSpacing).toBe(0.6);
  });

  it('defines a compact hero for phone widths', () => {
    expect(DashboardTypography.heroCompact.fontSize).toBe(30);
    expect(DashboardTypography.heroCompact.lineHeight).toBe(38);
  });
});
