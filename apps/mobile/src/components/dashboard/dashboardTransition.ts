import type { ViewStyle } from 'react-native';

import { DashboardEasing, DashboardMotion } from '@/theme/dashboard.design';

export const DASHBOARD_TRANSITION_PROPERTIES = [
  'background-color',
  'border-color',
  'color',
  'opacity',
  'transform',
  'box-shadow',
] as const;

type DashboardTransitionStyle = ViewStyle & {
  transitionProperty: string;
  transitionDuration: string;
  transitionTimingFunction: string;
};

export function getDashboardTransitionStyle(
  reducedMotion: boolean,
  properties: readonly string[] = DASHBOARD_TRANSITION_PROPERTIES,
  duration: number = DashboardMotion.base,
): DashboardTransitionStyle | undefined {
  if (reducedMotion) {
    return undefined;
  }

  return {
    transitionProperty: properties.join(', '),
    transitionDuration: `${duration}ms`,
    transitionTimingFunction: DashboardEasing.standard,
  } as DashboardTransitionStyle;
}
