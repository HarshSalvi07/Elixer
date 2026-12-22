import type { ViewStyle } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import {
  DASHBOARD_TRANSITION_PROPERTIES,
  getDashboardTransitionStyle,
} from '@/components/dashboard/dashboardTransition';
import { DashboardMotion } from '@/theme/dashboard.design';

/**
 * Web-only timed transitions. Reduced-motion users receive the same final
 * states without interpolation.
 */
export function useDashboardTransitions(
  properties: readonly string[] = DASHBOARD_TRANSITION_PROPERTIES,
  duration: number = DashboardMotion.base,
): ViewStyle | undefined {
  const reducedMotion = useReducedMotion();

  return getDashboardTransitionStyle(reducedMotion, properties, duration);
}
