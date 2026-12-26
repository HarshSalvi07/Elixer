import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
<<<<<<< HEAD
import { useRouter } from 'expo-router';
=======
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14

import { PoiGoalInputs } from '@/components/onboarding/PoiGoalInputs';
import { PoiOptionCard } from '@/components/onboarding/PoiOptionCard';
import { PoiPrioritySelector } from '@/components/onboarding/PoiPrioritySelector';
import { GradientButton } from '@/components/ui/GradientButton';
import { useAuth } from '@/providers/AuthProvider';
<<<<<<< HEAD
import { ONBOARDING_STAGE } from '@/services/onboarding/onboarding.service';
=======
import { isOnboardingPreview, ONBOARDING_PREVIEW_BANNER } from '@/lib/onboarding-preview';
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
import {
  addUserPOISelection,
  getActivePOICatalogue,
  getUserPOISelections,
  removeUserPOISelection,
  updateUserPOISelection,
} from '@/services/poi/poi.service';
import { updateOnboardingStage } from '@/services/profile/profile.service';
import type { PoiCatalogueItem, UserPoiPriority } from '@/services/poi/poi.types';
import { updateOnboardingStage } from '@/services/profile/profile.service';
import { useTheme } from '@/theme/ThemeProvider';

type PoiGoalState = {
  baseline: string;
  target: string;
  priority: UserPoiPriority;
};

function normalizeGoalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function PoiSelectionForm() {
  const { colors, spacing, radius, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const params = useLocalSearchParams<{ preview?: string }>();
  const previewMode = isOnboardingPreview(params.preview);
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const userId = user?.id;

  const [catalogue, setCatalogue] = useState<PoiCatalogueItem[]>([]);
  const [selectedPoiIds, setSelectedPoiIds] = useState<string[]>([]);
  const [poiGoals, setPoiGoals] = useState<Record<string, PoiGoalState>>({});
  const [savedPoiIds, setSavedPoiIds] = useState<string[]>([]);
  const [hasLoadedSavedSelections, setHasLoadedSavedSelections] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (authLoading) {
        return;
      }

      setIsLoading(true);
      setError('');
      setHasLoadedSavedSelections(false);

      if (!userId) {
        if (active) {
          setError('Your session has expired. Please sign in again.');
          setIsLoading(false);
        }
        return;
      }

      try {
        const [items, selections] = await Promise.all([
          getActivePOICatalogue(),
          getUserPOISelections(userId),
        ]);

        if (!active) {
          return;
        }

        const savedIds = selections.map((selection) => selection.poi_id);
        setCatalogue(items);
        setSelectedPoiIds(savedIds);
        setSavedPoiIds(savedIds);
        setPoiGoals(
          selections.reduce<Record<string, PoiGoalState>>((acc, selection) => {
            acc[selection.poi_id] = {
              baseline: selection.baseline ?? '',
              target: selection.target ?? '',
              priority: selection.priority,
            };
            return acc;
          }, {}),
        );
        setHasLoadedSavedSelections(true);
      } catch (loadError) {
        console.error('POI selection load error:', loadError);
        if (active) {
          setError('We could not load growth areas. Please try again.');
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [authLoading, userId]);

  const groupedCatalogue = useMemo(() => {
    const groups = new Map<string, PoiCatalogueItem[]>();

    for (const poi of catalogue) {
      const category = poi.category.trim() || 'Other';
      const existing = groups.get(category);

      if (existing) {
        existing.push(poi);
      } else {
        groups.set(category, [poi]);
      }
    }

    return Array.from(groups.entries()).map(([category, items]) => ({
      category,
      items,
    }));
  }, [catalogue]);

  const selectedCount = selectedPoiIds.length;
  const isWide = width >= 768;
  const cardWidth = isWide ? '48.5%' : '100%';

  const handleToggle = (poiId: string) => {
    const isSelected = selectedPoiIds.includes(poiId);

    setSelectedPoiIds((current) =>
      isSelected ? current.filter((id) => id !== poiId) : [...current, poiId],
    );

    setPoiGoals((current) => {
      if (isSelected) {
        const { [poiId]: _removed, ...rest } = current;
        return rest;
      }

      return {
        ...current,
        [poiId]: { baseline: '', target: '', priority: 'medium' },
      };
    });
  };

  const updatePoiGoal = (poiId: string, updates: Partial<PoiGoalState>) => {
    setPoiGoals((current) => {
      const existing = current[poiId];
      if (!existing) return current;
      return { ...current, [poiId]: { ...existing, ...updates } };
    });
  };

  const handleContinue = async () => {
    if (isSaving || !hasLoadedSavedSelections) return;

    if (!userId) {
      setError('Your session has expired. Please sign in again.');
      return;
    }

    if (previewMode) {
      setError('Dev preview is read-only. Changes are not saved.');
      return;
    }

    setIsSaving(true);
    setError('');

    let nextSavedIds = [...savedPoiIds];
    let selectionsSaved = false;

    try {
      const freshSelections = await getUserPOISelections(userId);
      const freshSavedIds = freshSelections.map((selection) => selection.poi_id);

      nextSavedIds = freshSavedIds;
      setSavedPoiIds(freshSavedIds);

      if (selectedPoiIds.length === 0 && freshSavedIds.length === 0) {
        await updateOnboardingStage(userId, 2);
        router.replace('/(onboarding)/capacity-assessment' as unknown as Parameters<typeof router.replace>[0]);
        return;
      }

      const selectedSet = new Set(selectedPoiIds);
      const savedSet = new Set(freshSavedIds);
      const toAdd = selectedPoiIds.filter((id) => !savedSet.has(id));
      const toUpdate = selectedPoiIds.filter((id) => savedSet.has(id));
      const toRemove = freshSavedIds.filter((id) => !selectedSet.has(id));

      for (const poiId of toAdd) {
        await addUserPOISelection(userId, poiId);
        nextSavedIds = [...nextSavedIds, poiId];
        setSavedPoiIds([...nextSavedIds]);

        const goal = poiGoals[poiId] ?? {
          baseline: '',
          target: '',
          priority: 'medium' as const,
        };
        await updateUserPOISelection(userId, poiId, {
          baseline: normalizeGoalText(goal.baseline),
          target: normalizeGoalText(goal.target),
          priority: goal.priority,
        });
      }

      for (const poiId of toUpdate) {
        const goal = poiGoals[poiId] ?? {
          baseline: '',
          target: '',
          priority: 'medium' as const,
        };
        await updateUserPOISelection(userId, poiId, {
          baseline: normalizeGoalText(goal.baseline),
          target: normalizeGoalText(goal.target),
          priority: goal.priority,
        });
      }

      for (const poiId of toRemove) {
        await removeUserPOISelection(userId, poiId);
        nextSavedIds = nextSavedIds.filter((id) => id !== poiId);
        setSavedPoiIds([...nextSavedIds]);
      }

      setSavedPoiIds(nextSavedIds);
<<<<<<< HEAD
      selectionsSaved = true;

      await updateOnboardingStage(userId, ONBOARDING_STAGE.POI_SELECTION);
=======
      await updateOnboardingStage(userId, 2);
      router.replace('/(onboarding)/capacity-assessment' as unknown as Parameters<typeof router.replace>[0]);
>>>>>>> a045035ccf25de994f00d76bb4cee53460d0ab14
    } catch (saveError) {
      console.error('POI selection save error:', saveError);
      setSavedPoiIds(nextSavedIds);
      setError(
        selectionsSaved
          ? 'Your selections were saved, but we could not finish onboarding. Please try again.'
          : 'We could not save your selections. Please try again.',
      );
      return;
    } finally {
      setIsSaving(false);
    }

    Alert.alert('Selections saved', 'Your growth areas have been saved.');
    router.replace('/(tabs)');
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollView
        enableOnAndroid
        extraScrollHeight={30}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          ...styles.container,
          backgroundColor: colors.background,
          padding: spacing['2xl'],
          paddingTop: spacing['3xl'],
          paddingBottom:
            spacing['5xl'] +
            Math.max(insets.bottom, spacing['5xl']) +
            spacing['3xl'],
        }}
      >
        {previewMode ? (
          <View
            style={{
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.warning,
              borderWidth: 1,
              borderRadius: radius.md,
              padding: spacing.md,
              marginBottom: spacing.lg,
            }}
          >
            <Text style={{ color: colors.warning, fontWeight: '700' }}>
              {ONBOARDING_PREVIEW_BANNER}
            </Text>
          </View>
        ) : null}
        <Text
          style={[
            styles.title,
            {
              color: colors.text,
              fontSize: typography.fontSize['3xl'],
              lineHeight: typography.lineHeight['3xl'],
            },
          ]}
        >
          Choose Your Areas of Growth
        </Text>

        <Text
          style={[
            styles.subtitle,
            {
              color: colors.textSecondary,
              fontSize: typography.fontSize.md,
              lineHeight: typography.lineHeight.md,
              marginTop: spacing.sm,
              marginBottom: spacing.xl,
            },
          ]}
        >
          Pick the parts of your life you want to improve. You can refine these
          choices in the next steps.
        </Text>

        <View
          style={[
            styles.countBadge,
            {
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.border,
              borderRadius: radius.full,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.xs,
              marginBottom: spacing.xl,
            },
          ]}
        >
          <Text
            style={{
              color: colors.text,
              fontSize: typography.fontSize.sm,
              fontWeight: '600',
            }}
          >
            {selectedCount} {selectedCount === 1 ? 'area' : 'areas'} selected
          </Text>
        </View>

        {isLoading ? (
          <View style={[styles.stateBlock, { paddingVertical: spacing['4xl'] }]}>
            <ActivityIndicator color={colors.primary} />
            <Text
              style={[
                styles.stateText,
                {
                  color: colors.textSecondary,
                  fontSize: typography.fontSize.sm,
                  marginTop: spacing.md,
                },
              ]}
            >
              Loading growth areas...
            </Text>
          </View>
        ) : null}

        {!isLoading && error ? (
          <View
            style={[
              styles.stateCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.lg,
                padding: spacing.lg,
              },
            ]}
          >
            <Text
              style={{
                color: colors.error,
                fontSize: typography.fontSize.sm,
                lineHeight: typography.lineHeight.sm,
              }}
            >
              {error}
            </Text>
          </View>
        ) : null}

        {!isLoading && !error && catalogue.length === 0 ? (
          <View
            style={[
              styles.stateCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: radius.lg,
                padding: spacing.lg,
              },
            ]}
          >
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: typography.fontSize.sm,
                lineHeight: typography.lineHeight.sm,
              }}
            >
              No growth areas are available right now.
            </Text>
          </View>
        ) : null}

        {!isLoading && !error
          ? groupedCatalogue.map((group) => (
              <View key={group.category} style={{ marginBottom: spacing.xl }}>
                <Text
                  style={[
                    styles.categoryTitle,
                    {
                      color: colors.text,
                      fontSize: typography.fontSize.lg,
                      marginBottom: spacing.md,
                    },
                  ]}
                >
                  {group.category}
                </Text>

                <View style={styles.cardsWrap}>
                  {group.items.map((poi) => {
                    const selected = selectedPoiIds.includes(poi.id);
                    const goal = poiGoals[poi.id];

                    return (
                      <View
                        key={poi.id}
                        style={{ width: cardWidth, marginBottom: spacing.md }}
                      >
                        <PoiOptionCard
                          poi={poi}
                          selected={selected}
                          onToggle={handleToggle}
                        />
                        {selected ? (
                          <View>
                            <PoiGoalInputs
                              poiName={poi.name}
                              baseline={goal?.baseline ?? ''}
                              target={goal?.target ?? ''}
                              onBaselineChange={(value) =>
                                updatePoiGoal(poi.id, { baseline: value })
                              }
                              onTargetChange={(value) =>
                                updatePoiGoal(poi.id, { target: value })
                              }
                            />
                            <PoiPrioritySelector
                              value={goal?.priority ?? 'medium'}
                              onChange={(value) =>
                                updatePoiGoal(poi.id, { priority: value })
                              }
                            />
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            ))
          : null}

        {!isLoading ? (
          <View style={{ marginTop: spacing.lg }}>
            <GradientButton
              title="Continue"
              onPress={handleContinue}
              disabled={
                !hasLoadedSavedSelections ||
                (selectedCount === 0 && savedPoiIds.length === 0)
              }
              loading={isSaving}
            />
            <Text
              style={[
                styles.footer,
                {
                  color: colors.textMuted,
                  fontSize: typography.fontSize.xs,
                  marginTop: spacing.md,
                },
              ]}
            >
              Stage 2 of your personal foundation
            </Text>
          </View>
        ) : null}
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    paddingBottom: 48,
  },
  title: {
    fontWeight: '700',
  },
  subtitle: {},
  countBadge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
  },
  stateBlock: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateCard: {
    borderWidth: 1,
  },
  stateText: {
    textAlign: 'center',
  },
  categoryTitle: {
    fontWeight: '600',
  },
  cardsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  footer: {
    textAlign: 'center',
  },
});
