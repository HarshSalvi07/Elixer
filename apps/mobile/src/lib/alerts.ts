import { Alert, Platform } from 'react-native';

export type ElixerAlertButton = {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
};

export function showAlert(
  title: string,
  message?: string,
  buttons?: ElixerAlertButton[],
) {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }

  if (typeof window === 'undefined') return;

  const content = [title, message].filter(Boolean).join('\n\n');

  if (!buttons || buttons.length === 0) {
    window.alert(content);
    return;
  }

  if (buttons.length === 1) {
    window.alert(content);
    buttons[0].onPress?.();
    return;
  }

  const confirmButton = [...buttons]
    .reverse()
    .find((button) => button.style !== 'cancel');
  const cancelButton = buttons.find((button) => button.style === 'cancel');

  if (!cancelButton) {
    window.alert(content);
    confirmButton?.onPress?.();
    return;
  }

  if (window.confirm(content)) {
    confirmButton?.onPress?.();
  } else {
    cancelButton.onPress?.();
  }
}
