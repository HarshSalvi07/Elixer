/// <reference types="jest" />

import {
  getColumnCount,
  isAnchorTail,
} from '@/components/dashboard/InterestDomainSection';
import { Breakpoints, getDeviceLayout } from '@/theme/breakpoints';
import { DashboardLayout } from '@/theme/dashboard.design';

describe('dashboard breakpoints', () => {
  it('classifies the approved target widths', () => {
    expect(getDeviceLayout(390)).toBe('phone');
    expect(getDeviceLayout(768)).toBe('tablet');
    expect(getDeviceLayout(1440)).toBe('desktop');
  });

  it('keeps the tablet and desktop thresholds explicit', () => {
    expect(Breakpoints.phone).toBe(0);
    expect(Breakpoints.tablet).toBe(768);
    expect(Breakpoints.desktop).toBe(1100);
    expect(getDeviceLayout(767)).toBe('phone');
    expect(getDeviceLayout(1099)).toBe('tablet');
    expect(getDeviceLayout(1100)).toBe('desktop');
  });
});

describe('interest grid columns', () => {
  it('uses one column on phones', () => {
    expect(getColumnCount('phone')).toBe(1);
  });

  it('uses two columns on tablets', () => {
    expect(getColumnCount('tablet')).toBe(2);
  });

  it('uses three columns on desktop', () => {
    expect(getColumnCount('desktop')).toBe(3);
  });

  it('maps the column count to the approved width tokens', () => {
    expect(DashboardLayout.oneColumnWidth).toBe('100%');
    expect(DashboardLayout.twoColumnWidth).toBe('48.5%');
    expect(DashboardLayout.threeColumnWidth).toBe('31.8%');
  });

  it('anchors only a single orphan tail on the three-column desktop grid', () => {
    expect(isAnchorTail(7, 6, 3)).toBe(true);
    expect(isAnchorTail(4, 3, 3)).toBe(true);
    expect(isAnchorTail(7, 5, 3)).toBe(false);
    expect(isAnchorTail(6, 5, 3)).toBe(false);
    expect(isAnchorTail(7, 6, 2)).toBe(false);
    expect(isAnchorTail(3, 2, 3)).toBe(false);
  });
});
