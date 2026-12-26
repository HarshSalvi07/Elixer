import type { ViewStyle } from 'react-native';

import { DASHBOARD_TRANSITION_PROPERTIES } from '@/components/dashboard/dashboardTransition';
import { DashboardMotion } from '@/theme/dashboard.design';

/**
 * Native platforms keep the existing instantaneous Pressable feedback. The
 * web implementation lives in `useDashboardTransitions.web.ts`.
 */
export function useDashboardTransitions(
  _properties: readonly string[] = DASHBOARD_TRANSITION_PROPERTIES,
  _duration: number = DashboardMotion.base,
): ViewStyle | undefined {
  return undefined;
}
