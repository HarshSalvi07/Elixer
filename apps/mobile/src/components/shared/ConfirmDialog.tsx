import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import {
  DashboardBorders,
  DashboardRadii,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type ConfirmDialogProps = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Not now',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { dashboard, spacing } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <Pressable
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={onCancel}
        />

        <View
          testID="confirm-dialog"
          style={[
            styles.card,
            {
              backgroundColor: dashboard.card,
              borderColor: dashboard.divider,
              borderRadius: DashboardRadii.card,
              padding: spacing['2xl'],
              gap: spacing.md,
            },
          ]}
        >
          <Text
            style={[
              DashboardTypography.cardTitle,
              { color: dashboard.text },
            ]}
          >
            {title}
          </Text>

          <Text
            style={[
              DashboardTypography.body,
              { color: dashboard.textSecondary },
            ]}
          >
            {message}
          </Text>

          <View style={[styles.actions, { gap: spacing.md }]}>
            <View style={styles.action}>
              <DashboardButton
                title={cancelLabel}
                variant="secondary"
                onPress={onCancel}
                disabled={loading}
              />
            </View>

            <View style={styles.action}>
              <DashboardButton
                title={confirmLabel}
                onPress={onConfirm}
                loading={loading}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 10, 20, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    borderWidth: DashboardBorders.hairline,
  },
  actions: {
    flexDirection: 'row',
    marginTop: 4,
  },
  action: {
    flex: 1,
  },
});
