/// <reference types="jest" />

import {
  buildJourneyStages,
  getCurrentWeek,
  getDisplayName,
  getGreeting,
  getInitials,
} from '@/components/dashboard/format';
import type { UserProfile } from '@/services/profile/profile.service';

function profile(completedStage: number): UserProfile {
  return {
    user_id: 'user-1',
    preferred_name: 'Alex',
    age: 30,
    gender: null,
    height_cm: null,
    weight_kg: 70,
    completed_stage: completedStage,
    created_at: '2026-12-13T00:00:00.000Z',
    updated_at: '2026-12-13T00:00:00.000Z',
  };
}

function statuses(completedStage: number) {
  return buildJourneyStages(profile(completedStage), true).map(
    (stage) => stage.status,
  );
}

describe('buildJourneyStages', () => {
  it('reports every stage as unknown when progress cannot be loaded', () => {
    expect(buildJourneyStages(profile(4), false).map((s) => s.status)).toEqual([
      'unknown',
      'unknown',
      'unknown',
      'unknown',
    ]);
  });

  it('marks only the personal foundation complete at stage 1', () => {
    expect(statuses(1)).toEqual([
      'complete',
      'current',
      'upcoming',
      'upcoming',
    ]);
  });

  it('marks the foundation and POI selection complete at stage 2', () => {
    expect(statuses(2)).toEqual([
      'complete',
      'complete',
      'current',
      'upcoming',
    ]);
  });

  it('marks capacity assessment complete and plan review current at stage 3', () => {
    expect(statuses(3)).toEqual([
      'complete',
      'complete',
      'complete',
      'current',
    ]);
  });

  it('marks every milestone complete at stage 4', () => {
    expect(statuses(4)).toEqual([
      'complete',
      'complete',
      'complete',
      'complete',
    ]);
  });

  it('keeps the foundation current when no profile exists', () => {
    expect(buildJourneyStages(null, true).map((s) => s.status)).toEqual([
      'current',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
  });

  it('never marks future milestones complete at profiles before completion', () => {
    for (const stage of [0, 1, 2, 3]) {
      const stages = buildJourneyStages(profile(stage), true);
      const currentIndex = stages.findIndex((item) => item.status === 'current');
      const future = currentIndex === -1 ? [] : stages.slice(currentIndex + 1);
      expect(future.every((item) => item.status !== 'complete')).toBe(true);
    }
  });
});

describe('dashboard identity formatting', () => {
  it('derives the greeting from the local hour', () => {
    expect(getGreeting(new Date(2026, 0, 1, 8, 0, 0))).toBe('Good morning');
    expect(getGreeting(new Date(2026, 0, 1, 12, 0, 0))).toBe('Good afternoon');
    expect(getGreeting(new Date(2026, 0, 1, 17, 59, 0))).toBe(
      'Good afternoon',
    );
    expect(getGreeting(new Date(2026, 0, 1, 18, 0, 0))).toBe('Good evening');
  });

  it('prefers the persisted preferred name', () => {
    expect(getDisplayName('  Alex  ', 'alex@example.com')).toBe('Alex');
  });

  it('falls back to the email local part, then to a neutral name', () => {
    expect(getDisplayName(null, 'farhan@example.com')).toBe('Farhan');
    expect(getDisplayName('   ', undefined)).toBe('there');
    expect(getDisplayName(undefined, null)).toBe('there');
  });

  it('builds initials without inventing names', () => {
    expect(getInitials('Strength Training')).toBe('ST');
    expect(getInitials('Alex')).toBe('AL');
    expect(getInitials('   ')).toBe('?');
  });
});

describe('weekly preview dates', () => {
  it('returns a Monday-first seven day week', () => {
    const week = getCurrentWeek(new Date(2026, 11, 16, 15, 0, 0));

    expect(week).toHaveLength(7);
    expect(week[0].getDay()).toBe(1);
    expect(week[0].getDate()).toBe(14);
    expect(week[6].getDate()).toBe(20);
  });
});
