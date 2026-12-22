/// <reference types="jest" />

import {
  addDaysIso,
  formatCoins,
  formatIsoDateLabel,
  formatNumber,
  formatSignedCoins,
  formatTimestampDateLabel,
  getBreakStatusLabel,
  getCoinsErrorMessage,
  getFutureDateOptions,
  getIsoDateInTimeZone,
  getPurchaseBlockReason,
  getRelativeExpiryLabel,
  getRemainingBalanceAfterPurchase,
  getScheduleDateError,
  getTodayStatusLabel,
  getTodayStatusTone,
  getTransactionTypeLabel,
  getWeekStartIsoDate,
  isValidIsoDate,
  isValidTimeZone,
} from '@/services/coins/coins.domain';

describe('coins historical date and timezone helpers', () => {
  it('computes the local date across a UTC day boundary', () => {
    const timestamp = '2026-12-17T23:30:00.000Z';

    expect(getIsoDateInTimeZone(timestamp, 'Asia/Tokyo')).toBe('2026-12-18');
    expect(getIsoDateInTimeZone(timestamp, 'America/Los_Angeles')).toBe(
      '2026-12-17',
    );
    expect(getIsoDateInTimeZone(timestamp, 'UTC')).toBe('2026-12-17');
  });

  it('stays stable across a DST transition in the user timezone', () => {
    expect(
      getIsoDateInTimeZone('2026-03-08T06:30:00.000Z', 'America/New_York'),
    ).toBe('2026-03-08');

    expect(
      getIsoDateInTimeZone('2026-03-08T07:30:00.000Z', 'America/New_York'),
    ).toBe('2026-03-08');
  });

  it('falls back safely for invalid input', () => {
    expect(getIsoDateInTimeZone('not-a-date', 'UTC')).toBe('');
    expect(getIsoDateInTimeZone('2026-12-17T00:00:00.000Z', 'Bad/Zone')).toBe(
      '2026-12-17',
    );
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
  });
});

