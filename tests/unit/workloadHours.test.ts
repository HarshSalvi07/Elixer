import { describe, expect, it } from 'vitest';

import {
  formatHoursDuration,
  formatHoursInput,
  formatWeeklyHours,
  hoursToMinutes,
  minutesToHours,
  parseHoursToMinutes,
} from '@/services/capacity-evaluation/workloadHours';

describe('workload hour conversion', () => {
  it('converts decimal hours to integer minutes with rounding', () => {
    expect(hoursToMinutes(1.5)).toBe(90);
    expect(hoursToMinutes(0.25)).toBe(15);
    expect(hoursToMinutes(0.1)).toBe(6);
    expect(hoursToMinutes(2.008)).toBe(120);
    expect(hoursToMinutes(0)).toBe(0);
  });

  it('converts minutes to hours', () => {
    expect(minutesToHours(90)).toBe(1.5);
    expect(minutesToHours(120)).toBe(2);
    expect(minutesToHours(15)).toBe(0.25);
  });

  it('parses valid decimal hour input', () => {
    expect(parseHoursToMinutes('1.5')).toBe(90);
    expect(parseHoursToMinutes('0.25')).toBe(15);
    expect(parseHoursToMinutes('2')).toBe(120);
    expect(parseHoursToMinutes('0')).toBe(0);
    expect(parseHoursToMinutes(' 1.5 ')).toBe(90);
    expect(parseHoursToMinutes('.5')).toBe(30);
    expect(parseHoursToMinutes('1.')).toBe(60);
  });

  it('rejects negative, non-finite, and malformed input', () => {
    for (const invalid of ['', ' ', '-1', '-0.5', '.', '1e2', 'NaN', 'Infinity', 'abc', '1.2.3']) {
      expect(parseHoursToMinutes(invalid)).toBeNull();
    }
  });

  it('formats hours consistently for display and editing', () => {
    expect(formatWeeklyHours(90)).toBe('1.5 hr/wk');
    expect(formatWeeklyHours(120)).toBe('2 hr/wk');
    expect(formatWeeklyHours(1)).toBe('0.02 hr/wk');
    expect(formatWeeklyHours(null)).toBe('—');
    expect(formatHoursDuration(30)).toBe('0.5 hr');
    expect(formatHoursInput(90)).toBe('1.5');
    expect(formatHoursInput(120)).toBe('2');
  });
});
