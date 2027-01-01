import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DashboardButton } from '@/components/dashboard/DashboardButton';
import { DashboardEmptyState } from '@/components/dashboard/DashboardStates';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { FoodImage } from '@/components/diet/FoodImage';
import { getFoodPresentation } from '@/components/diet/food-presentation';
import { NUTRIENT_DEFINITIONS } from '@/services/food-catalogue/food-catalogue.constants';
import { searchFoodCatalogue } from '@/services/food-catalogue/food-catalogue.search';
import type {
  CatalogueSearchIndex,
  CatalogueSearchItem,
  CatalogueSearchSource,
  NutrientCode,
} from '@/services/food-catalogue/food-catalogue.types';
import {
  MEAL_CATEGORIES,
  calculateFoodLogNutrients,
} from '@/services/food-logging/food-logging.calculation';
import {
  buildPersonalFoodSnapshot,
  normalizePersonalFoodInput,
} from '@/services/food-logging/food-logging.personal-food';
import type { FoodLogRepository } from '@/services/food-logging/food-logging.repository';
import { selectAutomaticFoodLogSource } from '@/services/food-logging/food-logging.service';
import type {
  CreatePersonalFoodInput,
  CustomPortion,
  DailyNutritionAggregate,
  FoodLogAmountInput,
  FoodLogEntry,
  FoodLogResolvedAmount,
  MealCategory,
  PersonalFood,
  SavedCustomPortion,
  UpdateFoodLogInput,
} from '@/services/food-logging/food-logging.types';
import { formatNutrientAmount } from '@/services/nutrition/nutrient-display';
import {
  DashboardBorders,
  DashboardOpacity,
  DashboardRadii,
  DashboardShadows,
  DashboardTypography,
} from '@/theme/dashboard.design';
import { useTheme } from '@/theme/ThemeProvider';

type DietScreenContentProps = {
  userId: string | null;
  authLoading?: boolean;
  index: CatalogueSearchIndex;
  repository: FoodLogRepository;
  initialDate?: string;
  onBack: () => void;
};

type AmountMode = 'grams' | 'portion';

type EditState = {
  entry: FoodLogEntry;
  date: string;
  mode: AmountMode;
  gramsText: string;
  portionId: string | null;
  portionQuantityText: string;
  customPortion: CustomPortion | null;
  mealCategory: MealCategory | null;
};

const MEAL_CATEGORY_LABELS: Record<MealCategory, string> = {
  breakfast: 'Breakfast',
  post_breakfast: 'Post Breakfast',
  lunch: 'Lunch',
  post_lunch: 'Post Lunch',
  dinner: 'Dinner',
  post_dinner: 'Post Dinner',
};

type PrimaryNutrient = {
  code: 'energy_kcal' | 'protein' | 'carbohydrate' | 'fat' | 'fibre';
  label: string;
  unit: string;
};

const PRIMARY_MACROS: readonly PrimaryNutrient[] = [
  { code: 'protein', label: 'Protein', unit: 'g' },
  { code: 'carbohydrate', label: 'Carbohydrates', unit: 'g' },
  { code: 'fat', label: 'Fats', unit: 'g' },
];

const PREVIEW_MACROS: readonly PrimaryNutrient[] = [
  { code: 'protein', label: 'Protein', unit: 'g' },
  { code: 'carbohydrate', label: 'Carbs', unit: 'g' },
  { code: 'fat', label: 'Fat', unit: 'g' },
];

const LOG_CARD_MACROS = [
  { code: 'protein', label: 'Protein', colorToken: 'success' },
  { code: 'carbohydrate', label: 'Carbs', colorToken: 'warning' },
  { code: 'fat', label: 'Fats', colorToken: 'secondaryAccent' },
] as const;

const DETAIL_NUTRIENTS = NUTRIENT_DEFINITIONS.filter(
  (definition) => definition.group === 'advanced',
);

type NutrientValues = Partial<Record<NutrientCode, number | null>>;

let logSequence = 0;
let customPortionSequence = 0;

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function formatDateLabel(date: string): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function parsePositiveNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function parseNonNegativeNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

type PersonalFoodFormState = {
  name: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  fibre: string;
  description: string;
  category: string;
};

const EMPTY_PERSONAL_FOOD_FORM: PersonalFoodFormState = {
  name: '',
  calories: '',
  protein: '',
  carbs: '',
  fat: '',
  fibre: '',
  description: '',
  category: '',
};

function buildAmount(
  mode: AmountMode,
  gramsText: string,
  portionId: string | null,
  portionQuantityText: string,
  customPortion: CustomPortion | null = null,
): FoodLogAmountInput | null {
  if (mode === 'grams') {
    const grams = parsePositiveNumber(gramsText);
    return grams === null ? null : { kind: 'grams', grams };
  }
  if (!portionId) return null;
  const quantity = parsePositiveNumber(portionQuantityText);
  if (quantity === null) return null;
  if (customPortion !== null && portionId === customPortion.id) {
    return { kind: 'portion', portionId, quantity, customPortion };
  }
  return { kind: 'portion', portionId, quantity };
}

function nextLogId(): string {
  logSequence += 1;
  return `log-${Date.now().toString(36)}-${logSequence.toString(36)}`;
}

function nextCustomPortionId(): string {
  customPortionSequence += 1;
  return `custom-portion-${Date.now().toString(36)}-${customPortionSequence.toString(36)}`;
}

function formatMeasurementNumber(value: number): string {
  return Number(value.toFixed(6)).toString();
}

function formatResolvedAmount(amount: FoodLogResolvedAmount): string {
  if (amount.kind === 'grams') {
    return `${formatMeasurementNumber(amount.grams)} g`;
  }
  const total = amount.measurement.amount * amount.quantity;
  if (amount.quantity === 1) {
    return `${amount.label} · ${formatMeasurementNumber(total)} ${amount.measurement.unit}`;
  }
  return `${formatMeasurementNumber(amount.quantity)} × ${amount.label} · ${formatMeasurementNumber(total)} ${amount.measurement.unit}`;
}

function formatPortionMeasurement(amount: number, unit: string): string {
  return `${formatMeasurementNumber(amount)} ${unit}`;
}

type MealCategorySelectorProps = {
  value: MealCategory | null;
  onChange: (value: MealCategory) => void;
  disabled?: boolean;
};

