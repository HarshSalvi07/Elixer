import type {
  CoinTransactionType,
  ProtectedBreakStatus,
  TodayStatus,
} from '@/services/coins/coins.types';

const WEEKDAY_LABELS = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const;

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type StatusPillTone = 'success' | 'accent' | 'warning' | 'muted';

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== 'string') {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function getClientTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;

    if (resolved && isValidTimeZone(resolved)) {
      return resolved;
    }
  } catch {
    // Fall through to UTC when Intl timezone data is unavailable.
  }

  return 'UTC';
}

export function getIsoDateInTimeZone(
  dateInput: Date | string,
  timeZone: string,
): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const safeTimeZone = isValidTimeZone(timeZone) ? timeZone : 'UTC';

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);

    const year = parts.find((part) => part.type === 'year')?.value;
    const month = parts.find((part) => part.type === 'month')?.value;
    const day = parts.find((part) => part.type === 'day')?.value;

    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fall through to UTC formatting.
  }

  return date.toISOString().slice(0, 10);
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime())) {
    return false;
  }

  return parsed.toISOString().slice(0, 10) === value;
}

export function addDaysIso(isoDate: string, days: number): string {
  const parsed = new Date(`${isoDate}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export function getWeekStartIsoDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00.000Z`);
  const dayOfWeek = parsed.getUTCDay();
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  return addDaysIso(isoDate, -daysSinceMonday);
}

export function daysBetweenIsoDates(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00.000Z`).getTime();
  const to = new Date(`${toIso}T00:00:00.000Z`).getTime();
  return Math.round((to - from) / 86_400_000);
}

export function formatIsoDateLabel(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) {
    return isoDate;
  }

  const parsed = new Date(`${isoDate}T00:00:00.000Z`);

  return `${WEEKDAY_LABELS[parsed.getUTCDay()]}, ${
    MONTH_LABELS[parsed.getUTCMonth()]
  } ${parsed.getUTCDate()}, ${parsed.getUTCFullYear()}`;
}

export function formatTimestampDateLabel(
  timestamp: string,
  timeZone: string,
): string {
  return formatIsoDateLabel(getIsoDateInTimeZone(timestamp, timeZone));
}

export function formatNumber(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded).toString();
  const withSeparators = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${withSeparators}`;
}

export function formatCoins(amount: number): string {
  return `${formatNumber(amount)} coins`;
}

export function formatSignedCoins(amount: number): string {
  const prefix = amount > 0 ? '+' : '';
  return `${prefix}${formatNumber(amount)}`;
}

export function getRelativeExpiryLabel(
  expiresAt: string,
  localTodayIso: string,
  timeZone: string,
): string {
  const expiryIso = getIsoDateInTimeZone(expiresAt, timeZone);

  if (!expiryIso) {
    return 'Expiry date unavailable';
  }

  const days = daysBetweenIsoDates(localTodayIso, expiryIso);

  if (days < 0) {
    return 'Expired';
  }

  if (days === 0) {
    return 'Expires today';
  }

  if (days === 1) {
    return 'Expires tomorrow';
  }

  return `Expires in ${days} days`;
}

export function getFutureDateOptions(
  localTodayIso: string,
  count = 7,
): string[] {
  return Array.from({ length: count }, (_, index) =>
    addDaysIso(localTodayIso, index + 1),
  );
}

export function getScheduleDateError(
  selectedDate: string,
  localTodayIso: string,
): string | null {
  if (!isValidIsoDate(selectedDate)) {
    return 'Enter a valid date in YYYY-MM-DD format.';
  }

  if (selectedDate <= localTodayIso) {
    return 'Choose a future date for a scheduled break.';
  }

  return null;
}

export function getPurchaseBlockReason(input: {
  balance: number;
  priceCoins: number;
  weeklyRemaining: number;
}): string | null {
  if (input.weeklyRemaining <= 0) {
    return 'You have reached the weekly limit of protected break days.';
  }

  if (input.balance < input.priceCoins) {
    return `You need ${formatCoins(
      input.priceCoins,
    )} to purchase a protected break day.`;
  }

  return null;
}

export function getRemainingBalanceAfterPurchase(
  balance: number,
  priceCoins: number,
): number {
  return Math.max(balance - priceCoins, 0);
}

const TRANSACTION_TYPE_LABELS: Record<CoinTransactionType, string> = {
  mandatory_task_reward: 'Mandatory task reward',
  optional_task_reward: 'Optional task reward',
  protected_break_purchase: 'Protected break purchase',
  protected_break_refund: 'Protected break refund',
  refund_expired_coins: 'Expired refund coins',
  coin_expiry: 'Coin expiry',
};

export function getTransactionTypeLabel(type: CoinTransactionType): string {
  return TRANSACTION_TYPE_LABELS[type] ?? 'Coin transaction';
}

const BREAK_STATUS_LABELS: Record<ProtectedBreakStatus, string> = {
  scheduled: 'Scheduled',
  used: 'Protected',
  cancelled: 'Cancelled',
};

export function getBreakStatusLabel(status: ProtectedBreakStatus): string {
  return BREAK_STATUS_LABELS[status] ?? 'Unknown';
}

const TODAY_STATUS_LABELS: Record<TodayStatus, string> = {
  maintained: 'Streak maintained',
  protected: 'Protected break',
  pending: 'Pending today',
  broken: 'Streak broken',
};

export function getTodayStatusLabel(status: TodayStatus): string {
  return TODAY_STATUS_LABELS[status] ?? 'Pending today';
}

const TODAY_STATUS_TONES: Record<TodayStatus, StatusPillTone> = {
  maintained: 'success',
  protected: 'accent',
  pending: 'warning',
  broken: 'muted',
};

export function getTodayStatusTone(status: TodayStatus): StatusPillTone {
  return TODAY_STATUS_TONES[status] ?? 'muted';
}

export function getCoinsErrorMessage(error: unknown): string {
  const rawMessage =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : typeof error === 'string'
        ? error
        : '';

  const message = rawMessage.toLowerCase();

  if (
    message.includes('authentication required') ||
    message.includes('must be signed in') ||
    message.includes('you can only manage your own')
  ) {
    return 'Please sign in again to continue.';
  }

  if (message.includes('invalid timezone')) {
    return 'Your device timezone is not supported. Please check your date and time settings.';
  }

  if (message.includes('weekly protected break limit')) {
    return 'You have reached the weekly limit of protected break days.';
  }

  if (message.includes('already exists for that date')) {
    return 'A protected break already exists for that date.';
  }

  if (message.includes('can no longer be cancelled')) {
    return 'This protected break can no longer be cancelled because its scheduled date has started.';
  }

  if (message.includes('protected break not found')) {
    return 'We could not find that protected break.';
  }

  if (message.includes('insufficient')) {
    return 'You do not have enough valid coins for a protected break day.';
  }

  if (message.includes('past date')) {
    return 'You cannot purchase a protected break for a past date.';
  }

  if (
    message.includes('this day is protected') ||
    message.includes('do not award coins on a protected break day')
  ) {
    return 'Today is a protected break day. Tasks do not award coins today.';
  }

  if (message.includes('only today')) {
    return "Only today's tasks can be completed.";
  }

  if (message.includes('task not found')) {
    return 'We could not find that task.';
  }

  if (message.includes('notification not found')) {
    return 'We could not find that notification.';
  }

  return 'Something went wrong. Please try again.';
}
