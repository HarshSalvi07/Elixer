/// <reference types="jest" />

import {
  DASHBOARD_TRANSITION_PROPERTIES,
  getDashboardTransitionStyle,
} from '@/components/dashboard/dashboardTransition';
import { DashboardEasing, DashboardMotion } from '@/theme/dashboard.design';

describe('dashboard timed transitions', () => {
  it('emits token-driven CSS transition properties', () => {
    const style = getDashboardTransitionStyle(false);

    expect(style).toBeDefined();
    expect(style?.transitionProperty).toBe(
      DASHBOARD_TRANSITION_PROPERTIES.join(', '),
    );
    expect(style?.transitionDuration).toBe(
      `${DashboardMotion.base}ms`,
    );
    expect(style?.transitionTimingFunction).toBe(
      DashboardEasing.standard,
    );
  });

  it('supports a focused property set and custom duration', () => {
    const style = getDashboardTransitionStyle(
      false,
      ['opacity', 'transform'],
      DashboardMotion.fast,
    );

    expect(style?.transitionProperty).toBe('opacity, transform');
    expect(style?.transitionDuration).toBe(
      `${DashboardMotion.fast}ms`,
    );
  });

  it('removes timed interpolation when reduced motion is enabled', () => {
    expect(getDashboardTransitionStyle(true)).toBeUndefined();
  });
});