describe('coins calendar helpers', () => {
  it('uses Monday as the first day of the week', () => {
    expect(getWeekStartIsoDate('2026-12-14')).toBe('2026-12-14');
    expect(getWeekStartIsoDate('2026-12-17')).toBe('2026-12-14');
    expect(getWeekStartIsoDate('2026-12-20')).toBe('2026-12-14');
  });

  it('adds calendar days without time-of-day dependence', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('returns future date choices after the local date', () => {
    expect(getFutureDateOptions('2026-12-17', 3)).toEqual([
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
  });

  it('validates real ISO dates only', () => {
    expect(isValidIsoDate('2028-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('12-17-2026')).toBe(false);
  });

  it('rejects scheduled dates that are not future dates', () => {
    expect(getScheduleDateError('2026-12-17', '2026-12-17')).toBe(
      'Choose a future date for a scheduled break.',
    );
    expect(getScheduleDateError('2026-12-16', '2026-12-17')).toBe(
      'Choose a future date for a scheduled break.',
    );
    expect(getScheduleDateError('2026-12-18', '2026-12-17')).toBeNull();
    expect(getScheduleDateError('nope', '2026-12-17')).toBe(
      'Enter a valid date in YYYY-MM-DD format.',
    );
  });
});

describe('coins formatting and labels', () => {
  it('formats dates and timestamps using the supplied timezone', () => {
    expect(formatIsoDateLabel('2026-12-17')).toBe('Thu, Dec 17, 2026');
    expect(formatIsoDateLabel('invalid')).toBe('invalid');
    expect(
      formatTimestampDateLabel('2026-12-17T23:30:00.000Z', 'Asia/Tokyo'),
    ).toBe('Fri, Dec 18, 2026');
  });

  it('formats coin counts with separators and signs', () => {
    expect(formatNumber(12345)).toBe('12,345');
    expect(formatNumber(-1500)).toBe('-1,500');
    expect(formatCoins(300)).toBe('300 coins');
    expect(formatSignedCoins(50)).toBe('+50');
    expect(formatSignedCoins(-300)).toBe('-300');
  });

  it('describes expiry relative to the local calendar date', () => {
    expect(
      getRelativeExpiryLabel(
        '2026-12-18T18:29:59.000Z',
        '2026-12-17',
        'Asia/Kolkata',
      ),
    ).toBe('Expires tomorrow');

    expect(
      getRelativeExpiryLabel(
        '2026-12-17T18:29:59.000Z',
        '2026-12-17',
        'Asia/Kolkata',
      ),
    ).toBe('Expires today');

    expect(
      getRelativeExpiryLabel(
        '2026-12-20T18:29:59.000Z',
        '2026-12-17',
        'Asia/Kolkata',
      ),
    ).toBe('Expires in 3 days');

    expect(
      getRelativeExpiryLabel(
        '2026-12-16T18:29:59.000Z',
        '2026-12-17',
        'Asia/Kolkata',
      ),
    ).toBe('Expired');
  });

  it('maps status, transaction, and today labels', () => {
    expect(getBreakStatusLabel('scheduled')).toBe('Scheduled');
    expect(getBreakStatusLabel('used')).toBe('Protected');
    expect(getBreakStatusLabel('cancelled')).toBe('Cancelled');
    expect(getTransactionTypeLabel('mandatory_task_reward')).toBe(
      'Mandatory task reward',
    );
    expect(getTransactionTypeLabel('refund_expired_coins')).toBe(
      'Expired refund coins',
    );
    expect(getTodayStatusLabel('pending')).toBe('Pending today');
    expect(getTodayStatusTone('maintained')).toBe('success');
    expect(getTodayStatusTone('protected')).toBe('accent');
  });
});

describe('protected break purchase rules', () => {
  it('blocks on weekly limit before checking balance', () => {
    expect(
      getPurchaseBlockReason({
        balance: 0,
        priceCoins: 300,
        weeklyRemaining: 0,
      }),
    ).toBe('You have reached the weekly limit of protected break days.');
  });

  it('blocks on insufficient balance and allows affordable purchases', () => {
    expect(
      getPurchaseBlockReason({
        balance: 299,
        priceCoins: 300,
        weeklyRemaining: 2,
      }),
    ).toBe('You need 300 coins to purchase a protected break day.');

    expect(
      getPurchaseBlockReason({
        balance: 300,
        priceCoins: 300,
        weeklyRemaining: 1,
      }),
    ).toBeNull();
  });

  it('clamps the remaining balance preview at zero', () => {
    expect(getRemainingBalanceAfterPurchase(500, 300)).toBe(200);
    expect(getRemainingBalanceAfterPurchase(100, 300)).toBe(0);
  });
});

describe('getCoinsErrorMessage', () => {
  it('maps RPC errors to user-facing messages', () => {
    expect(
      getCoinsErrorMessage({ message: 'insufficient valid coins' }),
    ).toBe('You do not have enough valid coins for a protected break day.');
    expect(
      getCoinsErrorMessage({
        message: 'weekly protected break limit reached',
      }),
    ).toBe('You have reached the weekly limit of protected break days.');
    expect(
      getCoinsErrorMessage({
        message: 'tasks do not award coins on a protected break day',
      }),
    ).toBe('Today is a protected break day. Tasks do not award coins today.');
    expect(
      getCoinsErrorMessage({
        message: 'protected break can no longer be cancelled',
      }),
    ).toBe(
      'This protected break can no longer be cancelled because its scheduled date has started.',
    );
    expect(getCoinsErrorMessage(new Error('only today allowed'))).toBe(
      "Only today's tasks can be completed.",
    );
    expect(getCoinsErrorMessage(new Error('random failure'))).toBe(
      'Something went wrong. Please try again.',
    );
  });
});