function MealCategorySelector({
  value,
  onChange,
  disabled = false,
}: MealCategorySelectorProps) {
  const { dashboard, spacing } = useTheme();
  return (
    <View
      style={[
        styles.mealCategoryPanel,
        {
          backgroundColor: dashboard.card,
          borderColor: dashboard.divider,
          borderRadius: DashboardRadii.tile,
          padding: spacing.lg,
          gap: spacing.sm,
        },
      ]}
    >
      <Text
        style={[
          DashboardTypography.bodyStrong,
          { color: dashboard.text },
        ]}
      >
        Meal category
      </Text>
      <View style={styles.mealCategoryRow}>
        {MEAL_CATEGORIES.map((category) => {
          const label = MEAL_CATEGORY_LABELS[category];
          const active = value === category;
          return (
            <Pressable
              key={category}
              accessibilityRole="button"
              accessibilityLabel={`Select meal category ${label}`}
              accessibilityState={{ selected: active, disabled }}
              disabled={disabled}
              onPress={() => onChange(category)}
              style={({ pressed }) => [
                styles.mealCategoryChip,
                {
                  backgroundColor: active
                    ? dashboard.primaryAccent
                    : dashboard.card,
                  borderColor: active
                    ? dashboard.primaryAccent
                    : dashboard.divider,
                  borderRadius: DashboardRadii.badge,
                  opacity: disabled
                    ? DashboardOpacity.disabled
                    : pressed
                      ? DashboardOpacity.pressed
                      : 1,
                },
              ]}
            >
              <Text
                style={[
                  DashboardTypography.bodyStrong,
                  {
                    color: active ? dashboard.onAccent : dashboard.text,
                  },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

type SegmentedControlProps<T extends string> = {
  options: readonly { value: T; label: string; accessibilityLabel: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
};

function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
}: SegmentedControlProps<T>) {
  const { dashboard } = useTheme();
  return (
    <View
      style={[
        styles.segmentRow,
        {
          backgroundColor: dashboard.secondaryBackground,
          borderColor: dashboard.divider,
          borderRadius: DashboardRadii.badge,
        },
      ]}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.accessibilityLabel}
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.segment,
              {
                backgroundColor: active
                  ? dashboard.primaryAccent
                  : 'transparent',
                borderRadius: DashboardRadii.badge,
                opacity: disabled
                  ? DashboardOpacity.disabled
                  : pressed
                    ? DashboardOpacity.pressed
                    : 1,
              },
            ]}
          >
            <Text
              style={[
                DashboardTypography.chip,
                { color: active ? dashboard.onAccent : dashboard.textSecondary },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type NutrientGridProps = {
  values: NutrientValues;
};

type PrimaryMacroRowProps = NutrientGridProps & {
  macros?: readonly PrimaryNutrient[];
};

function PrimaryMacroRow({
  values,
  macros = PRIMARY_MACROS,
}: PrimaryMacroRowProps) {
  const { dashboard, spacing } = useTheme();
  return (
    <View style={[styles.macroRow, { gap: spacing.lg }]}>
      {macros.map((nutrient) => (
        <View key={nutrient.code} style={styles.macroCell}>
          <Text
            style={[
              DashboardTypography.caption,
              { color: dashboard.textMuted },
            ]}
          >
            {nutrient.label}
          </Text>
          <Text
            style={[
              DashboardTypography.bodyStrong,
              { color: dashboard.text, marginTop: 2 },
            ]}
          >
            {formatNutrientAmount(values[nutrient.code], nutrient.unit)}
          </Text>
        </View>
      ))}
    </View>
  );
}

function NutritionDetails({ values }: NutrientGridProps) {
  const { dashboard, spacing } = useTheme();
  return (
    <View
      style={[
        styles.detailsBlock,
        {
          borderTopColor: dashboard.divider,
          marginTop: spacing.md,
          paddingTop: spacing.md,
          gap: spacing.sm,
        },
      ]}
    >
      {DETAIL_NUTRIENTS.map((definition) => (
        <View key={definition.code} style={styles.rowBetween}>
          <Text
            style={[DashboardTypography.body, { color: dashboard.textSecondary }]}
          >
            {definition.displayName}
          </Text>
          <Text
            style={[DashboardTypography.bodyStrong, { color: dashboard.text }]}
          >
            {formatNutrientAmount(values[definition.code], definition.unit)}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function DietScreenContent({
  userId,
  authLoading = false,
  index,
  repository,
  initialDate,
  onBack,
}: DietScreenContentProps) {
  const insets = useSafeAreaInsets();
  const { dashboard, spacing } = useTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [date, setDate] = useState(
    () => initialDate ?? localDateString(new Date()),
  );
  const [logs, setLogs] = useState<FoodLogEntry[]>([]);
  const [summary, setSummary] = useState<DailyNutritionAggregate | null>(null);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedFoodId, setSelectedFoodId] = useState<string | null>(null);
  const [amountMode, setAmountMode] = useState<AmountMode>('grams');
  const [gramsText, setGramsText] = useState('');
  const [portionId, setPortionId] = useState<string | null>(null);
  const [portionQuantityText, setPortionQuantityText] = useState('1');
  const [customPortion, setCustomPortion] = useState<CustomPortion | null>(null);
  const [showCustomPortionForm, setShowCustomPortionForm] = useState(false);
  const [customPortionName, setCustomPortionName] = useState('');
  const [customPortionWeightText, setCustomPortionWeightText] = useState('');
  const [customPortionError, setCustomPortionError] = useState<string | null>(
    null,
  );
  const [customPortionEditingId, setCustomPortionEditingId] = useState<
    string | null
  >(null);
  const [savingCustomPortion, setSavingCustomPortion] = useState(false);
  const [savedPortions, setSavedPortions] = useState<SavedCustomPortion[]>([]);
  const [personalFoods, setPersonalFoods] = useState<PersonalFood[]>([]);
  const [showPersonalFoodForm, setShowPersonalFoodForm] = useState(false);
  const [personalFoodEditingId, setPersonalFoodEditingId] = useState<
    string | null
  >(null);
  const [personalFoodForm, setPersonalFoodForm] =
    useState<PersonalFoodFormState>(EMPTY_PERSONAL_FOOD_FORM);
  const [personalFoodError, setPersonalFoodError] = useState<string | null>(
    null,
  );
  const [savingPersonalFood, setSavingPersonalFood] = useState(false);
  const [deletePersonalTarget, setDeletePersonalTarget] =
    useState<PersonalFood | null>(null);
  const [deletingPersonalFood, setDeletingPersonalFood] = useState(false);
  const [mealCategory, setMealCategory] = useState<MealCategory | null>(null);
  const [adding, setAdding] = useState(false);
  const [showPreviewDetails, setShowPreviewDetails] = useState(false);
  const [showSummaryDetails, setShowSummaryDetails] = useState(false);

  const [editState, setEditState] = useState<EditState | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FoodLogEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !userId) return;
    let cancelled = false;
    Promise.all([
      repository.getFoodLogsByDate(userId, date),
      repository.getDailyNutritionSummary(userId, date),
      repository.getPersonalFoods(userId),
      repository.getCustomPortions(userId),
    ])
      .then(([nextLogs, nextSummary, nextPersonalFoods, nextPortions]) => {
        if (cancelled) return;
        setLogs(nextLogs);
        setSummary(nextSummary);
        setPersonalFoods(nextPersonalFoods);
        setSavedPortions(nextPortions);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLogs([]);
        setSummary(null);
        setLoadError(errorMessage(error, 'Could not load food logs.'));
      })
      .finally(() => {
        if (!cancelled) setLoadingLogs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, userId, repository, date, reloadKey]);

  async function reloadDay(targetDate: string): Promise<void> {
    if (!userId) return;
    const [nextLogs, nextSummary] = await Promise.all([
      repository.getFoodLogsByDate(userId, targetDate),
      repository.getDailyNutritionSummary(userId, targetDate),
    ]);
    setLogs(nextLogs);
    setSummary(nextSummary);
    setLoadError(null);
  }

  const availableItems = useMemo(
    () =>
      index.items.filter(
        (item) => selectAutomaticFoodLogSource(item) !== null,
      ),
    [index],
  );
  const availableIds = useMemo(
    () => new Set(availableItems.map((item) => item.food.id)),
    [availableItems],
  );

  const searchItems = useMemo(() => {
    if (availableItems.length === 0 || searchQuery.trim() === '') return [];
    const page = searchFoodCatalogue(index, { query: searchQuery, limit: 10 });
    const matchingPage = page.items.filter((item) =>
      availableIds.has(item.food.id),
    );
    const normalizedQuery = normalizeSearchText(searchQuery);
    if (normalizedQuery === '') return [];

    const seen = new Set(matchingPage.map((item) => item.food.id));
    const friendlyMatches = availableItems.filter((item) => {
      if (seen.has(item.food.id)) return false;
      const presentation = getFoodPresentation(item.food);
      const friendlyText = normalizeSearchText(
        `${presentation.title} ${presentation.subtitle}`,
      );
      return friendlyText.includes(normalizedQuery);
    });
    return [...matchingPage, ...friendlyMatches].slice(0, 10);
  }, [availableIds, availableItems, index, searchQuery]);

  const matchingPersonalFoods = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchQuery);
    if (normalizedQuery === '') return [];
    return personalFoods.filter((food) =>
      normalizeSearchText(
        `${food.name} ${food.description ?? ''} ${food.category ?? ''}`,
      ).includes(normalizedQuery),
    );
  }, [personalFoods, searchQuery]);

  const selectedItem = useMemo<CatalogueSearchItem | null>(() => {
    if (!selectedFoodId) return null;
    return index.byId.get(selectedFoodId) ?? null;
  }, [index, selectedFoodId]);

  const selectedPersonalFood = useMemo<PersonalFood | null>(() => {
    if (!selectedFoodId) return null;
    return personalFoods.find((food) => food.id === selectedFoodId) ?? null;
  }, [personalFoods, selectedFoodId]);

  const selectedPersonalSnapshot = useMemo(
    () =>
      selectedPersonalFood
        ? buildPersonalFoodSnapshot(selectedPersonalFood)
        : null,
    [selectedPersonalFood],
  );

  const selectedSource = useMemo<CatalogueSearchSource | null>(() => {
    if (!selectedItem || selectedPersonalFood) return null;
    return selectAutomaticFoodLogSource(selectedItem);
  }, [selectedItem, selectedPersonalFood]);

  const selectedFood = selectedPersonalSnapshot?.food ?? selectedItem?.food ?? null;
  const selectedProfile =
    selectedPersonalSnapshot?.profile ?? selectedSource?.profile ?? null;
  const selectedStandardPortions = useMemo(
    () => selectedSource?.standardPortions ?? [],
    [selectedSource],
  );
  const selectedSavedPortions = useMemo(
    () =>
      selectedFoodId
        ? savedPortions.filter((portion) => portion.foodId === selectedFoodId)
        : [],
    [savedPortions, selectedFoodId],
  );

  const previewAmount = buildAmount(
    amountMode,
    gramsText,
    portionId,
    portionQuantityText,
    customPortion,
  );
  const preview = useMemo(() => {
    if (!selectedProfile || !previewAmount) return null;
    try {
      return calculateFoodLogNutrients(
        selectedProfile,
        previewAmount,
        selectedStandardPortions,
      );
    } catch {
      return null;
    }
  }, [selectedProfile, selectedStandardPortions, previewAmount]);

  const catalogReady = !loadingLogs || availableItems.length === 0;
  const hasPortions = selectedStandardPortions.length > 0;
  const hasPortionOptions =
    hasPortions || selectedSavedPortions.length > 0 || customPortion !== null;
  const editHasPortions = (editState?.entry.standardPortions.length ?? 0) > 0;

  function resetAddSelection() {
    setSelectedFoodId(null);
    setAmountMode('grams');
    setGramsText('');
    setPortionId(null);
    setPortionQuantityText('1');
    setCustomPortion(null);
    setShowCustomPortionForm(false);
    setCustomPortionEditingId(null);
    setCustomPortionName('');
    setCustomPortionWeightText('');
    setCustomPortionError(null);
    setMealCategory(null);
    setShowPreviewDetails(false);
  }

  function selectCustomPortion(portion: CustomPortion) {
    setCustomPortion(portion);
    setPortionId(portion.id);
    setAmountMode('portion');
    setPortionQuantityText((current) =>
      parsePositiveNumber(current) === null ? '1' : current,
    );
    setCustomPortionName(portion.label);
    setCustomPortionWeightText(formatMeasurementNumber(portion.weightGrams));
    setCustomPortionError(null);
  }

  async function handleSaveCustomPortion() {
    if (!userId || !selectedFood) return;
    const label = customPortionName.trim();
    if (label === '') {
      setCustomPortionError('Enter a portion name.');
      return;
    }
    const weightGrams = parsePositiveNumber(customPortionWeightText);
    if (weightGrams === null) {
      setCustomPortionError('Enter a positive weight in grams.');
      return;
    }
    setSavingCustomPortion(true);
    setCustomPortionError(null);
    setActionError(null);
    try {
      let saved: SavedCustomPortion;
      if (customPortionEditingId) {
        saved = await repository.updateCustomPortion(
          userId,
          customPortionEditingId,
          { label, weightGrams },
        );
        setSavedPortions((current) =>
          current.map((portion) =>
            portion.id === saved.id ? saved : portion,
          ),
        );
      } else {
        saved = await repository.createCustomPortion(userId, {
          portionId: nextCustomPortionId(),
          foodId: selectedFood.id,
          label,
          weightGrams,
        });
        setSavedPortions((current) => [...current, saved]);
      }
      const next: CustomPortion = {
        id: saved.id,
        label: saved.label,
        weightGrams: saved.weightGrams,
      };
      setCustomPortion(next);
      setPortionId(next.id);
      setAmountMode('portion');
      setPortionQuantityText((current) =>
        parsePositiveNumber(current) === null ? '1' : current,
      );
      setCustomPortionName(next.label);
      setCustomPortionWeightText(formatMeasurementNumber(next.weightGrams));
      setShowCustomPortionForm(false);
      setCustomPortionEditingId(null);
    } catch (error) {
      setCustomPortionError(
        errorMessage(error, 'Could not save custom portion.'),
      );
    } finally {
      setSavingCustomPortion(false);
    }
  }

  function handleEditCustomPortion(portion: CustomPortion) {
    setCustomPortionEditingId(portion.id);
    setCustomPortionName(portion.label);
    setCustomPortionWeightText(formatMeasurementNumber(portion.weightGrams));
    setCustomPortionError(null);
    setShowCustomPortionForm(true);
  }

  function selectFood(item: CatalogueSearchItem) {
    resetAddSelection();
    setSelectedFoodId(item.food.id);
    setActionError(null);
    setActionMessage(null);
  }

  function selectPersonalFood(food: PersonalFood) {
    resetAddSelection();
    setSelectedFoodId(food.id);
    setActionError(null);
    setActionMessage(null);
  }

  function openCreatePersonalFood() {
    setPersonalFoodForm(EMPTY_PERSONAL_FOOD_FORM);
    setPersonalFoodEditingId(null);
    setPersonalFoodError(null);
    setShowPersonalFoodForm(true);
    setActionError(null);
  }

  function openEditPersonalFood(food: PersonalFood) {
    setPersonalFoodForm({
      name: food.name,
      calories: String(food.caloriesPer100g),
      protein: String(food.proteinPer100g),
      carbs: String(food.carbohydratePer100g),
      fat: String(food.fatPer100g),
      fibre: food.fibrePer100g === null ? '' : String(food.fibrePer100g),
      description: food.description ?? '',
      category: food.category ?? '',
    });
    setPersonalFoodEditingId(food.id);
    setPersonalFoodError(null);
    setShowPersonalFoodForm(true);
    setActionError(null);
  }

  async function handleSavePersonalFood() {
    if (!userId) return;
    const name = personalFoodForm.name.trim();
    if (name === '') {
      setPersonalFoodError('Enter a food name.');
      return;
    }
    const calories = parseNonNegativeNumber(personalFoodForm.calories);
    const protein = parseNonNegativeNumber(personalFoodForm.protein);
    const carbs = parseNonNegativeNumber(personalFoodForm.carbs);
    const fat = parseNonNegativeNumber(personalFoodForm.fat);
    if (
      calories === null ||
      protein === null ||
      carbs === null ||
      fat === null
    ) {
      setPersonalFoodError(
        'Enter non-negative numbers for calories, protein, carbs and fat per 100 g.',
      );
      return;
    }
    const fibre =
      personalFoodForm.fibre.trim() === ''
        ? null
        : parseNonNegativeNumber(personalFoodForm.fibre);
    if (personalFoodForm.fibre.trim() !== '' && fibre === null) {
      setPersonalFoodError('Enter a non-negative number for fibre per 100 g.');
      return;
    }
    const input: CreatePersonalFoodInput = {
      name,
      caloriesPer100g: calories,
      proteinPer100g: protein,
      carbohydratePer100g: carbs,
      fatPer100g: fat,
      fibrePer100g: fibre,
      description: personalFoodForm.description.trim() || null,
      category: personalFoodForm.category.trim() || null,
    };
    setSavingPersonalFood(true);
    setPersonalFoodError(null);
    setActionError(null);
    setActionMessage(null);
    try {
      const normalized = normalizePersonalFoodInput(input);
      let saved: PersonalFood;
      if (personalFoodEditingId) {
        saved = await repository.updatePersonalFood(
          userId,
          personalFoodEditingId,
          normalized,
        );
        setPersonalFoods((current) =>
          current.map((food) => (food.id === saved.id ? saved : food)),
        );
        setActionMessage(`Updated ${saved.name}`);
      } else {
        saved = await repository.createPersonalFood(userId, normalized);
        setPersonalFoods((current) => [...current, saved]);
        setSearchQuery(saved.name);
        setActionMessage(`Created ${saved.name}`);
      }
      setShowPersonalFoodForm(false);
      setPersonalFoodEditingId(null);
      setPersonalFoodError(null);
    } catch (error) {
      setPersonalFoodError(
        errorMessage(error, 'Could not save personal food.'),
      );
    } finally {
      setSavingPersonalFood(false);
    }
  }

  async function handleConfirmDeletePersonalFood() {
    if (!userId || !deletePersonalTarget) return;
    setDeletingPersonalFood(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await repository.deletePersonalFood(userId, deletePersonalTarget.id);
      setPersonalFoods((current) =>
        current.filter((food) => food.id !== deletePersonalTarget.id),
      );
      setSavedPortions((current) =>
        current.filter(
          (portion) => portion.foodId !== deletePersonalTarget.id,
        ),
      );
      if (selectedFoodId === deletePersonalTarget.id) resetAddSelection();
      if (personalFoodEditingId === deletePersonalTarget.id) {
        setShowPersonalFoodForm(false);
        setPersonalFoodEditingId(null);
      }
      setDeletePersonalTarget(null);
      setActionMessage(`Deleted ${deletePersonalTarget.name}`);
    } catch (error) {
      setActionError(errorMessage(error, 'Could not delete personal food.'));
    } finally {
      setDeletingPersonalFood(false);
    }
  }

  function startEdit(entry: FoodLogEntry) {
    setEditState({
      entry,
      date: entry.date,
      mode: entry.amount.kind === 'grams' ? 'grams' : 'portion',
      gramsText: entry.amount.kind === 'grams' ? String(entry.amount.grams) : '',
      portionId: entry.amount.kind === 'portion' ? entry.amount.portionId : null,
      portionQuantityText:
        entry.amount.kind === 'portion'
          ? formatMeasurementNumber(entry.amount.quantity)
          : '1',
      customPortion: entry.customPortion,
      mealCategory: entry.mealCategory,
    });
    resetAddSelection();
    setActionError(null);
    setActionMessage(null);
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
  }

  async function handleAdd() {
    if (!userId || !selectedFood || !selectedProfile) return;
    if (!previewAmount) {
      setActionError('Enter a positive quantity or choose a standard portion.');
      return;
    }
    if (!mealCategory) {
      setActionError('Select a meal category.');
      return;
    }
    if (!preview) {
      setActionError('Could not calculate nutrition for this amount.');
      return;
    }
    setAdding(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const input = {
        id: nextLogId(),
        date,
        canonicalFoodId: selectedFood.id,
        amount: previewAmount,
        mealCategory,
        ...(selectedPersonalFood ? { personalFoodId: selectedPersonalFood.id } : {}),
      };
      await repository.createFoodLog(userId, input);
      await reloadDay(date);
      setActionMessage(`Added ${selectedFood.displayName}`);
      resetAddSelection();
      setSearchQuery('');
    } catch (error) {
      setActionError(errorMessage(error, 'Could not add food log.'));
    } finally {
      setAdding(false);
    }
  }

  async function handleSaveEdit() {
    if (!userId || !editState) return;
    const amount = buildAmount(
      editState.mode,
      editState.gramsText,
      editState.portionId,
      editState.portionQuantityText,
      editState.customPortion,
    );
    if (!amount) {
      setActionError('Enter a positive quantity or choose a standard portion.');
      return;
    }
    const updates: UpdateFoodLogInput = {
      date: editState.date,
      amount,
    };
    if (editState.mealCategory !== null) {
      updates.mealCategory = editState.mealCategory;
    }
    setSavingEdit(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await repository.updateFoodLog(userId, editState.entry.id, updates);
      await reloadDay(date);
      setEditState(null);
      setActionMessage('Updated food log');
    } catch (error) {
      setActionError(errorMessage(error, 'Could not update food log.'));
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!userId || !deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await repository.deleteFoodLog(userId, deleteTarget.id);
      await reloadDay(date);
      setDeleteTarget(null);
      setEditState((current) =>
        current?.entry.id === deleteTarget.id ? null : current,
      );
      setActionMessage('Deleted food log');
    } catch (error) {
      setActionError(errorMessage(error, 'Could not delete food log.'));
    } finally {
      setDeleting(false);
    }
  }

  function changeDate(days: number) {
    setLoadingLogs(true);
    setLoadError(null);
    setDate((current) => addDays(current, days));
    setActionError(null);
    setActionMessage(null);
  }

  const backButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go back"
      onPress={onBack}
      hitSlop={8}
      style={{ alignSelf: 'flex-start' }}
    >
      <Text
        style={[
          DashboardTypography.bodyStrong,
          { color: dashboard.primaryAccent },
        ]}
      >
        ‹ Back
      </Text>
    </Pressable>
  );

  if (authLoading) {
    return (
      <View
        style={[
          styles.centered,
          {
            backgroundColor: dashboard.background,
            paddingTop: insets.top + spacing.xl,
            paddingHorizontal: spacing.lg,
            gap: spacing.lg,
          },
        ]}
      >
        {backButton}
        <Text
          style={[
            DashboardTypography.body,
            { color: dashboard.textSecondary },
          ]}
        >
          Checking sign-in...
        </Text>
      </View>
    );
  }

  if (!userId) {
    return (
      <View
        style={[
          styles.centered,
          {
            backgroundColor: dashboard.background,
            paddingTop: insets.top + spacing.xl,
            paddingHorizontal: spacing.lg,
            gap: spacing.lg,
          },
        ]}
      >
        {backButton}
        <Text
          style={[DashboardTypography.section, { color: dashboard.text }]}
        >
          Sign in required
        </Text>
        <Text
          style={[
            DashboardTypography.body,
            { color: dashboard.textSecondary },
          ]}
        >
          Sign in to view and manage your food logs.
        </Text>
      </View>
    );
  }

  function renderEditPanel(state: EditState) {
    const presentation = getFoodPresentation(state.entry.food);
    const savedEditPortions = savedPortions.filter(
      (portion) => portion.foodId === state.entry.food.id,
    );
    const editCustomPortions: CustomPortion[] = [
      ...(state.customPortion ? [state.customPortion] : []),
      ...savedEditPortions.filter(
        (portion) => portion.id !== state.customPortion?.id,
      ),
    ];
    const hasEditPortionOptions =
      editHasPortions || editCustomPortions.length > 0;
    const useGramsInput = state.mode === 'grams' || !hasEditPortionOptions;
    return (
      <View style={{ gap: spacing.lg }}>
        <Text style={[DashboardTypography.section, { color: dashboard.text }]}>
          Edit food log
        </Text>

        <View
          style={[
            styles.selectedHeader,
            {
              backgroundColor: dashboard.card,
              borderColor: dashboard.divider,
            },
          ]}
        >
          <FoodImage
            foodId={state.entry.food.id}
            name={presentation.title}
            size={64}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              style={[DashboardTypography.cardTitle, { color: dashboard.text }]}
            >
              {presentation.title}
            </Text>
            <Text
              style={[
                DashboardTypography.caption,
                { color: dashboard.textMuted },
              ]}
            >
              {formatResolvedAmount(state.entry.amount)}
            </Text>
          </View>
        </View>

        <View style={{ gap: spacing.sm }}>
          <Text
            style={[
              DashboardTypography.caption,
              { color: dashboard.textSecondary },
            ]}
          >
            Date
          </Text>
          <TextInput
            accessibilityLabel="Edit date"
            value={state.date}
            onChangeText={(value) =>
              setEditState((current) =>
                current ? { ...current, date: value } : current,
              )
            }
            placeholder="YYYY-MM-DD"
            placeholderTextColor={dashboard.textMuted}
            style={[
              styles.input,
              {
                backgroundColor: dashboard.card,
                borderColor: dashboard.divider,
                borderRadius: DashboardRadii.control,
                color: dashboard.text,
                padding: spacing.md,
              },
            ]}
          />
        </View>

        {hasEditPortionOptions ? (
          <SegmentedControl
            value={state.mode}
            disabled={savingEdit}
            options={[
              { value: 'grams', label: 'Grams', accessibilityLabel: 'Use grams' },
              {
                value: 'portion',
                label: 'Portion',
                accessibilityLabel: 'Use portion',
              },
            ]}
            onChange={(mode) => {
              setEditState((current) =>
                current ? { ...current, mode } : current,
              );
              setActionError(null);
            }}
          />
        ) : null}

        {useGramsInput ? (
          <View style={{ gap: spacing.sm }}>
            <Text
              style={[
                DashboardTypography.bodyStrong,
                { color: dashboard.text },
              ]}
            >
              Amount
            </Text>
            <View
              style={[
                styles.inputRow,
                {
                  backgroundColor: dashboard.secondaryBackground,
                  borderColor: dashboard.divider,
                  borderRadius: DashboardRadii.control,
                },
              ]}
            >
              <TextInput
                accessibilityLabel="Quantity in grams"
                value={state.gramsText}
                onChangeText={(value) => {
                  setEditState((current) =>
                    current ? { ...current, gramsText: value } : current,
                  );
                  setActionError(null);
                }}
                keyboardType="decimal-pad"
                placeholder="e.g. 100"
                placeholderTextColor={dashboard.textMuted}
                style={[styles.gramsInput, { color: dashboard.text }]}
              />
              <Text
                style={[
                  DashboardTypography.bodyStrong,
                  { color: dashboard.textMuted },
                ]}
              >
                g
              </Text>
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            <Text
              style={[
                DashboardTypography.caption,
                { color: dashboard.textSecondary },
              ]}
            >
              Portion
            </Text>
            {state.entry.standardPortions.map((portion) => {
              const active = state.portionId === portion.id;
              return (
                <Pressable
                  key={portion.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Select portion ${portion.label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setEditState((current) =>
                      current
                        ? {
                            ...current,
                            portionId: portion.id,
                            customPortion: null,
                            portionQuantityText:
                              parsePositiveNumber(
                                current.portionQuantityText,
                              ) === null
                                ? '1'
                                : current.portionQuantityText,
                          }
                        : current,
                    );
                    setActionError(null);
                  }}
                  style={[
                    styles.portionRow,
                    {
                      backgroundColor: active
                        ? dashboard.accentGlowSoft
                        : dashboard.card,
                      borderColor: active
                        ? dashboard.primaryAccent
                        : dashboard.divider,
                      borderRadius: DashboardRadii.control,
                    },
                  ]}
                >
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.text, flex: 1 },
                    ]}
                  >
                    {portion.label}
                  </Text>
                  <Text
                    style={[
                      DashboardTypography.caption,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    {formatPortionMeasurement(
                      portion.measurement.amount,
                      portion.measurement.unit,
                    )}
                  </Text>
                </Pressable>
              );
            })}
            {editCustomPortions.map((portion) => {
              const active = state.portionId === portion.id;
              return (
                <Pressable
                  key={portion.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Select portion ${portion.label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setEditState((current) =>
                      current
                        ? {
                            ...current,
                            portionId: portion.id,
                            customPortion: portion,
                            portionQuantityText:
                              parsePositiveNumber(
                                current.portionQuantityText,
                              ) === null
                                ? '1'
                                : current.portionQuantityText,
                          }
                        : current,
                    );
                    setActionError(null);
                  }}
                  style={[
                    styles.portionRow,
                    {
                      backgroundColor: active
                        ? dashboard.accentGlowSoft
                        : dashboard.card,
                      borderColor: active
                        ? dashboard.primaryAccent
                        : dashboard.divider,
                      borderRadius: DashboardRadii.control,
                    },
                  ]}
                >
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.text, flex: 1 },
                    ]}
                  >
                    {portion.label}
                  </Text>
                  <Text
                    style={[
                      DashboardTypography.caption,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    {formatPortionMeasurement(portion.weightGrams, 'g')}
                  </Text>
                </Pressable>
              );
            })}
            {state.portionId ? (
              <View style={{ gap: spacing.sm }}>
                <Text
                  style={[
                    DashboardTypography.bodyStrong,
                    { color: dashboard.text },
                  ]}
                >
                  Quantity
                </Text>
                <View
                  style={[
                    styles.inputRow,
                    {
                      backgroundColor: dashboard.secondaryBackground,
                      borderColor: dashboard.divider,
                      borderRadius: DashboardRadii.control,
                    },
                  ]}
                >
                  <TextInput
                    accessibilityLabel="Portion quantity"
                    value={state.portionQuantityText}
                    onChangeText={(value) => {
                      setEditState((current) =>
                        current
                          ? { ...current, portionQuantityText: value }
                          : current,
                      );
                      setActionError(null);
                    }}
                    keyboardType="decimal-pad"
                    placeholder="e.g. 1"
                    placeholderTextColor={dashboard.textMuted}
                    style={[styles.gramsInput, { color: dashboard.text }]}
                  />
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    portions
                  </Text>
                </View>
              </View>
            ) : null}
          </View>
        )}

        <MealCategorySelector
          value={state.mealCategory}
          disabled={savingEdit}
          onChange={(category) => {
            setEditState((current) =>
              current ? { ...current, mealCategory: category } : current,
            );
            setActionError(null);
          }}
        />

        <View style={{ gap: spacing.sm }}>
          <DashboardButton
            title="Save changes"
            onPress={handleSaveEdit}
            loading={savingEdit}
            disabled={savingEdit}
          />
          <DashboardButton
            title="Cancel"
            variant="secondary"
            onPress={() => {
              setEditState(null);
              setActionError(null);
            }}
            disabled={savingEdit}
          />
        </View>
      </View>
    );
  }

  function openCustomPortionForm() {
    setCustomPortionEditingId(null);
    setCustomPortionName('');
    setCustomPortionWeightText('');
    setShowCustomPortionForm(true);
    setCustomPortionError(null);
  }

  function renderCustomPortionEditor() {
    if (!showCustomPortionForm) {
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create custom portion"
          onPress={openCustomPortionForm}
          disabled={adding}
          hitSlop={8}
          style={({ pressed }) => [
            styles.customPortionLink,
            {
              opacity: adding
                ? DashboardOpacity.disabled
                : pressed
                  ? DashboardOpacity.pressed
                  : 1,
            },
          ]}
        >
          <Text
            style={[
              DashboardTypography.action,
              { color: dashboard.primaryAccent },
            ]}
          >
            + Create custom portion
          </Text>
        </Pressable>
      );
    }

    return (
      <View
        style={[
          styles.customPortionForm,
          {
            backgroundColor: dashboard.secondaryBackground,
            borderColor: dashboard.divider,
            borderRadius: DashboardRadii.control,
            padding: spacing.md,
            gap: spacing.sm,
          },
        ]}
      >
        <Text
          style={[DashboardTypography.bodyStrong, { color: dashboard.text }]}
        >
          {customPortionEditingId ? 'Edit custom portion' : 'New custom portion'}
        </Text>
        <TextInput
          accessibilityLabel="Custom portion name"
          value={customPortionName}
          onChangeText={(value) => {
            setCustomPortionName(value);
            setCustomPortionError(null);
          }}
          placeholder="Portion name, e.g. 1 bowl"
          placeholderTextColor={dashboard.textMuted}
          style={[
            styles.input,
            {
              backgroundColor: dashboard.card,
              borderColor: dashboard.divider,
              borderRadius: DashboardRadii.control,
              color: dashboard.text,
              padding: spacing.md,
            },
          ]}
        />
        <View
          style={[
            styles.inputRow,
            {
              backgroundColor: dashboard.card,
              borderColor: dashboard.divider,
              borderRadius: DashboardRadii.control,
            },
          ]}
        >
          <TextInput
            accessibilityLabel="Custom portion weight in grams"
            value={customPortionWeightText}
            onChangeText={(value) => {
              setCustomPortionWeightText(value);
              setCustomPortionError(null);
            }}
            keyboardType="decimal-pad"
            placeholder="Weight in grams, e.g. 150"
            placeholderTextColor={dashboard.textMuted}
            style={[styles.gramsInput, { color: dashboard.text }]}
          />
          <Text
            style={[
              DashboardTypography.bodyStrong,
              { color: dashboard.textMuted },
            ]}
          >
            g
          </Text>
        </View>
        {customPortionError ? (
          <Text
            accessibilityRole="alert"
            style={[
              DashboardTypography.caption,
              { color: dashboard.error },
            ]}
          >
            {customPortionError}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <DashboardButton
              title="Save custom portion"
              onPress={handleSaveCustomPortion}
              loading={savingCustomPortion}
              disabled={adding || savingCustomPortion}
            />
          </View>
          <View style={{ flex: 1 }}>
            <DashboardButton
              title="Cancel"
              variant="secondary"
              onPress={() => {
                setShowCustomPortionForm(false);
                setCustomPortionEditingId(null);
                setCustomPortionError(null);
              }}
              disabled={adding || savingCustomPortion}
            />
          </View>
        </View>
      </View>
    );
  }

  function renderSelectedFood() {
    if (!selectedFood) return null;
    const presentation = getFoodPresentation(selectedFood);
    const useGramsInput = amountMode === 'grams' || !hasPortionOptions;
    const visibleCustomPortions: CustomPortion[] = [
      ...(customPortion &&
      !selectedSavedPortions.some((portion) => portion.id === customPortion.id)
        ? [customPortion]
        : []),
      ...selectedSavedPortions,
    ];
    return (
      <View style={{ gap: spacing.lg }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to foods"
          onPress={() => {
            resetAddSelection();
            setActionError(null);
          }}
          hitSlop={8}
          style={{ alignSelf: 'flex-start' }}
        >
          <Text
            style={[
              DashboardTypography.bodyStrong,
              { color: dashboard.primaryAccent },
            ]}
          >
            ‹ Back to foods
          </Text>
        </Pressable>

        <View
          style={[
            styles.selectedHeader,
            {
              backgroundColor: dashboard.card,
              borderColor: dashboard.divider,
            },
          ]}
        >
          <FoodImage
            foodId={selectedFood.id}
            name={presentation.title}
            size={84}
          />
          <View style={{ flex: 1, gap: spacing.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Text
                style={[DashboardTypography.section, { color: dashboard.text, flex: 1 }]}
              >
                {presentation.title}
              </Text>
              {selectedPersonalFood ? (
                <Text
                  style={[
                    DashboardTypography.caption,
                    {
                      color: dashboard.primaryAccent,
                      borderWidth: DashboardBorders.hairline,
                      borderColor: dashboard.primaryAccent,
                      borderRadius: DashboardRadii.badge,
                      paddingHorizontal: spacing.sm,
                      paddingVertical: 2,
                    },
                  ]}
                >
                  My Food
                </Text>
              ) : null}
            </View>
            <Text
              style={[
                DashboardTypography.body,
                { color: dashboard.textSecondary },
              ]}
            >
              {selectedPersonalFood
                ? 'User-provided nutrition estimate'
                : presentation.subtitle}
            </Text>
            {selectedPersonalFood ? (
              <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit personal food"
                  onPress={() => openEditPersonalFood(selectedPersonalFood)}
                  hitSlop={8}
                >
                  <Text
                    style={[
                      DashboardTypography.action,
                      { color: dashboard.primaryAccent },
                    ]}
                  >
                    Edit
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete personal food"
                  onPress={() => setDeletePersonalTarget(selectedPersonalFood)}
                  hitSlop={8}
                >
                  <Text
                    style={[
                      DashboardTypography.action,
                      { color: dashboard.error },
                    ]}
                  >
                    Delete
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>

        {hasPortionOptions ? (
          <SegmentedControl
            value={amountMode}
            disabled={adding}
            options={[
              { value: 'grams', label: 'Grams', accessibilityLabel: 'Use grams' },
              {
                value: 'portion',
                label: 'Portion',
                accessibilityLabel: 'Use portion',
              },
            ]}
            onChange={(mode) => {
              setAmountMode(mode);
              setActionError(null);
            }}
          />
        ) : null}

        {useGramsInput ? (
          <View style={{ gap: spacing.sm }}>
            <Text
              style={[
                DashboardTypography.bodyStrong,
                { color: dashboard.text },
              ]}
            >
              Amount
            </Text>
            <View
              style={[
                styles.inputRow,
                {
                  backgroundColor: dashboard.secondaryBackground,
                  borderColor: dashboard.divider,
                  borderRadius: DashboardRadii.control,
                },
              ]}
            >
              <TextInput
                accessibilityLabel="Quantity in grams"
                value={gramsText}
                onChangeText={(value) => {
                  setGramsText(value);
                  setActionError(null);
                }}
                keyboardType="decimal-pad"
                placeholder="e.g. 100"
                placeholderTextColor={dashboard.textMuted}
                style={[styles.gramsInput, { color: dashboard.text }]}
              />
              <Text
                style={[
                  DashboardTypography.bodyStrong,
                  { color: dashboard.textMuted },
                ]}
              >
                g
              </Text>
            </View>
            <View style={{ gap: spacing.sm }}>
              {customPortion ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.sm,
                    backgroundColor: dashboard.secondaryBackground,
                    borderColor: dashboard.divider,
                    borderWidth: DashboardBorders.hairline,
                    borderRadius: DashboardRadii.control,
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.sm,
                  }}
                >
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.text, flex: 1 },
                    ]}
                  >
                    {customPortion.label}
                  </Text>
                  <Text
                    style={[
                      DashboardTypography.caption,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    {formatPortionMeasurement(customPortion.weightGrams, 'g')}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Edit custom portion"
                    onPress={() => handleEditCustomPortion(customPortion)}
                    hitSlop={8}
                  >
                    <Text
                      style={[
                        DashboardTypography.action,
                        { color: dashboard.primaryAccent },
                      ]}
                    >
                      Edit
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              {renderCustomPortionEditor()}
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            <Text
              style={[
                DashboardTypography.bodyStrong,
                { color: dashboard.text },
              ]}
            >
              Choose a portion
            </Text>
            {selectedStandardPortions.length > 0 ? (
              <Text
                style={[
                  DashboardTypography.caption,
                  { color: dashboard.textSecondary },
                ]}
              >
                Standard
              </Text>
            ) : null}
            {selectedStandardPortions.map((portion) => {
              const active = portionId === portion.id;
              return (
                <Pressable
                  key={portion.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Select portion ${portion.label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setPortionId(portion.id);
                    setCustomPortion(null);
                    if (parsePositiveNumber(portionQuantityText) === null) {
                      setPortionQuantityText('1');
                    }
                    setActionError(null);
                  }}
                  style={[
                    styles.portionRow,
                    {
                      backgroundColor: active
                        ? dashboard.accentGlowSoft
                        : dashboard.card,
                      borderColor: active
                        ? dashboard.primaryAccent
                        : dashboard.divider,
                      borderRadius: DashboardRadii.control,
                    },
                  ]}
                >
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.text, flex: 1 },
                    ]}
                  >
                    {portion.label}
                  </Text>
                  <Text
                    style={[
                      DashboardTypography.caption,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    {formatPortionMeasurement(
                      portion.measurement.amount,
                      portion.measurement.unit,
                    )}
                  </Text>
                </Pressable>
              );
            })}
            {visibleCustomPortions.length > 0 ? (
              <Text
                style={[
                  DashboardTypography.caption,
                  { color: dashboard.textSecondary },
                ]}
              >
                Saved custom
              </Text>
            ) : null}
            {visibleCustomPortions.map((portion) => {
              const active = portionId === portion.id;
              return (
                <View
                  key={portion.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.sm,
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Select portion ${portion.label}`}
                    accessibilityState={{ selected: active }}
                    onPress={() => selectCustomPortion(portion)}
                    style={[
                      styles.portionRow,
                      {
                        flex: 1,
                        backgroundColor: active
                          ? dashboard.accentGlowSoft
                          : dashboard.card,
                        borderColor: active
                          ? dashboard.primaryAccent
                          : dashboard.divider,
                        borderRadius: DashboardRadii.control,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        DashboardTypography.bodyStrong,
                        { color: dashboard.text, flex: 1 },
                      ]}
                    >
                      {portion.label}
                    </Text>
                    <Text
                      style={[
                        DashboardTypography.caption,
                        { color: dashboard.textMuted },
                      ]}
                    >
                      {formatPortionMeasurement(portion.weightGrams, 'g')}
                    </Text>
                  </Pressable>
                  {active ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Edit custom portion"
                      onPress={() => handleEditCustomPortion(portion)}
                      hitSlop={8}
                    >
                      <Text
                        style={[
                          DashboardTypography.action,
                          { color: dashboard.primaryAccent },
                        ]}
                      >
                        Edit
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
            {renderCustomPortionEditor()}
            {portionId ? (
              <View style={{ gap: spacing.sm }}>
                <Text
                  style={[
                    DashboardTypography.bodyStrong,
                    { color: dashboard.text },
                  ]}
                >
                  Quantity
                </Text>
                <View
                  style={[
                    styles.inputRow,
                    {
                      backgroundColor: dashboard.secondaryBackground,
                      borderColor: dashboard.divider,
                      borderRadius: DashboardRadii.control,
                    },
                  ]}
                >
                  <TextInput
                    accessibilityLabel="Portion quantity"
                    value={portionQuantityText}
                    onChangeText={(value) => {
                      setPortionQuantityText(value);
                      setActionError(null);
                    }}
                    keyboardType="decimal-pad"
                    placeholder="e.g. 1"
                    placeholderTextColor={dashboard.textMuted}
                    style={[styles.gramsInput, { color: dashboard.text }]}
                  />
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    portions
                  </Text>
                </View>
                {preview && preview.amount.kind === 'portion' ? (
                  <Text
                    style={[
                      DashboardTypography.body,
                      { color: dashboard.textSecondary },
                    ]}
                  >
                    Total weight:{' '}
                    {formatMeasurementNumber(
                      preview.amount.measurement.amount *
                        preview.amount.quantity,
                    )}{' '}
                    {preview.amount.measurement.unit}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        )}

        <MealCategorySelector
          value={mealCategory}
          disabled={adding}
          onChange={(category) => {
            setMealCategory(category);
            setActionError(null);
          }}
        />

        {preview ? (
          <View
            testID="nutrition-preview"
            style={[
              styles.previewCard,
              {
                backgroundColor: dashboard.card,
                borderColor: dashboard.divider,
                gap: spacing.xs,
              },
            ]}
          >
            <View style={styles.rowBetween}>
              <Text
                style={[
                  DashboardTypography.caption,
                  { color: dashboard.textSecondary },
                ]}
              >
                Nutrition
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  showPreviewDetails
                    ? 'Hide nutrition details'
                    : 'Show nutrition details'
                }
                onPress={() => setShowPreviewDetails((value) => !value)}
                hitSlop={8}
              >
                <Text
                  style={[
                    DashboardTypography.action,
                    { color: dashboard.primaryAccent },
                  ]}
                >
                  {showPreviewDetails ? 'Hide details' : 'Details'}
                </Text>
              </Pressable>
            </View>

            <View style={{ marginTop: spacing.xs, gap: 2 }}>
              <Text
                style={[
                  DashboardTypography.caption,
                  { color: dashboard.textMuted },
                ]}
              >
                Calories
              </Text>
              <Text style={[styles.previewCalories, { color: dashboard.text }]}>
                {formatNutrientAmount(preview.nutrients.energy_kcal, 'kcal')}
              </Text>
            </View>

            <View
              style={{
                borderTopWidth: DashboardBorders.hairline,
                borderTopColor: dashboard.divider,
                marginTop: spacing.md,
                paddingTop: spacing.md,
              }}
            >
              <PrimaryMacroRow
                values={preview.nutrients}
                macros={PREVIEW_MACROS}
              />
            </View>

            {showPreviewDetails ? (
              <NutritionDetails values={preview.nutrients} />
            ) : null}
          </View>
        ) : (
          <Text
            style={[
              DashboardTypography.caption,
              { color: dashboard.textMuted },
            ]}
          >
            Enter an amount to see nutrition.
          </Text>
        )}

        <DashboardButton
          title="Add to Log"
          onPress={handleAdd}
          loading={adding}
          disabled={adding || !preview || mealCategory === null}
        />
      </View>
    );
  }

  const logSections = [
    ...MEAL_CATEGORIES.map((category) => ({
      key: category,
      label: MEAL_CATEGORY_LABELS[category],
      entries: logs.filter((entry) => entry.mealCategory === category),
    })),
    {
      key: 'uncategorized',
      label: 'Uncategorized',
      entries: logs.filter((entry) => entry.mealCategory === null),
    },
  ].filter((section) => section.entries.length > 0);

  return (
    <View style={[styles.container, { backgroundColor: dashboard.background }]}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + spacing.lg,
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing['4xl'] + insets.bottom,
        }}
      >
        <View style={{ gap: spacing.xl }}>
          <View style={{ gap: spacing.md }}>
            {backButton}
            <Text
              style={[DashboardTypography.heroCompact, { color: dashboard.text }]}
            >
              Diet
            </Text>
            <View
              style={[
                styles.dateRow,
                {
                  backgroundColor: dashboard.card,
                  borderColor: dashboard.divider,
                  borderRadius: DashboardRadii.badge,
                  padding: spacing.xs,
                },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous day"
                onPress={() => changeDate(-1)}
                hitSlop={8}
                style={[
                  styles.dateButton,
                  {
                    backgroundColor: dashboard.secondaryBackground,
                    borderRadius: DashboardRadii.badge,
                  },
                ]}
              >
                <Text
                  style={[
                    DashboardTypography.button,
                    { color: dashboard.primaryAccent, lineHeight: 20 },
                  ]}
                >
                  ‹
                </Text>
              </Pressable>
              <Text
                accessibilityLabel={`Selected date ${date}`}
                style={[
                  DashboardTypography.bodyStrong,
                  { color: dashboard.text, flex: 1, textAlign: 'center' },
                ]}
              >
                {formatDateLabel(date)}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next day"
                onPress={() => changeDate(1)}
                hitSlop={8}
                style={[
                  styles.dateButton,
                  {
                    backgroundColor: dashboard.secondaryBackground,
                    borderRadius: DashboardRadii.badge,
                  },
                ]}
              >
                <Text
                  style={[
                    DashboardTypography.button,
                    { color: dashboard.primaryAccent, lineHeight: 20 },
                  ]}
                >
                  ›
                </Text>
              </Pressable>
            </View>
          </View>

          {actionError ? (
            <Text
              accessibilityRole="alert"
              style={[DashboardTypography.bodyStrong, { color: dashboard.error }]}
            >
              {actionError}
            </Text>
          ) : null}
          {actionMessage ? (
            <Text
              accessibilityRole="alert"
              style={[
                DashboardTypography.bodyStrong,
                { color: dashboard.success },
              ]}
            >
              {actionMessage}
            </Text>
          ) : null}

          <View
            style={[
              styles.summaryCard,
              {
                backgroundColor: dashboard.card,
                borderColor: dashboard.divider,
              },
            ]}
          >
            <View style={styles.rowBetween}>
              <Text
                style={[
                  DashboardTypography.caption,
                  { color: dashboard.textMuted },
                ]}
              >
                Daily totals
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  showSummaryDetails
                    ? 'Hide daily details'
                    : 'Show daily details'
                }
                onPress={() => setShowSummaryDetails((value) => !value)}
                hitSlop={8}
              >
                <Text
                  style={[
                    DashboardTypography.action,
                    { color: dashboard.primaryAccent },
                  ]}
                >
                  {showSummaryDetails ? 'Hide details' : 'Details'}
                </Text>
              </Pressable>
            </View>

            <View style={{ marginTop: spacing.sm, gap: 2 }}>
              <Text
                style={[
                  DashboardTypography.caption,
                  { color: dashboard.textSecondary },
                ]}
              >
                Calories
              </Text>
              <Text style={[styles.calorieValue, { color: dashboard.text }]}>
                {summary
                  ? formatNutrientAmount(summary.totals.energy_kcal, 'kcal')
                  : '—'}
              </Text>
            </View>

            <View
              style={{
                borderTopWidth: DashboardBorders.hairline,
                borderTopColor: dashboard.divider,
                marginTop: spacing.lg,
                paddingTop: spacing.md,
              }}
            >
              {summary ? (
                <PrimaryMacroRow values={summary.totals} />
              ) : (
                <View style={styles.macroRow}>
                  {PRIMARY_MACROS.map((nutrient) => (
                    <View key={nutrient.code} style={styles.macroCell}>
                      <Text
                        style={[
                          DashboardTypography.caption,
                          { color: dashboard.textMuted },
                        ]}
                      >
                        {nutrient.label}
                      </Text>
                      <Text
                        style={[
                          DashboardTypography.bodyStrong,
                          { color: dashboard.text, marginTop: 2 },
                        ]}
                      >
                        —
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {showSummaryDetails ? (
              <View
                style={[
                  styles.detailsBlock,
                  {
                    borderTopWidth: DashboardBorders.hairline,
                    borderTopColor: dashboard.divider,
                    marginTop: spacing.md,
                    paddingTop: spacing.md,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <Text
                    style={[
                      DashboardTypography.body,
                      { color: dashboard.textSecondary },
                    ]}
                  >
                    Fibre
                  </Text>
                  <Text
                    style={[
                      DashboardTypography.bodyStrong,
                      { color: dashboard.text },
                    ]}
                  >
                    {summary
                      ? formatNutrientAmount(summary.totals.fibre, 'g')
                      : '—'}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>

          {editState || (selectedFood && !showPersonalFoodForm) ? (
            <View style={{ gap: spacing.md }}>
              {editState
                ? renderEditPanel(editState)
                : renderSelectedFood()}
            </View>
          ) : null}

          <View style={{ gap: spacing.md }}>
            <View style={styles.rowBetween}>
              <Text
                style={[
                  DashboardTypography.section,
                  { color: dashboard.text, fontSize: 20, lineHeight: 26 },
                ]}
              >
                Food log
              </Text>
              {logs.length > 0 ? (
                <Text
                  style={[
                    DashboardTypography.caption,
                    { color: dashboard.textMuted },
                  ]}
                >
                  {logs.length === 1 ? '1 food' : `${logs.length} foods`}
                </Text>
              ) : null}
            </View>

            {loadingLogs && logs.length === 0 ? (
              <Text
                style={[
                  DashboardTypography.body,
                  { color: dashboard.textSecondary },
                ]}
              >
                Loading food logs...
              </Text>
            ) : loadError ? (
              <View style={{ gap: spacing.md }}>
                <Text
                  accessibilityRole="alert"
                  style={[DashboardTypography.body, { color: dashboard.error }]}
                >
                  {loadError}
                </Text>
                <DashboardButton
                  title="Try again"
                  onPress={() => {
                    setLoadingLogs(true);
                    setLoadError(null);
                    setReloadKey((value) => value + 1);
                  }}
                />
              </View>
            ) : logs.length === 0 ? (
              <View
                style={[
                  styles.emptyCard,
                  {
                    backgroundColor: dashboard.card,
                    borderColor: dashboard.divider,
                  },
                ]}
              >
                <Text
                  style={[
                    DashboardTypography.bodyStrong,
                    { color: dashboard.text },
                  ]}
                >
                  No foods logged
                </Text>
                <Text
                  style={[
                    DashboardTypography.caption,
                    { color: dashboard.textMuted, marginTop: 2 },
                  ]}
                >
                  Foods you add will appear here.
                </Text>
              </View>
            ) : (
              <View style={{ gap: spacing.xl }}>
                {logSections.map((section) => (
                  <View
                    key={section.key}
                    testID={`meal-section-${section.key}`}
                    style={{ gap: spacing.sm }}
                  >
                    <View style={styles.rowBetween}>
                      <Text
                        accessibilityRole="header"
                        testID={`meal-section-heading-${section.key}`}
                        style={[
                          DashboardTypography.cardTitle,
                          { color: dashboard.text },
                        ]}
                      >
                        {section.label}
                      </Text>
                      <Text
                        style={[
                          DashboardTypography.caption,
                          { color: dashboard.textMuted },
                        ]}
                      >
                        {section.entries.length}{' '}
                        {section.entries.length === 1 ? 'item' : 'items'}
                      </Text>
                    </View>
                    {section.entries.map((entry) => {
                      const presentation = getFoodPresentation(entry.food);
                      return (
                        <View
                          key={entry.id}
                          testID={`log-card-${entry.id}`}
                          style={[
                            styles.logCard,
                            {
                              backgroundColor: dashboard.card,
                              borderColor: dashboard.divider,
                            },
                          ]}
                        >
                    <FoodImage
                      foodId={entry.food.id}
                      name={presentation.title}
                      size={56}
                    />
                    <View style={{ flex: 1, gap: spacing.sm }}>
                      <View style={{ gap: 2 }}>
                        <View style={styles.rowBetween}>
                          <Text
                            style={[
                              DashboardTypography.cardTitle,
                              { color: dashboard.text, flex: 1 },
                            ]}
                          >
                            {presentation.title}
                          </Text>
                          <Text
                            testID={`log-calories-${entry.id}`}
                            style={[
                              DashboardTypography.bodyStrong,
                              { color: dashboard.text },
                            ]}
                          >
                            {formatNutrientAmount(
                              entry.nutrients.energy_kcal,
                              'kcal',
                            )}
                          </Text>
                        </View>
                        <Text
                          style={[
                            DashboardTypography.caption,
                            { color: dashboard.textMuted },
                          ]}
                        >
                          {formatResolvedAmount(entry.amount)}
                        </Text>
                        <Text
                          style={[
                            DashboardTypography.caption,
                            { color: dashboard.textSecondary },
                          ]}
                        >
                          {entry.mealCategory
                            ? MEAL_CATEGORY_LABELS[entry.mealCategory]
                            : 'Uncategorized'}
                        </Text>
                        <View style={styles.logMacroRow}>
                          {LOG_CARD_MACROS.map((macro) => (
                            <View
                              key={macro.code}
                              style={styles.logMacroCell}
                            >
                              <Text
                                style={[
                                  DashboardTypography.caption,
                                  { color: dashboard.textMuted },
                                ]}
                              >
                                {macro.label}
                              </Text>
                              <Text
                                testID={`log-macro-${macro.code}-${entry.id}`}
                                style={[
                                  DashboardTypography.caption,
                                  {
                                    color: dashboard[macro.colorToken],
                                    fontWeight: '700',
                                    marginTop: 1,
                                  },
                                ]}
                              >
                                {formatNutrientAmount(
                                  entry.nutrients[macro.code],
                                  'g',
                                )}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Edit log ${entry.id}`}
                          onPress={() => startEdit(entry)}
                          hitSlop={8}
                          style={[
                            styles.logAction,
                            {
                              backgroundColor: dashboard.secondaryBackground,
                              borderColor: dashboard.divider,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              DashboardTypography.action,
                              { color: dashboard.primaryAccent },
                            ]}
                          >
                            Edit
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Delete log ${entry.id}`}
                          onPress={() => setDeleteTarget(entry)}
                          hitSlop={8}
                          style={[
                            styles.logAction,
                            {
                              backgroundColor: dashboard.secondaryBackground,
                              borderColor: dashboard.divider,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              DashboardTypography.action,
                              { color: dashboard.error },
                            ]}
                          >
                            Delete
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            )}
          </View>


          {!editState && (!selectedFood || showPersonalFoodForm) ? (
            <View style={{ gap: spacing.md }}>
              <Text
                style={[
                  DashboardTypography.section,
                  { color: dashboard.text },
                ]}
              >
                Add food
              </Text>

              {availableItems.length === 0 && catalogReady ? (
                <DashboardEmptyState
                  title="No published foods available"
                  description="Foods appear here only after they are approved and published. You can still review your existing logs below."
                />
              ) : null}

              {availableItems.length > 0 || personalFoods.length > 0 ? (
                <>
                  <View
                    style={[
                      styles.searchBar,
                      {
                        backgroundColor: dashboard.card,
                        borderColor: searchFocused
                          ? dashboard.primaryAccent
                          : dashboard.divider,
                        borderRadius: DashboardRadii.tile,
                        paddingHorizontal: spacing.md,
                      },
                    ]}
                  >
                    <TextInput
                      accessibilityLabel="Search foods"
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      onFocus={() => setSearchFocused(true)}
                      onBlur={() => setSearchFocused(false)}
                      placeholder="Search foods"
                      placeholderTextColor={dashboard.textMuted}
                      returnKeyType="search"
                      style={[styles.searchInput, { color: dashboard.text }]}
                    />
                  </View>

                  {searchItems.length > 0 ? (
                    <View style={{ gap: spacing.sm }}>
                      {searchItems.map((item) => {
                        const presentation = getFoodPresentation(item.food);
                        return (
                          <Pressable
                            key={item.food.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Select ${item.food.displayName}`}
                            onPress={() => selectFood(item)}
                            style={({ pressed }) => [
                              styles.foodCard,
                              {
                                backgroundColor: dashboard.card,
                                borderColor: dashboard.divider,
                                opacity: pressed
                                  ? DashboardOpacity.pressed
                                  : 1,
                              },
                            ]}
                          >
                            <FoodImage
                              foodId={item.food.id}
                              name={presentation.title}
                              size={56}
                            />
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text
                                style={[
                                  DashboardTypography.cardTitle,
                                  { color: dashboard.text },
                                ]}
                              >
                                {presentation.title}
                              </Text>
                              <Text
                                style={[
                                  DashboardTypography.caption,
                                  { color: dashboard.textMuted },
                                ]}
                              >
                                {presentation.subtitle}
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.addGlyph,
                                {
                                  backgroundColor:
                                    dashboard.secondaryBackground,
                                  borderColor: dashboard.divider,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.addGlyphText,
                                  { color: dashboard.primaryAccent },
                                ]}
                              >
                                +
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  {matchingPersonalFoods.length > 0 ? (
                    <View style={{ gap: spacing.sm }}>
                      {matchingPersonalFoods.map((food) => (
                        <Pressable
                          key={food.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Select ${food.name}`}
                          onPress={() => selectPersonalFood(food)}
                          style={({ pressed }) => [
                            styles.foodCard,
                            {
                              backgroundColor: dashboard.card,
                              borderColor: dashboard.divider,
                              opacity: pressed
                                ? DashboardOpacity.pressed
                                : 1,
                            },
                          ]}
                        >
                          <FoodImage
                            foodId={food.id}
                            name={food.name}
                            size={56}
                          />
                          <View style={{ flex: 1, gap: 2 }}>
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: spacing.sm,
                              }}
                            >
                              <Text
                                style={[
                                  DashboardTypography.cardTitle,
                                  { color: dashboard.text },
                                ]}
                              >
                                {food.name}
                              </Text>
                              <Text
                                style={[
                                  DashboardTypography.caption,
                                  {
                                    color: dashboard.primaryAccent,
                                    borderWidth: DashboardBorders.hairline,
                                    borderColor: dashboard.primaryAccent,
                                    borderRadius: DashboardRadii.badge,
                                    paddingHorizontal: spacing.sm,
                                    paddingVertical: 2,
                                  },
                                ]}
                              >
                                My Food
                              </Text>
                            </View>
                            <Text
                              style={[
                                DashboardTypography.caption,
                                { color: dashboard.textMuted },
                              ]}
                            >
                              User-provided nutrition estimate
                              {food.category ? ` · ${food.category}` : ''}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.addGlyph,
                              {
                                backgroundColor:
                                  dashboard.secondaryBackground,
                                borderColor: dashboard.divider,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.addGlyphText,
                                { color: dashboard.primaryAccent },
                              ]}
                            >
                              +
                            </Text>
                          </View>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}

                  {searchItems.length === 0 &&
                  matchingPersonalFoods.length === 0 &&
                  searchQuery.trim() !== '' ? (
                    <View
                      style={[
                        styles.emptyCard,
                        {
                          backgroundColor: dashboard.card,
                          borderColor: dashboard.divider,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          DashboardTypography.bodyStrong,
                          { color: dashboard.text },
                        ]}
                      >
                        No matching foods
                      </Text>
                      <Text
                        style={[
                          DashboardTypography.caption,
                          { color: dashboard.textMuted, marginTop: 2 },
                        ]}
                      >
                        Try a different name.
                      </Text>
                    </View>
                  ) : null}
                </>
              ) : null}

              {!showPersonalFoodForm ? (
                <DashboardButton
                  title="Can't find your food? Create your own food."
                  variant="secondary"
                  onPress={openCreatePersonalFood}
                  disabled={savingPersonalFood}
                />
              ) : (
                <View
                  style={[
                    styles.emptyCard,
                    {
                      backgroundColor: dashboard.card,
                      borderColor: dashboard.divider,
                      gap: spacing.sm,
                    },
                  ]}
                >
                  <Text
                    style={[
                      DashboardTypography.cardTitle,
                      { color: dashboard.text },
                    ]}
                  >
                    {personalFoodEditingId ? 'Edit personal food' : 'Create personal food'}
                  </Text>
                  <Text
                    style={[
                      DashboardTypography.caption,
                      { color: dashboard.textMuted },
                    ]}
                  >
                    Nutrition values are your own estimates, not USDA-verified.
                  </Text>
                  <TextInput
                    accessibilityLabel="Personal food name"
                    value={personalFoodForm.name}
                    onChangeText={(value) => {
                      setPersonalFoodForm((current) => ({
                        ...current,
                        name: value,
                      }));
                      setPersonalFoodError(null);
                    }}
                    placeholder="Food name"
                    placeholderTextColor={dashboard.textMuted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: dashboard.secondaryBackground,
                        borderColor: dashboard.divider,
                        borderRadius: DashboardRadii.control,
                        color: dashboard.text,
                        padding: spacing.md,
                      },
                    ]}
                  />
                  {(
                    [
                      ['calories', 'Calories per 100 g'],
                      ['protein', 'Protein per 100 g'],
                      ['carbs', 'Carbohydrates per 100 g'],
                      ['fat', 'Fat per 100 g'],
                    ] as const
                  ).map(([field, label]) => (
                    <TextInput
                      key={field}
                      accessibilityLabel={label}
                      value={personalFoodForm[field]}
                      onChangeText={(value) => {
                        setPersonalFoodForm((current) => ({
                          ...current,
                          [field]: value,
                        }));
                        setPersonalFoodError(null);
                      }}
                      keyboardType="decimal-pad"
                      placeholder={label}
                      placeholderTextColor={dashboard.textMuted}
                      style={[
                        styles.input,
                        {
                          backgroundColor: dashboard.secondaryBackground,
                          borderColor: dashboard.divider,
                          borderRadius: DashboardRadii.control,
                          color: dashboard.text,
                          padding: spacing.md,
                        },
                      ]}
                    />
                  ))}
                  <TextInput
                    accessibilityLabel="Fibre per 100 g"
                    value={personalFoodForm.fibre}
                    onChangeText={(value) => {
                      setPersonalFoodForm((current) => ({
                        ...current,
                        fibre: value,
                      }));
                      setPersonalFoodError(null);
                    }}
                    keyboardType="decimal-pad"
                    placeholder="Fibre per 100 g (optional)"
                    placeholderTextColor={dashboard.textMuted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: dashboard.secondaryBackground,
                        borderColor: dashboard.divider,
                        borderRadius: DashboardRadii.control,
                        color: dashboard.text,
                        padding: spacing.md,
                      },
                    ]}
                  />
                  <TextInput
                    accessibilityLabel="Description or notes"
                    value={personalFoodForm.description}
                    onChangeText={(value) =>
                      setPersonalFoodForm((current) => ({
                        ...current,
                        description: value,
                      }))
                    }
                    placeholder="Description or notes (optional)"
                    placeholderTextColor={dashboard.textMuted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: dashboard.secondaryBackground,
                        borderColor: dashboard.divider,
                        borderRadius: DashboardRadii.control,
                        color: dashboard.text,
                        padding: spacing.md,
                      },
                    ]}
                  />
                  <TextInput
                    accessibilityLabel="Personal category"
                    value={personalFoodForm.category}
                    onChangeText={(value) =>
                      setPersonalFoodForm((current) => ({
                        ...current,
                        category: value,
                      }))
                    }
                    placeholder="Category (optional)"
                    placeholderTextColor={dashboard.textMuted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: dashboard.secondaryBackground,
                        borderColor: dashboard.divider,
                        borderRadius: DashboardRadii.control,
                        color: dashboard.text,
                        padding: spacing.md,
                      },
                    ]}
                  />
                  {personalFoodError ? (
                    <Text
                      accessibilityRole="alert"
                      style={[
                        DashboardTypography.caption,
                        { color: dashboard.error },
                      ]}
                    >
                      {personalFoodError}
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <View style={{ flex: 1 }}>
                      <DashboardButton
                        title="Save personal food"
                        onPress={handleSavePersonalFood}
                        loading={savingPersonalFood}
                        disabled={savingPersonalFood}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <DashboardButton
                        title="Cancel"
                        variant="secondary"
                        onPress={() => {
                          setShowPersonalFoodForm(false);
                          setPersonalFoodEditingId(null);
                          setPersonalFoodError(null);
                        }}
                        disabled={savingPersonalFood}
                      />
                    </View>
                  </View>
                </View>
              )}
            </View>
          ) : null}
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="Delete food log?"
        message={
          deleteTarget
            ? `Remove ${getFoodPresentation(deleteTarget.food).title} from ${deleteTarget.date}? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />

      <ConfirmDialog
        visible={deletePersonalTarget !== null}
        title="Delete personal food?"
        message={
          deletePersonalTarget
            ? `Remove ${deletePersonalTarget.name} from your food library? Existing food logs and their nutrition history will be kept.`
            : ''
        }
        confirmLabel="Delete"
        loading={deletingPersonalFood}
        onConfirm={handleConfirmDeletePersonalFood}
        onCancel={() => {
          if (!deletingPersonalFood) setDeletePersonalTarget(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: DashboardBorders.hairline,
    gap: 8,
  },
  dateButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCard: {
    borderWidth: DashboardBorders.hairline,
    borderRadius: DashboardRadii.card,
    padding: 20,
    ...DashboardShadows.card,
  },
  calorieValue: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  previewCalories: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  macroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  macroCell: {
    flex: 1,
  },
  detailsBlock: {
    borderTopWidth: 0,
  },
  segmentRow: {
    flexDirection: 'row',
    borderWidth: DashboardBorders.hairline,
    padding: 3,
    gap: 3,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  searchBar: {
    borderWidth: DashboardBorders.hairline,
    minHeight: 52,
    justifyContent: 'center',
  },
  searchInput: {
    fontSize: 16,
    paddingVertical: 0,
    minHeight: 48,
  },
  foodCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: DashboardBorders.hairline,
    borderRadius: DashboardRadii.tile,
    padding: 10,
  },
  addGlyph: {
    width: 32,
    height: 32,
    borderRadius: DashboardRadii.badge,
    borderWidth: DashboardBorders.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addGlyphText: {
    fontSize: 22,
    lineHeight: 24,
    fontWeight: '500',
  },
  emptyCard: {
    borderWidth: DashboardBorders.hairline,
    borderRadius: DashboardRadii.control,
    padding: 16,
  },
  selectedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: DashboardBorders.hairline,
    borderRadius: DashboardRadii.card,
    padding: 16,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: DashboardBorders.hairline,
    paddingHorizontal: 14,
    gap: 8,
  },
  input: {
    borderWidth: DashboardBorders.hairline,
    fontSize: 16,
  },
  gramsInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 14,
    minHeight: 50,
  },
  portionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: DashboardBorders.hairline,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
  },
  mealCategoryPanel: {
    borderWidth: DashboardBorders.hairline,
  },
  mealCategoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  mealCategoryChip: {
    flexBasis: '46%',
    flexGrow: 1,
    borderWidth: DashboardBorders.hairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCard: {
    borderWidth: DashboardBorders.hairline,
    borderRadius: DashboardRadii.card,
    padding: 20,
  },
  customPortionLink: {
    alignSelf: 'flex-start',
    minHeight: 36,
    paddingVertical: 6,
    justifyContent: 'center',
  },
  customPortionForm: {
    borderWidth: DashboardBorders.hairline,
  },
  logCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderWidth: DashboardBorders.hairline,
    borderRadius: DashboardRadii.tile,
    padding: 12,
  },
  logMacroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  logMacroCell: {
    flex: 1,
    minWidth: 0,
  },
  logAction: {
    borderWidth: DashboardBorders.hairline,
    borderRadius: DashboardRadii.badge,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 32,
    justifyContent: 'center',
  },
});
