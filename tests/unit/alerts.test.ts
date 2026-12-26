import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  nativeAlert: vi.fn(),
  platform: { OS: 'web' },
}));

vi.mock('react-native', () => ({
  Alert: { alert: mocks.nativeAlert },
  Platform: mocks.platform,
}));

import { showAlert } from '@/lib/alerts';

describe('showAlert', () => {
  let browserAlert: ReturnType<typeof vi.fn>;
  let browserConfirm: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.platform.OS = 'web';
    browserAlert = vi.fn();
    browserConfirm = vi.fn();
    vi.stubGlobal('window', {
      alert: browserAlert,
      confirm: browserConfirm,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps native Alert.alert behavior on native platforms', () => {
    mocks.platform.OS = 'ios';
    const onPress = vi.fn();
    const buttons = [{ text: 'OK', onPress }];

    showAlert('Saved', 'Changes stored.', buttons);

    expect(mocks.nativeAlert).toHaveBeenCalledWith('Saved', 'Changes stored.', buttons);
    expect(browserAlert).not.toHaveBeenCalled();
  });

  it('uses a browser alert for web messages and runs the confirmation callback', () => {
    const onPress = vi.fn();

    showAlert('Draft saved', 'Your draft is safe.', [{ text: 'OK', onPress }]);

    expect(browserAlert).toHaveBeenCalledWith('Draft saved\n\nYour draft is safe.');
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(mocks.nativeAlert).not.toHaveBeenCalled();
  });

  it('runs the confirm callback when a web confirmation is accepted', () => {
    browserConfirm.mockReturnValue(true);
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    showAlert('Confirm workload?', 'Save this plan.', [
      { text: 'Cancel', style: 'cancel', onPress: onCancel },
      { text: 'Confirm', style: 'destructive', onPress: onConfirm },
    ]);

    expect(browserConfirm).toHaveBeenCalledWith('Confirm workload?\n\nSave this plan.');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('runs the cancel callback when a web confirmation is dismissed', () => {
    browserConfirm.mockReturnValue(false);
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    showAlert('Confirm workload?', 'Save this plan.', [
      { text: 'Cancel', style: 'cancel', onPress: onCancel },
      { text: 'Confirm', style: 'destructive', onPress: onConfirm },
    ]);

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('does nothing when no browser window exists', () => {
    vi.stubGlobal('window', undefined);

    expect(() => showAlert('Title', 'Message')).not.toThrow();
    expect(browserAlert).not.toHaveBeenCalled();
    expect(mocks.nativeAlert).not.toHaveBeenCalled();
  });
});
