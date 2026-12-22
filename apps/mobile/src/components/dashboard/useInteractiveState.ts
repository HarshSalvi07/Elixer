import { useCallback, useState } from 'react';

/**
 * Tracks hover and keyboard-focus state for Pressable-based dashboard controls.
 * Pressed state is already provided by Pressable's style callback; this hook
 * adds the remaining web/desktop affordances.
 */
export function useInteractiveState() {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  const onHoverIn = useCallback(() => setHovered(true), []);
  const onHoverOut = useCallback(() => setHovered(false), []);
  const onFocus = useCallback(() => setFocused(true), []);
  const onBlur = useCallback(() => setFocused(false), []);

  return {
    hovered,
    focused,
    active: hovered || focused,
    handlers: { onHoverIn, onHoverOut, onFocus, onBlur },
  };
}
