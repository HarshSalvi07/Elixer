/// <reference types="jest" />

import { StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { DietScreenContent } from '@/components/diet/DietScreenContent';
import { DEFAULT_SOURCE_LICENCE_POLICIES } from '@/services/food-catalogue/food-catalogue.constants';
import {
  PUBLISHED_FOOD_CATALOGUE_ENTRIES,
  PUBLISHED_SOURCE_LICENCE_POLICIES,
} from '@/services/food-catalogue/food-catalogue.published.generated';
import { buildFoodCatalogueSearchIndex } from '@/services/food-catalogue/food-catalogue.search';
import type {
  CatalogueSearchEntry,
  CatalogueSearchIndex,
  CanonicalFood,
  ExternalFoodSourceId,
  ExternalMetadataOrigin,
  ExternalSourceRecord,
  NutrientValues,
  NutritionProfile,
  SourceLicencePolicy,
  StandardPortion,
} from '@/services/food-catalogue/food-catalogue.types';
import { calculateDailyNutritionTotals, calculateFoodLogNutrients } from '@/services/food-logging/food-logging.calculation';
import type { FoodLogRepository } from '@/services/food-logging/food-logging.repository';
import {
  buildPersonalFoodSnapshot,
  normalizePersonalFood,
  normalizePersonalFoodInput,
} from '@/services/food-logging/food-logging.personal-food';
import type {
  FoodLogEntry,
  PersonalFood,
  SavedCustomPortion,
} from '@/services/food-logging/food-logging.types';
import { DashboardColors } from '@/theme/colors';
import { ThemeProvider } from '@/theme/ThemeProvider';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const USER_ID = '11111111-1111-4111-8111-111111111111';
const DATE = '2026-12-28';
const NEXT_DATE = '2026-12-29';

const ACCEPTED_POLICIES: readonly SourceLicencePolicy[] =
  DEFAULT_SOURCE_LICENCE_POLICIES.map((policy) =>
    policy.sourceId === 'elixer_authored'
      ? policy
      : { ...policy, acceptanceStatus: 'accepted' as const },
  );

const ELIXER_ORIGIN = {
  kind: 'elixer_authored' as const,
  authoredVersion: '2026-12-25',
  licenceId: 'ELIXER-INTERNAL' as const,
};

function externalOrigin(
  sourceId: ExternalFoodSourceId,
  sourceVersion: string,
  sourceRecordId: string,
): ExternalMetadataOrigin {
  return {
    kind: 'external_source',
    sourceId,
    sourceVersion,
    sourceRecordId,
    licenceId: 'CC0-1.0',
  };
}

function foundationValues(overrides: Partial<NutrientValues> = {}): NutrientValues {
  return {
    energy_kcal: 130,
    protein: 2.7,
    carbohydrate: 28.2,
    fat: 0.3,
    fibre: null,
    sugar: 0,
    saturated_fat: null,
    sodium: null,
    ...overrides,
  };
}

function makeFood(overrides: Partial<CanonicalFood> = {}): CanonicalFood {
  return {
    id: 'food-1',
    displayName: 'Rice, cooked',
    category: 'grains_and_pasta',
    foodKind: 'cooked',
    preparationState: 'cooked',
    status: 'approved',
    ...overrides,
  };
}

function makeSourceRecord(
  overrides: Partial<ExternalSourceRecord> = {},
): ExternalSourceRecord {
  return {
    recordId: 'record-1',
    sourceId: 'usda_fdc_foundation',
    sourceVersion: '2026-10-29',
    sourceRecordId: '12345',
    originalName: 'Rice, cooked',
    licenceId: 'CC0-1.0',
    mapping: { status: 'mapped', canonicalFoodId: 'food-1' },
    ...overrides,
  };
}

function makeProfile(
  overrides: Partial<NutritionProfile> = {},
): NutritionProfile {
  return {
    id: 'profile-1',
    version: '1.0.0',
    canonicalFoodId: 'food-1',
    origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '12345'),
    basis: { quantity: 100, unit: 'g' },
    values: foundationValues(),
    status: 'approved',
    ...overrides,
  };
}

function makePortion(
  overrides: Partial<StandardPortion> = {},
): StandardPortion {
  return {
    id: 'portion-1',
    foodId: 'food-1',
    label: '1 bowl',
    measurement: { amount: 180, unit: 'g' },
    origin: ELIXER_ORIGIN,
    ...overrides,
  };
}

function foundationRiceEntry(): CatalogueSearchEntry {
  return {
    food: makeFood(),
    sourceRecord: makeSourceRecord(),
    profile: makeProfile(),
    aliases: [],
    standardPortions: [makePortion()],
    published: true,
  };
}

function srRiceEntry(): CatalogueSearchEntry {
  return {
    food: makeFood(),
    sourceRecord: makeSourceRecord({
      recordId: 'record-2',
      sourceId: 'usda_fdc_sr_legacy',
      sourceVersion: '2018-04',
      sourceRecordId: '45678',
      mapping: { status: 'mapped', canonicalFoodId: 'food-1' },
    }),
    profile: makeProfile({
      id: 'profile-2',
      origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '45678'),
      values: foundationValues({
        energy_kcal: 123,
        protein: 2.5,
        carbohydrate: 27.1,
        fat: 0.2,
        fibre: 1.2,
        sugar: 0,
        saturated_fat: 0.1,
        sodium: 5,
      }),
    }),
    aliases: [],
    standardPortions: [
      makePortion({
        id: 'sr-portion-1',
        label: '1 cup',
        measurement: { amount: 158, unit: 'g' },
        origin: externalOrigin('usda_fdc_sr_legacy', '2018-04', '45678'),
      }),
    ],
    published: true,
  };
}

function buildAcceptedIndex(entries: CatalogueSearchEntry[]): CatalogueSearchIndex {
  return buildFoodCatalogueSearchIndex(entries, {
    policies: ACCEPTED_POLICIES,
  });
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function createFakeRepository(index: CatalogueSearchIndex) {
  let logs: FoodLogEntry[] = [];
  let personalFoods: PersonalFood[] = [];
  let customPortions: SavedCustomPortion[] = [];
  let sequence = 0;
  const setLogs = (nextLogs: FoodLogEntry[]) => {
    logs = nextLogs;
  };

  const repository: FoodLogRepository = {
    createFoodLog: jest.fn(async (_userId, input) => {
      let food: FoodLogEntry['food'];
      let sourceRecord: FoodLogEntry['sourceRecord'];
      let profile: FoodLogEntry['profile'];
      let standardPortions: FoodLogEntry['standardPortions'] = [];
      if (input.personalFoodId) {
        const personalFood = personalFoods.find(
          (foodItem) => foodItem.id === input.personalFoodId,
        );
        if (!personalFood) throw new Error('missing personal food');
        const snapshot = buildPersonalFoodSnapshot(personalFood);
        food = clone(snapshot.food);
        sourceRecord = clone(snapshot.sourceRecord);
        profile = clone(snapshot.profile);
      } else {
        const item = index.byId.get(input.canonicalFoodId);
        if (!item) throw new Error('missing food');
        const source = [...item.sources].sort((left, right) => {
          const priority = (sourceId: ExternalFoodSourceId) =>
            sourceId === 'usda_fdc_foundation' ? 0 : 1;
          return (
            priority(left.sourceRecord.sourceId) -
            priority(right.sourceRecord.sourceId)
          );
        })[0];
        if (!source) throw new Error('missing source');
        food = clone(item.food);
        sourceRecord = clone(source.sourceRecord);
        profile = clone(source.profile);
        standardPortions = clone(source.standardPortions);
      }
      const calculation = calculateFoodLogNutrients(
        profile,
        input.amount,
        standardPortions,
      );
      const entry: FoodLogEntry = {
        id: input.id,
        date: input.date,
        revision: 1,
        mealCategory: input.mealCategory,
        food,
        sourceRecord,
        profile,
        standardPortions,
        customPortion: clone(calculation.customPortion),
        amount: clone(calculation.amount),
        nutrients: clone(calculation.nutrients),
      };
      logs.push(entry);
      return entry;
    }),
    getFoodLogsByDate: jest.fn(async (_userId, date) =>
      logs
        .filter((entry) => entry.date === date)
        .sort((left, right) => (left.id < right.id ? -1 : 1)),
    ),
    updateFoodLog: jest.fn(async (_userId, id, updates) => {
      const position = logs.findIndex((entry) => entry.id === id);
      if (position === -1) throw new Error('missing log');
      const existing = logs[position];
      let amount = existing.amount;
      let nutrients = existing.nutrients;
      let customPortion = existing.customPortion;
      if (updates.amount !== undefined) {
        const calculation = calculateFoodLogNutrients(
          existing.profile,
          updates.amount,
          existing.standardPortions,
        );
        amount = clone(calculation.amount);
        nutrients = clone(calculation.nutrients);
        customPortion = clone(calculation.customPortion);
      }
      const updated: FoodLogEntry = {
        ...existing,
        date: updates.date ?? existing.date,
        revision: existing.revision + 1,
        mealCategory:
          updates.mealCategory === undefined
            ? existing.mealCategory
            : updates.mealCategory,
        customPortion,
        amount,
        nutrients,
      };
      logs[position] = updated;
      return updated;
    }),
    deleteFoodLog: jest.fn(async (_userId, id) => {
      const position = logs.findIndex((entry) => entry.id === id);
      if (position === -1) throw new Error('missing log');
      const [removed] = logs.splice(position, 1);
      return removed;
    }),
    getDailyNutritionSummary: jest.fn(async (_userId, date) =>
      calculateDailyNutritionTotals(
        date,
        logs.filter((entry) => entry.date === date),
      ),
    ),
    getPersonalFoods: jest.fn(async () => clone(personalFoods)),
    createPersonalFood: jest.fn(async (_userId, input) => {
      const normalized = normalizePersonalFoodInput(input);
      if (
        personalFoods.some(
          (food) => food.name.toLowerCase() === normalized.name.toLowerCase(),
        )
      ) {
        throw new Error('A personal food with this name already exists.');
      }
      sequence += 1;
      const saved: PersonalFood = {
        id: `personal-food-${sequence}`,
        ...normalized,
      };
      personalFoods = [...personalFoods, saved];
      return clone(saved);
    }),
    updatePersonalFood: jest.fn(async (_userId, id, updates) => {
      const existing = personalFoods.find((food) => food.id === id);
      if (!existing) throw new Error('personal food not found');
      const normalized = normalizePersonalFood(id, { ...existing, ...updates });
      if (
        personalFoods.some(
          (food) =>
            food.id !== id &&
            food.name.toLowerCase() === normalized.name.toLowerCase(),
        )
      ) {
        throw new Error('A personal food with this name already exists.');
      }
      const saved: PersonalFood = normalized;
      personalFoods = personalFoods.map((food) =>
        food.id === id ? saved : food,
      );
      return clone(saved);
    }),
    deletePersonalFood: jest.fn(async (_userId, id) => {
      const existing = personalFoods.find((food) => food.id === id);
      if (!existing) throw new Error('personal food not found');
      personalFoods = personalFoods.filter((food) => food.id !== id);
      customPortions = customPortions.filter(
        (portion) => portion.foodId !== id,
      );
      return clone(existing);
    }),
    getCustomPortions: jest.fn(async (_userId, foodId) =>
      clone(
        foodId
          ? customPortions.filter((portion) => portion.foodId === foodId)
          : customPortions,
      ),
    ),
    createCustomPortion: jest.fn(async (_userId, input) => {
      if (
        customPortions.some(
          (portion) =>
            portion.foodId === input.foodId &&
            (portion.id === input.portionId ||
              portion.label.toLowerCase() === input.label.trim().toLowerCase()),
        )
      ) {
        throw new Error('A custom portion with this name already exists.');
      }
      const saved: SavedCustomPortion = {
        id: input.portionId,
        foodId: input.foodId,
        label: input.label.trim(),
        weightGrams: input.weightGrams,
      };
      customPortions = [...customPortions, saved];
      return clone(saved);
    }),
    updateCustomPortion: jest.fn(async (_userId, id, updates) => {
      const existing = customPortions.find((portion) => portion.id === id);
      if (!existing) throw new Error('custom portion not found');
      const nextLabel = updates.label ?? existing.label;
      const nextWeight = updates.weightGrams ?? existing.weightGrams;
      if (
        customPortions.some(
          (portion) =>
            portion.id !== id &&
            portion.foodId === existing.foodId &&
            portion.label.toLowerCase() === nextLabel.trim().toLowerCase(),
        )
      ) {
        throw new Error('A custom portion with this name already exists.');
      }
      const saved: SavedCustomPortion = {
        ...existing,
        label: nextLabel.trim(),
        weightGrams: nextWeight,
      };
      customPortions = customPortions.map((portion) =>
        portion.id === id ? saved : portion,
      );
      return clone(saved);
    }),
    deleteCustomPortion: jest.fn(async (_userId, id) => {
      const existing = customPortions.find((portion) => portion.id === id);
      if (!existing) throw new Error('custom portion not found');
      customPortions = customPortions.filter((portion) => portion.id !== id);
      return clone(existing);
    }),
  };

  return {
    repository,
    getLogs: () => logs,
    getPersonalFoods: () => personalFoods,
    getCustomPortions: () => customPortions,
    setLogs,
  };
}

function renderDiet(options: {
  index: CatalogueSearchIndex;
  repository: FoodLogRepository;
  userId?: string | null;
  authLoading?: boolean;
}) {
  return render(
    <ThemeProvider>
      <DietScreenContent
        userId={options.userId === undefined ? USER_ID : options.userId}
        authLoading={options.authLoading ?? false}
        index={options.index}
        repository={options.repository}
        initialDate={DATE}
        onBack={jest.fn()}
      />
    </ThemeProvider>,
  );
}

async function openFood(query: string, name = query) {
  await fireEvent.changeText(screen.getByLabelText('Search foods'), query);
  await fireEvent.press(await screen.findByLabelText(`Select ${name}`));
}

async function chooseMealCategory(label = 'Breakfast') {
  await fireEvent.press(screen.getByLabelText(`Select meal category ${label}`));
}

function makeAlmondEntry(): CatalogueSearchEntry {
  return {
    food: makeFood({
      id: 'food-almond',
      displayName: 'Almonds',
      category: 'nuts_and_seeds',
      foodKind: 'raw',
      preparationState: 'raw',
    }),
    sourceRecord: makeSourceRecord({
      recordId: 'record-almond',
      sourceRecordId: '77777',
      mapping: { status: 'mapped', canonicalFoodId: 'food-almond' },
    }),
    profile: makeProfile({
      id: 'profile-almond',
      canonicalFoodId: 'food-almond',
      origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '77777'),
      values: foundationValues({ energy_kcal: 100 }),
    }),
    aliases: [],
    standardPortions: [
      makePortion({
        id: 'portion-24',
        foodId: 'food-almond',
        label: '1 serving',
        measurement: { amount: 24, unit: 'g' },
      }),
    ],
    published: true,
  };
}

function makeQuinoaEntry(
  values: Partial<NutrientValues> = {},
): CatalogueSearchEntry {
  return {
    food: makeFood({
      id: 'food-quinoa',
      displayName: 'Quinoa, cooked',
      category: 'grains_and_pasta',
      foodKind: 'cooked',
      preparationState: 'cooked',
    }),
    sourceRecord: makeSourceRecord({
      recordId: 'record-quinoa',
      sourceRecordId: '88888',
      originalName: 'Quinoa, cooked',
      mapping: { status: 'mapped', canonicalFoodId: 'food-quinoa' },
    }),
    profile: makeProfile({
      id: 'profile-quinoa',
      canonicalFoodId: 'food-quinoa',
      origin: externalOrigin('usda_fdc_foundation', '2026-10-29', '88888'),
      values: foundationValues({
        energy_kcal: 120,
        protein: 4.4,
        carbohydrate: 21.3,
        fat: 1.9,
        ...values,
      }),
    }),
    aliases: [],
    standardPortions: [],
    published: true,
  };
}

describe('DietScreenContent', () => {
  it('shows a clear empty catalogue state and empty daily log', async () => {
    const index = buildAcceptedIndex([]);
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });

    expect(await screen.findByText('No published foods available')).toBeTruthy();
    expect(screen.getByText('No foods logged')).toBeTruthy();
    expect(await screen.findByText('0.0 kcal')).toBeTruthy();
    expect(screen.getAllByText('0.0 g').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText('Fibre')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show daily details'));
    expect(screen.getByText('Fibre')).toBeTruthy();
    expect(repository.getFoodLogsByDate).toHaveBeenCalledWith(USER_ID, DATE);
    expect(repository.getDailyNutritionSummary).toHaveBeenCalledWith(
      USER_ID,
      DATE,
    );
  });

  it('renders auth and loading states without querying logs', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository } = createFakeRepository(index);

    const view = await renderDiet({
      index,
      repository,
      authLoading: true,
    });
    expect(screen.getByText('Checking sign-in...')).toBeTruthy();
    expect(repository.getFoodLogsByDate).not.toHaveBeenCalled();

    await view.rerender(
      <ThemeProvider>
        <DietScreenContent
          userId={null}
          authLoading={false}
          index={index}
          repository={repository}
          initialDate={DATE}
          onBack={jest.fn()}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('Sign in required')).toBeTruthy();
    expect(repository.getFoodLogsByDate).not.toHaveBeenCalled();
  });

  it('disables Add to Log until a valid quantity is chosen and rejects invalid input', async () => {
    const index = buildAcceptedIndex([
      foundationRiceEntry(),
      srRiceEntry(),
    ]);
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Rice', 'Rice, cooked');

    const addButton = () => screen.getByLabelText('Add to Log');
    const addDisabled = () =>
      addButton().props.accessibilityState?.disabled === true;

    const addLabelStyle = () =>
      StyleSheet.flatten(screen.getByText('Add to Log').props.style);
    const addSurfaceStyle = () =>
      StyleSheet.flatten(
        screen.getByTestId('dashboard-button-surface').props.style,
      );

    expect(addDisabled()).toBe(true);
    expect(addLabelStyle().color).toBe(DashboardColors.textMuted);
    expect(addSurfaceStyle().backgroundColor).toBe(
      DashboardColors.secondaryBackground,
    );
    expect(addSurfaceStyle().borderColor).toBe(DashboardColors.divider);
    await fireEvent.press(addButton());
    expect(repository.createFoodLog).not.toHaveBeenCalled();

    for (const invalid of ['', ' ', '0', '-5', 'abc']) {
      await fireEvent.changeText(
        screen.getByLabelText('Quantity in grams'),
        invalid,
      );
      expect(addDisabled()).toBe(true);
      await fireEvent.press(addButton());
      expect(repository.createFoodLog).not.toHaveBeenCalled();
    }

    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );
    expect(addDisabled()).toBe(true);
    await chooseMealCategory();
    expect(addDisabled()).toBe(false);
    expect(addLabelStyle().color).toBe(DashboardColors.onAccent);
    expect(addSurfaceStyle().backgroundColor).toBeUndefined();
    expect(addSurfaceStyle().borderColor).toBe('transparent');

    await fireEvent.press(screen.getByLabelText('Use portion'));
    expect(addDisabled()).toBe(true);
    await fireEvent.press(screen.getByLabelText('Select portion 1 bowl'));
    expect(addDisabled()).toBe(false);
  });

  it('does not expose manual source-selection controls or source labels', async () => {
    const index = buildAcceptedIndex([
      foundationRiceEntry(),
      srRiceEntry(),
    ]);
    const { repository } = createFakeRepository(index);
    await repository.createFoodLog(USER_ID, {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });

    await renderDiet({ index, repository });

    expect(await screen.findByText('100 g')).toBeTruthy();
    expect(screen.queryByText(/^USDA · /)).toBeNull();
    await openFood('Rice', 'Rice, cooked');
    expect(screen.queryByText(/Choose nutrition data/i)).toBeNull();
    expect(screen.queryByLabelText(/Use USDA food data/i)).toBeNull();
    expect(
      screen.queryByText(/usda_fdc|foundation foods|sr legacy|2026 analysis|2018 analysis/i),
    ).toBeNull();
    expect(screen.queryByText(/^USDA · /)).toBeNull();
  });

  it('does not offer a food for logging when it has no eligible profile', async () => {
    const validIndex = buildAcceptedIndex([foundationRiceEntry()]);
    const item = validIndex.byId.get('food-1')!;
    const source = item.sources[0];
    const unsuitedItem = {
      ...item,
      sources: [
        {
          ...source,
          profile: { ...source.profile, status: 'draft' as const },
        },
      ],
    };
    const index: CatalogueSearchIndex = {
      items: [unsuitedItem],
      byId: new Map([['food-1', unsuitedItem]]),
    };
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });

    expect(await screen.findByText('No published foods available')).toBeTruthy();
    expect(screen.queryByLabelText('Select Rice, cooked')).toBeNull();
  });

  it('searches published foods, previews grams and creates a persisted log', async () => {
    const index = buildAcceptedIndex([
      foundationRiceEntry(),
      srRiceEntry(),
    ]);
    const { repository, getLogs } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');

    await fireEvent.changeText(
      screen.getByLabelText('Search foods'),
      '  RICE ',
    );
    expect(await screen.findByLabelText('Select Rice, cooked')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Select Rice, cooked'));

    expect(screen.queryByText(/Choose nutrition data/i)).toBeNull();
    expect(screen.queryByLabelText(/Use USDA food data/i)).toBeNull();
    expect(screen.queryByText(/usda_fdc|foundation foods|sr legacy/i)).toBeNull();

    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '200',
    );
    expect(await screen.findByText('260.0 kcal')).toBeTruthy();
    expect(screen.getByText('5.4 g')).toBeTruthy();
    expect(screen.getByText('56.4 g')).toBeTruthy();
    expect(screen.getByText('0.6 g')).toBeTruthy();
    expect(screen.queryByText('Fibre')).toBeNull();
    expect(screen.queryByText('Sugar')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Show nutrition details'));
    expect(screen.getByText('Fibre')).toBeTruthy();
    expect(screen.getByText('Sugar')).toBeTruthy();
    expect(screen.getAllByText('Missing').length).toBeGreaterThanOrEqual(1);

    await chooseMealCategory();
    await fireEvent.press(screen.getByLabelText('Add to Log'));

    await waitFor(() =>
      expect(repository.createFoodLog).toHaveBeenCalledWith(USER_ID, {
        id: expect.any(String),
        date: DATE,
        mealCategory: 'breakfast',
        canonicalFoodId: 'food-1',
        amount: { kind: 'grams', grams: 200 },
      }),
    );
    expect(await screen.findByText('Added Rice, cooked')).toBeTruthy();
    expect(getLogs()).toHaveLength(1);
    expect(screen.getByText('200 g')).toBeTruthy();
    expect(screen.getByTestId('meal-section-breakfast')).toBeTruthy();
    expect(screen.getAllByText('260.0 kcal').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Daily totals')).toBeTruthy();
  });

  it('uses the automatic SR Legacy fallback profile and its standard portion when no Foundation profile exists', async () => {
    const index = buildAcceptedIndex([srRiceEntry()]);
    const { repository, getLogs } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Rice', 'Rice, cooked');
    expect(screen.queryByLabelText(/Use USDA food data/i)).toBeNull();
    await fireEvent.press(screen.getByLabelText('Use portion'));
    await fireEvent.press(screen.getByLabelText('Select portion 1 cup'));

    expect(await screen.findByText('194.3 kcal')).toBeTruthy();
    expect(screen.getByText('3.9 g')).toBeTruthy();
    expect(screen.getByText('42.8 g')).toBeTruthy();
    expect(screen.getByText('0.3 g')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Show nutrition details'));
    expect(screen.getByText('1.8 g')).toBeTruthy();
    expect(screen.getAllByText('0.0 g').length).toBeGreaterThanOrEqual(1);

    await chooseMealCategory();
    await fireEvent.press(screen.getByLabelText('Add to Log'));

    await waitFor(() =>
      expect(repository.createFoodLog).toHaveBeenCalledWith(USER_ID, {
        id: expect.any(String),
        date: DATE,
        mealCategory: 'breakfast',
        canonicalFoodId: 'food-1',
        amount: { kind: 'portion', portionId: 'sr-portion-1', quantity: 1 },
      }),
    );
    expect(await screen.findByText('1 cup · 158 g')).toBeTruthy();
    expect(screen.getByText('Daily totals')).toBeTruthy();
    expect(screen.getAllByText('194.3 kcal').length).toBeGreaterThanOrEqual(2);
    expect(getLogs()[0].sourceRecord.sourceId).toBe('usda_fdc_sr_legacy');
    expect(getLogs()[0].profile.id).toBe('profile-2');
    expect(screen.queryByText(/^USDA · /)).toBeNull();
  });

  it('edits an existing SR Legacy log with its persisted profile when Foundation is available', async () => {
    const srOnlyIndex = buildAcceptedIndex([srRiceEntry()]);
    const { repository, getLogs } = createFakeRepository(srOnlyIndex);
    await repository.createFoodLog(USER_ID, {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });
    expect(getLogs()[0]).toMatchObject({
      sourceRecord: { sourceId: 'usda_fdc_sr_legacy' },
      profile: { id: 'profile-2' },
      nutrients: { energy_kcal: 123 },
    });

    const combinedIndex = buildAcceptedIndex([
      foundationRiceEntry(),
      srRiceEntry(),
    ]);
    await renderDiet({ index: combinedIndex, repository });
    expect(await screen.findAllByText('123.0 kcal')).toHaveLength(2);

    await fireEvent.press(screen.getByLabelText('Edit log log-1'));
    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '200',
    );
    await fireEvent.press(screen.getByLabelText('Save changes'));

    await waitFor(() =>
      expect(repository.updateFoodLog).toHaveBeenCalledWith(USER_ID, 'log-1', {
        date: DATE,
        amount: { kind: 'grams', grams: 200 },
        mealCategory: 'breakfast',
      }),
    );
    expect(getLogs()[0]).toMatchObject({
      sourceRecord: { sourceId: 'usda_fdc_sr_legacy' },
      profile: { id: 'profile-2' },
      amount: { kind: 'grams', grams: 200, unit: 'g' },
      nutrients: { energy_kcal: 246 },
      revision: 2,
    });
    expect(screen.queryByText(/^USDA · /)).toBeNull();
  });

  it('edits a log date and quantity, moves it to the new day, then deletes with confirmation', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository, getLogs } = createFakeRepository(index);
    await repository.createFoodLog(USER_ID, {
      id: 'log-1',
      date: DATE,
      mealCategory: 'breakfast' as const,
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 200 },
    });
    (repository.createFoodLog as jest.Mock).mockClear();

    await renderDiet({ index, repository });
    await waitFor(() =>
      expect(screen.getAllByText('260.0 kcal').length).toBeGreaterThanOrEqual(2),
    );

    await fireEvent.press(screen.getByLabelText('Edit log log-1'));
    expect(await screen.findByText('Edit food log')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Edit date'), NEXT_DATE);
    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );
    await fireEvent.press(screen.getByLabelText('Save changes'));

    await waitFor(() =>
      expect(repository.updateFoodLog).toHaveBeenCalledWith(USER_ID, 'log-1', {
        date: NEXT_DATE,
        amount: { kind: 'grams', grams: 100 },
        mealCategory: 'breakfast',
      }),
    );
    expect(await screen.findByText('Updated food log')).toBeTruthy();
    expect(getLogs()[0]).toMatchObject({
      date: NEXT_DATE,
      revision: 2,
      nutrients: expect.objectContaining({ energy_kcal: 130 }),
    });
    expect(await screen.findByText('No foods logged')).toBeTruthy();
    expect(await screen.findByText('0.0 kcal')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Next day'));
    await waitFor(() =>
      expect(screen.getAllByText('130.0 kcal').length).toBeGreaterThanOrEqual(2),
    );
    await fireEvent.press(screen.getByLabelText('Delete log log-1'));
    expect(await screen.findByText('Delete food log?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Delete'));

    await waitFor(() =>
      expect(repository.deleteFoodLog).toHaveBeenCalledWith(USER_ID, 'log-1'),
    );
    expect(await screen.findByText('Deleted food log')).toBeTruthy();
    expect(await screen.findByText('No foods logged')).toBeTruthy();
    expect(await screen.findByText('0.0 kcal')).toBeTruthy();
    expect(getLogs()).toHaveLength(0);
  });

  it('shows load errors with retry and never reports failed saves as success', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository } = createFakeRepository(index);
    (repository.getFoodLogsByDate as jest.Mock).mockRejectedValueOnce(
      new Error('network down'),
    );

    await renderDiet({ index, repository });

    expect(await screen.findByText(/network down/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() =>
      expect(repository.getFoodLogsByDate).toHaveBeenCalledTimes(2),
    );
    expect(await screen.findByText('No foods logged')).toBeTruthy();

    (repository.createFoodLog as jest.Mock).mockRejectedValueOnce(
      new Error('offline'),
    );
    await openFood('Rice', 'Rice, cooked');
    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );
    await chooseMealCategory();
    await fireEvent.press(screen.getByLabelText('Add to Log'));

    expect(await screen.findByText(/offline/)).toBeTruthy();
    expect(screen.queryByText(/Added Rice/)).toBeNull();
    expect(screen.getByText('No foods logged')).toBeTruthy();
  });

  it('searches and logs the signed expanded catalogue with automatic profiles, portions and persisted snapshots', async () => {
    const index = buildFoodCatalogueSearchIndex(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES,
      { policies: PUBLISHED_SOURCE_LICENCE_POLICIES },
    );
    const { repository, getLogs } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');

    await fireEvent.changeText(screen.getByLabelText('Search foods'), 'green beans');
    expect(
      await screen.findByLabelText('Select Beans, snap, green, raw'),
    ).toBeTruthy();
    expect(screen.getByText('Green beans')).toBeTruthy();

    const canonicalNames = [
      'Beans, snap, green, raw',
      'Beans, snap, green, canned, regular pack, drained solids',
      'Beef, ground, 80% lean meat / 20% fat, raw',
      'Bread, whole-wheat, commercially prepared',
    ];
    for (const name of canonicalNames) {
      await fireEvent.changeText(screen.getByLabelText('Search foods'), name);
      expect(await screen.findByLabelText(`Select ${name}`)).toBeTruthy();
    }

    const beefName = 'Beef, ground, 80% lean meat / 20% fat, raw';
    await fireEvent.changeText(screen.getByLabelText('Search foods'), beefName);
    await fireEvent.press(await screen.findByLabelText(`Select ${beefName}`));

    expect(screen.getByText('Ground beef')).toBeTruthy();
    expect(
      screen.getByTestId('food-image-canonical-food:91e2710cb394893d972b7449'),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/Use USDA food data/i)).toBeNull();
    expect(
      screen.queryByText(/usda_fdc|foundation foods|sr legacy|fdc\.nal/i),
    ).toBeNull();

    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );
    expect(await screen.findByText('247.8 kcal')).toBeTruthy();
    expect(screen.getByText('17.5 g')).toBeTruthy();
    expect(screen.getAllByText('0.0 g').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('19.4 g')).toBeTruthy();
    expect(screen.queryByText('Fibre')).toBeNull();
    expect(screen.queryByText('Sugar')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Show nutrition details'));
    expect(screen.getByText('Fibre')).toBeTruthy();
    expect(screen.getByText('Sugar')).toBeTruthy();
    expect(screen.getAllByText('Missing').length).toBeGreaterThanOrEqual(2);

    await chooseMealCategory();
    await fireEvent.press(screen.getByLabelText('Add to Log'));
    expect(
      await screen.findByText('Added Beef, ground, 80% lean meat / 20% fat, raw'),
    ).toBeTruthy();
    expect(screen.queryByText(/^USDA · /)).toBeNull();

    const breadName = 'Bread, whole-wheat, commercially prepared';
    await fireEvent.changeText(screen.getByLabelText('Search foods'), breadName);
    await fireEvent.press(await screen.findByLabelText(`Select ${breadName}`));
    await fireEvent.press(screen.getByLabelText('Use portion'));
    await fireEvent.press(screen.getByLabelText('Select portion Serving'));

    expect(await screen.findByText('81.5 kcal')).toBeTruthy();
    expect(screen.getByText('3.9 g')).toBeTruthy();
    expect(screen.getByText('13.8 g')).toBeTruthy();
    expect(screen.getByText('1.1 g')).toBeTruthy();
    expect(screen.queryByText('Fibre')).toBeNull();

    await chooseMealCategory();
    await fireEvent.press(screen.getByLabelText('Add to Log'));
    expect(await screen.findByText('2 foods')).toBeTruthy();
    expect(screen.queryByText(/^USDA · /)).toBeNull();
    expect(await screen.findByText('329.3 kcal')).toBeTruthy();
    expect(screen.getAllByText('21.4 g').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('13.8 g').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('20.5 g').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('247.8 kcal').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('81.5 kcal').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Serving · 32.1 g')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Show daily details'));
    expect(screen.getByText('Fibre')).toBeTruthy();
    expect(screen.getAllByText('Missing').length).toBeGreaterThanOrEqual(1);

    expect(getLogs()).toHaveLength(2);
    expect(getLogs()[0]).toMatchObject({
      food: { id: 'canonical-food:91e2710cb394893d972b7449' },
      sourceRecord: { sourceId: 'usda_fdc_foundation' },
      amount: { kind: 'grams', grams: 100, unit: 'g' },
      nutrients: { energy_kcal: 247.813, fibre: null, sugar: null },
    });
    expect(getLogs()[1]).toMatchObject({
      food: { id: 'canonical-food:25177813833b88240360c8ca' },
      sourceRecord: { sourceId: 'usda_fdc_foundation' },
      amount: {
        kind: 'portion',
        label: 'Serving',
        quantity: 1,
        measurement: { amount: 32.1, unit: 'g' },
      },
      nutrients: { energy_kcal: 81.534, fibre: 1.926, sugar: 1.416 },
    });
    expect(
      (repository.createFoodLog as jest.Mock).mock.calls[0][1],
    ).not.toHaveProperty('sourceRecordId');
    expect(
      (repository.createFoodLog as jest.Mock).mock.calls[1][1],
    ).not.toHaveProperty('sourceRecordId');
  });

  it('renders bundled food images and switches to a clean fallback when an image fails', async () => {
    const index = buildFoodCatalogueSearchIndex(
      PUBLISHED_FOOD_CATALOGUE_ENTRIES,
      { policies: PUBLISHED_SOURCE_LICENCE_POLICIES },
    );
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');

    const bundledFoods = [
      ['Beans, snap, green, raw', 'canonical-food:21a8f8cca34d8aadcfe30e22'],
      ['Bread, whole-wheat, commercially prepared', 'canonical-food:25177813833b88240360c8ca'],
      ['Beef, ground, 80% lean meat / 20% fat, raw', 'canonical-food:91e2710cb394893d972b7449'],
      ['Beans, snap, green, canned, regular pack, drained solids', 'canonical-food:d4929fa1e86a3bec75835d8b'],
    ] as const;
    for (const [name, foodId] of bundledFoods) {
      await fireEvent.changeText(screen.getByLabelText('Search foods'), name);
      expect(await screen.findByTestId(`food-image-${foodId}`)).toBeTruthy();
    }

    await fireEvent.changeText(
      screen.getByLabelText('Search foods'),
      'Beef, ground, 80% lean meat / 20% fat, raw',
    );
    const beefImage = await screen.findByTestId(
      'food-image-canonical-food:91e2710cb394893d972b7449',
    );
    await fireEvent(beefImage, 'error');
    expect(
      await screen.findByTestId(
        'food-image-fallback-canonical-food:91e2710cb394893d972b7449',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Image unavailable for Ground beef')).toBeTruthy();
  });

  it('uses a clean monogram fallback for foods without a bundled image', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');

    await fireEvent.changeText(screen.getByLabelText('Search foods'), 'Rice');
    expect(
      await screen.findByTestId('food-image-fallback-food-1'),
    ).toBeTruthy();
    expect(screen.getByText('RC')).toBeTruthy();
  });

  it('shows a loading state while the first log request is pending', async () => {
    const index = buildAcceptedIndex([]);
    const { repository } = createFakeRepository(index);
    let resolveLogs: (value: FoodLogEntry[]) => void = () => undefined;
    (repository.getFoodLogsByDate as jest.Mock).mockReturnValueOnce(
      new Promise<FoodLogEntry[]>((resolve) => {
        resolveLogs = resolve;
      }),
    );

    await renderDiet({ index, repository });

    expect(screen.getByText('Loading food logs...')).toBeTruthy();
    resolveLogs([]);
    expect(await screen.findByText('No foods logged')).toBeTruthy();
  });

  it('keeps results hidden until searching, collapses them on selection, and resets cleanly after adding', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');

    expect(screen.queryByLabelText('Select Rice, cooked')).toBeNull();
    expect(screen.queryByText('No matching foods')).toBeNull();
    expect(screen.getByLabelText('Search foods')).toBeTruthy();
    expect(screen.getByText('Food log')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Search foods'), '   ');
    expect(screen.queryByText('No matching foods')).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('Search foods'), 'rice');
    expect(await screen.findByLabelText('Select Rice, cooked')).toBeTruthy();
    expect(screen.getByText('Food log')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Select Rice, cooked'));
    expect(screen.queryByLabelText('Search foods')).toBeNull();
    expect(screen.getByLabelText('Quantity in grams')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Back to foods'));
    expect(screen.getByLabelText('Search foods')).toBeTruthy();

    await fireEvent.press(
      await screen.findByLabelText('Select Rice, cooked'),
    );
    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );
    await chooseMealCategory();
    await fireEvent.press(screen.getByLabelText('Add to Log'));

    expect(await screen.findByText('Added Rice, cooked')).toBeTruthy();
    expect(screen.getByLabelText('Search foods').props.value).toBe('');
    expect(screen.queryByLabelText('Select Rice, cooked')).toBeNull();
    expect(screen.getByText('100 g')).toBeTruthy();
    expect(screen.getAllByText('130.0 kcal').length).toBeGreaterThanOrEqual(2);
  });

  it('defaults portion quantity to 1, recalculates decimals, persists 5 portions and restores it for editing', async () => {
    const index = buildAcceptedIndex([makeAlmondEntry()]);
    const { repository, getLogs } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Almond', 'Almonds');
    await fireEvent.press(screen.getByLabelText('Use portion'));
    await fireEvent.press(screen.getByLabelText('Select portion 1 serving'));

    expect(screen.getByLabelText('Portion quantity').props.value).toBe('1');
    expect(screen.getByText('24.0 kcal')).toBeTruthy();
    expect(screen.getByText(/Total weight: 24 g/)).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Portion quantity'), '5');
    expect(screen.getByText('120.0 kcal')).toBeTruthy();
    expect(screen.getByText(/Total weight: 120 g/)).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Portion quantity'),
      '2.5',
    );
    expect(screen.getByText('60.0 kcal')).toBeTruthy();
    expect(screen.getByText(/Total weight: 60 g/)).toBeTruthy();

    await chooseMealCategory();
    const addDisabled = () =>
      screen.getByLabelText('Add to Log').props.accessibilityState
        ?.disabled === true;
    for (const invalid of ['', ' ', '0', '-2', 'abc']) {
      await fireEvent.changeText(
        screen.getByLabelText('Portion quantity'),
        invalid,
      );
      expect(addDisabled()).toBe(true);
      await fireEvent.press(screen.getByLabelText('Add to Log'));
      expect(repository.createFoodLog).not.toHaveBeenCalled();
    }

    await fireEvent.changeText(screen.getByLabelText('Portion quantity'), '5');
    expect(addDisabled()).toBe(false);
    await fireEvent.press(screen.getByLabelText('Add to Log'));

    await waitFor(() =>
      expect(repository.createFoodLog).toHaveBeenCalledWith(USER_ID, {
        id: expect.any(String),
        date: DATE,
        canonicalFoodId: 'food-almond',
        mealCategory: 'breakfast',
        amount: { kind: 'portion', portionId: 'portion-24', quantity: 5 },
      }),
    );
    expect(
      await screen.findByText('5 × 1 serving · 120 g'),
    ).toBeTruthy();
    expect(screen.getByTestId('meal-section-breakfast')).toBeTruthy();
    expect(
      screen.getAllByText('120.0 kcal').length,
    ).toBeGreaterThanOrEqual(2);

    const logId = getLogs()[0].id;
    await fireEvent.press(screen.getByLabelText(`Edit log ${logId}`));
    expect(screen.getByLabelText('Portion quantity').props.value).toBe('5');
    await fireEvent.changeText(screen.getByLabelText('Portion quantity'), '2');
    await fireEvent.press(screen.getByLabelText('Save changes'));

    await waitFor(() =>
      expect(repository.updateFoodLog).toHaveBeenCalledWith(USER_ID, logId, {
        date: DATE,
        mealCategory: 'breakfast',
        amount: { kind: 'portion', portionId: 'portion-24', quantity: 2 },
      }),
    );
    expect(await screen.findByText('2 × 1 serving · 48 g')).toBeTruthy();
    expect(
      screen.getAllByText('48.0 kcal').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('shows all six meal categories, requires selection before adding, and allows editing the category', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository, getLogs } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Rice', 'Rice, cooked');
    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );

    for (const label of [
      'Breakfast',
      'Post Breakfast',
      'Lunch',
      'Post Lunch',
      'Dinner',
      'Post Dinner',
    ]) {
      expect(
        screen.getByLabelText(`Select meal category ${label}`),
      ).toBeTruthy();
    }
    expect(
      screen.getByLabelText('Add to Log').props.accessibilityState?.disabled,
    ).toBe(true);

    await chooseMealCategory('Post Lunch');
    expect(
      screen.getByLabelText('Add to Log').props.accessibilityState?.disabled,
    ).toBe(false);
    await fireEvent.press(screen.getByLabelText('Add to Log'));

    await waitFor(() =>
      expect(repository.createFoodLog).toHaveBeenCalledWith(USER_ID, {
        id: expect.any(String),
        date: DATE,
        canonicalFoodId: 'food-1',
        mealCategory: 'post_lunch',
        amount: { kind: 'grams', grams: 100 },
      }),
    );
    expect(await screen.findByTestId('meal-section-post_lunch')).toBeTruthy();

    const logId = getLogs()[0].id;
    await fireEvent.press(screen.getByLabelText(`Edit log ${logId}`));
    expect(
      screen.getByLabelText('Select meal category Post Lunch').props
        .accessibilityState?.selected,
    ).toBe(true);
    await chooseMealCategory('Dinner');
    await fireEvent.press(screen.getByLabelText('Save changes'));

    await waitFor(() =>
      expect(repository.updateFoodLog).toHaveBeenCalledWith(USER_ID, logId, {
        date: DATE,
        mealCategory: 'dinner',
        amount: { kind: 'grams', grams: 100 },
      }),
    );
    expect(await screen.findByTestId('meal-section-dinner')).toBeTruthy();
  });

  it('groups logs into ordered meal sections with only matching foods and hides empty sections', async () => {
    const index = buildAcceptedIndex([
      foundationRiceEntry(),
      makeQuinoaEntry(),
      makeAlmondEntry(),
    ]);
    const { repository } = createFakeRepository(index);
    const logs = [
      { id: 'log-breakfast-a-rice', mealCategory: 'breakfast', food: 'food-1' },
      { id: 'log-breakfast-b-quinoa', mealCategory: 'breakfast', food: 'food-quinoa' },
      { id: 'log-lunch-almond', mealCategory: 'lunch', food: 'food-almond' },
      { id: 'log-dinner-rice', mealCategory: 'dinner', food: 'food-1' },
    ] as const;
    for (const log of logs) {
      await repository.createFoodLog(USER_ID, {
        id: log.id,
        date: DATE,
        mealCategory: log.mealCategory,
        canonicalFoodId: log.food,
        amount: { kind: 'grams', grams: 100 },
      });
    }

    await renderDiet({ index, repository });

    const headings = await screen.findAllByTestId(/^meal-section-heading-/);
    expect(headings.map((heading) => heading.props.children)).toEqual([
      'Breakfast',
      'Lunch',
      'Dinner',
    ]);
    const breakfast = screen.getByTestId('meal-section-breakfast');
    expect(
      within(breakfast)
        .getAllByTestId(/^log-card-/)
        .map((card) => card.props.testID),
    ).toEqual([
      'log-card-log-breakfast-a-rice',
      'log-card-log-breakfast-b-quinoa',
    ]);
    expect(within(breakfast).getByText('Rice, cooked')).toBeTruthy();
    expect(within(breakfast).getByText('Quinoa, cooked')).toBeTruthy();

    const lunch = screen.getByTestId('meal-section-lunch');
    expect(within(lunch).getByText('Almonds')).toBeTruthy();
    expect(within(lunch).queryByText('Rice, cooked')).toBeNull();

    const dinner = screen.getByTestId('meal-section-dinner');
    expect(within(dinner).getByText('Rice, cooked')).toBeTruthy();
    expect(within(dinner).queryByText('Almonds')).toBeNull();

    expect(screen.queryByTestId('meal-section-post_breakfast')).toBeNull();
    expect(screen.queryByTestId('meal-section-post_lunch')).toBeNull();
    expect(screen.queryByTestId('meal-section-post_dinner')).toBeNull();
  });

  it('shows only Calories, Protein, Carbs and Fat in the compact nutrition preview', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Rice', 'Rice, cooked');
    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );

    const preview = screen.getByTestId('nutrition-preview');
    expect(within(preview).getByText('Calories')).toBeTruthy();
    expect(within(preview).getByText('Protein')).toBeTruthy();
    expect(within(preview).getByText('Carbs')).toBeTruthy();
    expect(within(preview).getByText('Fat')).toBeTruthy();
    expect(within(preview).queryByText('Carbohydrates')).toBeNull();
    expect(within(preview).queryByText('Fats')).toBeNull();
    expect(within(preview).queryByText('Fibre')).toBeNull();
    expect(within(preview).queryByText('Sugar')).toBeNull();
  });

  it('shows categories on cards and keeps daily totals unchanged across all six categories', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository } = createFakeRepository(index);
    const categories = [
      ['breakfast', 'Breakfast'],
      ['post_breakfast', 'Post Breakfast'],
      ['lunch', 'Lunch'],
      ['post_lunch', 'Post Lunch'],
      ['dinner', 'Dinner'],
      ['post_dinner', 'Post Dinner'],
    ] as const;
    for (const [position, [mealCategory]] of categories.entries()) {
      await repository.createFoodLog(USER_ID, {
        id: `log-${position}`,
        date: DATE,
        mealCategory,
        canonicalFoodId: 'food-1',
        amount: { kind: 'grams', grams: 100 },
      });
    }

    await renderDiet({ index, repository });

    for (const [position, [category, label]] of categories.entries()) {
      const section = await screen.findByTestId(`meal-section-${category}`);
      expect(
        within(section).getByTestId(`meal-section-heading-${category}`).props
          .children,
      ).toBe(label);
      expect(within(section).getByTestId(`log-card-log-${position}`)).toBeTruthy();
    }
    expect(
      screen
        .getAllByTestId(/^meal-section-heading-/)
        .map((heading) => heading.props.children),
    ).toEqual(categories.map(([, label]) => label));
    expect(screen.getByText('780.0 kcal')).toBeTruthy();
    expect(screen.getAllByText('130.0 kcal')).toHaveLength(6);
  });

  it('displays legacy uncategorized logs safely and allows assigning a category while editing', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository, getLogs, setLogs } = createFakeRepository(index);
    const created = await repository.createFoodLog(USER_ID, {
      id: 'legacy-log',
      date: DATE,
      mealCategory: 'breakfast',
      canonicalFoodId: 'food-1',
      amount: { kind: 'grams', grams: 100 },
    });
    setLogs([{ ...created, mealCategory: null }]);

    await renderDiet({ index, repository });

    expect(await screen.findByTestId('meal-section-uncategorized')).toBeTruthy();
    expect(
      screen.getAllByText('130.0 kcal').length,
    ).toBeGreaterThanOrEqual(2);
    await fireEvent.press(screen.getByLabelText('Edit log legacy-log'));
    expect(
      screen.getByLabelText('Select meal category Breakfast').props
        .accessibilityState?.selected,
    ).toBe(false);
    await chooseMealCategory('Dinner');
    await fireEvent.press(screen.getByLabelText('Save changes'));

    await waitFor(() =>
      expect(repository.updateFoodLog).toHaveBeenCalledWith(
        USER_ID,
        'legacy-log',
        {
          date: DATE,
          mealCategory: 'dinner',
          amount: { kind: 'grams', grams: 100 },
        },
      ),
    );
    expect(await screen.findByTestId('meal-section-dinner')).toBeTruthy();
    expect(screen.queryByTestId('meal-section-uncategorized')).toBeNull();
    expect(getLogs()[0].mealCategory).toBe('dinner');
  });

  it('creates and selects a custom portion, recalculates quantity and nutrition, and restores details when editing', async () => {
    const index = buildAcceptedIndex([makeQuinoaEntry()]);
    const { repository, getLogs } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Quinoa', 'Quinoa, cooked');

    expect(screen.queryByLabelText('Use portion')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Create custom portion'));
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion name'),
      '1 bowl',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion weight in grams'),
      '150',
    );
    await fireEvent.press(screen.getByLabelText('Save custom portion'));

    const portionOption = await screen.findByLabelText(
      'Select portion 1 bowl',
    );
    expect(portionOption.props.accessibilityState?.selected).toBe(true);
    expect(screen.getByText('150 g')).toBeTruthy();
    expect(screen.getByLabelText('Portion quantity').props.value).toBe('1');
    expect(screen.getByText(/Total weight: 150 g/)).toBeTruthy();
    expect(screen.getByText('180.0 kcal')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Portion quantity'),
      '2',
    );
    expect(screen.getByText(/Total weight: 300 g/)).toBeTruthy();
    expect(screen.getByText('360.0 kcal')).toBeTruthy();

    expect(
      screen.getByLabelText('Add to Log').props.accessibilityState?.disabled,
    ).toBe(true);
    await chooseMealCategory('Lunch');
    await fireEvent.press(screen.getByLabelText('Add to Log'));

    await waitFor(() =>
      expect(repository.createFoodLog).toHaveBeenCalledWith(USER_ID, {
        id: expect.any(String),
        date: DATE,
        canonicalFoodId: 'food-quinoa',
        mealCategory: 'lunch',
        amount: {
          kind: 'portion',
          portionId: expect.any(String),
          quantity: 2,
          customPortion: {
            id: expect.any(String),
            label: '1 bowl',
            weightGrams: 150,
          },
        },
      }),
    );
    expect(await screen.findByText('2 × 1 bowl · 300 g')).toBeTruthy();
    expect(
      screen.getAllByText('360.0 kcal').length,
    ).toBeGreaterThanOrEqual(2);

    const log = getLogs()[0];
    expect(log.customPortion).toEqual({
      id: expect.any(String),
      label: '1 bowl',
      weightGrams: 150,
    });
    expect(log.amount).toEqual({
      kind: 'portion',
      portionId: log.customPortion?.id,
      label: '1 bowl',
      quantity: 2,
      measurement: { amount: 150, unit: 'g' },
    });

    await fireEvent.press(screen.getByLabelText(`Edit log ${log.id}`));
    expect(screen.getByText('1 bowl')).toBeTruthy();
    expect(screen.getByText('150 g')).toBeTruthy();
    expect(screen.getByLabelText('Portion quantity').props.value).toBe('2');
    expect(
      screen.getByLabelText('Select portion 1 bowl').props
        .accessibilityState?.selected,
    ).toBe(true);

    await chooseMealCategory('Post Lunch');
    await fireEvent.press(screen.getByLabelText('Save changes'));
    await waitFor(() =>
      expect(repository.updateFoodLog).toHaveBeenCalledWith(USER_ID, log.id, {
        date: DATE,
        mealCategory: 'post_lunch',
        amount: {
          kind: 'portion',
          portionId: log.customPortion?.id,
          quantity: 2,
          customPortion: log.customPortion,
        },
      }),
    );
    expect(await screen.findByTestId('meal-section-post_lunch')).toBeTruthy();
    expect(screen.getByText('2 × 1 bowl · 300 g')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(`Edit log ${log.id}`));
    expect(screen.getByText('1 bowl')).toBeTruthy();
    expect(screen.getByText('150 g')).toBeTruthy();
    expect(screen.getByLabelText('Portion quantity').props.value).toBe('2');
  });

  it('validates custom portion names and weights and supports decimal weights and quantities', async () => {
    const index = buildAcceptedIndex([makeQuinoaEntry()]);
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Quinoa', 'Quinoa, cooked');
    await fireEvent.press(screen.getByLabelText('Create custom portion'));

    await fireEvent.changeText(
      screen.getByLabelText('Custom portion name'),
      '   ',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion weight in grams'),
      '10',
    );
    await fireEvent.press(screen.getByLabelText('Save custom portion'));
    expect(screen.getByText('Enter a portion name.')).toBeTruthy();
    expect(screen.queryByLabelText('Select portion 1 bowl')).toBeNull();

    await fireEvent.changeText(
      screen.getByLabelText('Custom portion name'),
      '1 bowl',
    );
    for (const invalidWeight of ['', '0', '-5', 'abc']) {
      await fireEvent.changeText(
        screen.getByLabelText('Custom portion weight in grams'),
        invalidWeight,
      );
      await fireEvent.press(screen.getByLabelText('Save custom portion'));
      expect(
        screen.getByText('Enter a positive weight in grams.'),
      ).toBeTruthy();
      expect(screen.queryByLabelText('Select portion 1 bowl')).toBeNull();
    }

    await fireEvent.changeText(
      screen.getByLabelText('Custom portion weight in grams'),
      '37.5',
    );
    await fireEvent.press(screen.getByLabelText('Save custom portion'));
    expect(await screen.findByLabelText('Select portion 1 bowl')).toBeTruthy();
    expect(screen.getByText('37.5 g')).toBeTruthy();
    expect(screen.getByText('45.0 kcal')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Portion quantity'),
      '1.5',
    );
    expect(screen.getByText(/Total weight: 56.25 g/)).toBeTruthy();
    expect(screen.getByText('67.5 kcal')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Portion quantity'),
      '0',
    );
    expect(
      screen.getByLabelText('Add to Log').props.accessibilityState?.disabled,
    ).toBe(true);
  });

  it('offers custom portions alongside predefined standard portions', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository } = createFakeRepository(index);

    await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Rice', 'Rice, cooked');
    await fireEvent.press(screen.getByLabelText('Use portion'));

    expect(screen.getByLabelText('Select portion 1 bowl')).toBeTruthy();
    expect(screen.getByLabelText('Create custom portion')).toBeTruthy();
  });

  it('shows coloured Protein, Carbs and Fats on logged-food cards with missing and zero formatting', async () => {
    const index = buildAcceptedIndex([makeQuinoaEntry()]);
    const { repository, setLogs } = createFakeRepository(index);
    const created = await repository.createFoodLog(USER_ID, {
      id: 'log-macros',
      date: DATE,
      mealCategory: 'breakfast',
      canonicalFoodId: 'food-quinoa',
      amount: { kind: 'grams', grams: 100 },
    });
    setLogs([
      {
        ...created,
        nutrients: {
          ...created.nutrients,
          protein: null,
          carbohydrate: 0,
        },
      },
    ]);

    await renderDiet({ index, repository });

    const protein = await screen.findByTestId(
      'log-macro-protein-log-macros',
    );
    const carbs = screen.getByTestId('log-macro-carbohydrate-log-macros');
    const fat = screen.getByTestId('log-macro-fat-log-macros');
    expect(protein.props.children).toBe('Missing');
    expect(carbs.props.children).toBe('0.0 g');
    expect(fat.props.children).toBe('1.9 g');
    expect(StyleSheet.flatten(protein.props.style).color).toBe(
      DashboardColors.success,
    );
    expect(StyleSheet.flatten(carbs.props.style).color).toBe(
      DashboardColors.warning,
    );
    expect(StyleSheet.flatten(fat.props.style).color).toBe(
      DashboardColors.secondaryAccent,
    );
    expect(screen.getByText('Carbs')).toBeTruthy();
    expect(screen.getAllByText('Protein').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Fats').length).toBeGreaterThanOrEqual(2);

    const calories = screen.getByTestId('log-calories-log-macros');
    expect(calories.props.children).toBe('120.0 kcal');
    expect(StyleSheet.flatten(calories.props.style).color).toBe(
      DashboardColors.text,
    );
  });

  it('persists reusable custom portions for a standard food across sessions and keeps historical log snapshots', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository, getLogs } = createFakeRepository(index);
    const view = await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await openFood('Rice', 'Rice, cooked');
    await fireEvent.press(screen.getByLabelText('Use portion'));
    expect(screen.getByLabelText('Select portion 1 bowl')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Create custom portion'));
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion name'),
      '1 cup',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion weight in grams'),
      '200',
    );
    await fireEvent.press(screen.getByLabelText('Save custom portion'));
    expect(await screen.findByLabelText('Select portion 1 cup')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Create custom portion'));
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion name'),
      'Half cup',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion weight in grams'),
      '100',
    );
    await fireEvent.press(screen.getByLabelText('Save custom portion'));
    expect(await screen.findByLabelText('Select portion Half cup')).toBeTruthy();
    expect(screen.getByLabelText('Select portion 1 cup')).toBeTruthy();
    expect(screen.getByLabelText('Select portion 1 bowl')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Select portion 1 cup'));
    await fireEvent.press(screen.getByLabelText('Edit custom portion'));
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion name'),
      '1 cup revised',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Custom portion weight in grams'),
      '250',
    );
    await fireEvent.press(screen.getByLabelText('Save custom portion'));
    expect(
      await screen.findByLabelText('Select portion 1 cup revised'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Select portion Half cup')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Portion quantity'),
      '1.5',
    );
    expect(screen.getByText(/Total weight: 375 g/)).toBeTruthy();
    expect(screen.getByText('487.5 kcal')).toBeTruthy();
    await chooseMealCategory('Breakfast');
    await fireEvent.press(screen.getByLabelText('Add to Log'));
    await waitFor(() =>
      expect(repository.createFoodLog).toHaveBeenCalledWith(
        USER_ID,
        expect.objectContaining({
          canonicalFoodId: 'food-1',
          mealCategory: 'breakfast',
          amount: {
            kind: 'portion',
            portionId: expect.any(String),
            quantity: 1.5,
            customPortion: {
              id: expect.any(String),
              label: '1 cup revised',
              weightGrams: 250,
            },
          },
        }),
      ),
    );
    expect(await screen.findByText('1.5 × 1 cup revised · 375 g')).toBeTruthy();
    const firstLog = getLogs()[0];
    expect(firstLog.customPortion).toEqual({
      id: expect.any(String),
      label: '1 cup revised',
      weightGrams: 250,
    });

    await view.unmount();
    await renderDiet({ index, repository });
    expect(await screen.findByText('1.5 × 1 cup revised · 375 g')).toBeTruthy();
    await openFood('Rice', 'Rice, cooked');
    await fireEvent.press(screen.getByLabelText('Use portion'));
    expect(await screen.findByLabelText('Select portion 1 cup revised')).toBeTruthy();
    expect(screen.getByLabelText('Select portion Half cup')).toBeTruthy();
    expect(getLogs()[0]).toMatchObject({
      food: { id: 'food-1' },
      customPortion: {
        label: '1 cup revised',
        weightGrams: 250,
      },
    });
  });

  it('creates, searches, logs, edits, persists and deletes a personal food while preserving historical logs', async () => {
    const index = buildAcceptedIndex([foundationRiceEntry()]);
    const { repository, getLogs } = createFakeRepository(index);
    const view = await renderDiet({ index, repository });
    await screen.findByText('No foods logged');
    await fireEvent.changeText(screen.getByLabelText('Search foods'), 'Rice');
    expect(await screen.findByLabelText('Select Rice, cooked')).toBeTruthy();
    expect(
      screen.getByText("Can't find your food? Create your own food."),
    ).toBeTruthy();

    await fireEvent.press(
      screen.getByText("Can't find your food? Create your own food."),
    );
    expect(
      screen.getByText(
        'Nutrition values are your own estimates, not USDA-verified.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Save personal food'));
    expect(await screen.findByText('Enter a food name.')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Personal food name'),
      'Homemade shake',
    );
    for (const invalid of ['', '-5', 'abc']) {
      await fireEvent.changeText(
        screen.getByLabelText('Calories per 100 g'),
        invalid,
      );
      await fireEvent.press(screen.getByText('Save personal food'));
      expect(
        await screen.findByText(
          'Enter non-negative numbers for calories, protein, carbs and fat per 100 g.',
        ),
      ).toBeTruthy();
    }
    await fireEvent.changeText(
      screen.getByLabelText('Calories per 100 g'),
      '120',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Protein per 100 g'),
      '20',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Carbohydrates per 100 g'),
      '5',
    );
    await fireEvent.changeText(screen.getByLabelText('Fat per 100 g'), '2.5');
    await fireEvent.changeText(screen.getByLabelText('Fibre per 100 g'), '1');
    await fireEvent.changeText(
      screen.getByLabelText('Description or notes'),
      'My home recipe',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Personal category'),
      'Snacks',
    );
    await fireEvent.press(screen.getByText('Save personal food'));
    const personalResult = await screen.findByLabelText(
      'Select Homemade shake',
    );
    expect(personalResult).toBeTruthy();
    expect(screen.getByText('My Food')).toBeTruthy();
    expect(
      screen.getByText('User-provided nutrition estimate · Snacks'),
    ).toBeTruthy();
    await fireEvent.press(personalResult);
    expect(screen.getByText('User-provided nutrition estimate')).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '250',
    );
    expect(screen.getByText('300.0 kcal')).toBeTruthy();
    await chooseMealCategory('Breakfast');
    await fireEvent.press(screen.getByLabelText('Add to Log'));
    await waitFor(() =>
      expect(repository.createFoodLog).toHaveBeenCalledWith(
        USER_ID,
        expect.objectContaining({
          canonicalFoodId: 'personal-food-1',
          personalFoodId: 'personal-food-1',
          mealCategory: 'breakfast',
          amount: { kind: 'grams', grams: 250 },
        }),
      ),
    );
    expect(await screen.findByText('250 g')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getAllByText('300.0 kcal').length).toBeGreaterThanOrEqual(2),
    );

    await openFood('Rice', 'Rice, cooked');
    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );
    await chooseMealCategory('Lunch');
    await fireEvent.press(screen.getByLabelText('Add to Log'));
    expect(await screen.findByText('430.0 kcal')).toBeTruthy();
    expect(getLogs()).toHaveLength(2);
    const originalPersonalLog = getLogs()[0];
    expect(originalPersonalLog).toMatchObject({
      food: { id: 'personal-food-1' },
      nutrients: { energy_kcal: 300 },
    });

    await view.unmount();
    await renderDiet({ index, repository });
    await fireEvent.changeText(
      screen.getByLabelText('Search foods'),
      'Homemade',
    );
    await fireEvent.press(await screen.findByLabelText('Select Homemade shake'));
    await fireEvent.press(screen.getByLabelText('Edit personal food'));
    expect(screen.getByText('Edit personal food')).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Calories per 100 g'),
      '200',
    );
    await fireEvent.press(screen.getByText('Save personal food'));
    await waitFor(() =>
      expect(repository.updatePersonalFood).toHaveBeenCalledWith(
        USER_ID,
        'personal-food-1',
        expect.objectContaining({
          name: 'Homemade shake',
          caloriesPer100g: 200,
        }),
      ),
    );
    expect(await screen.findByText('Updated Homemade shake')).toBeTruthy();
    expect(getLogs()[0]).toEqual(originalPersonalLog);
    expect(await screen.findByText('430.0 kcal')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Quantity in grams'),
      '100',
    );
    expect(screen.getByText('200.0 kcal')).toBeTruthy();
    await chooseMealCategory('Dinner');
    await fireEvent.press(screen.getByLabelText('Add to Log'));
    expect(await screen.findByText('630.0 kcal')).toBeTruthy();
    expect(getLogs()).toHaveLength(3);
    expect(getLogs()[2]).toMatchObject({
      food: { id: 'personal-food-1' },
      nutrients: { energy_kcal: 200 },
    });

    await fireEvent.changeText(
      screen.getByLabelText('Search foods'),
      'Homemade',
    );
    await fireEvent.press(await screen.findByLabelText('Select Homemade shake'));
    await fireEvent.press(screen.getByLabelText('Delete personal food'));
    expect(await screen.findByText('Delete personal food?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Delete'));
    await waitFor(() =>
      expect(repository.deletePersonalFood).toHaveBeenCalledWith(
        USER_ID,
        'personal-food-1',
      ),
    );
    expect(await screen.findByText('Deleted Homemade shake')).toBeTruthy();
    expect(getLogs()).toHaveLength(3);
    expect(screen.queryByLabelText('Select Homemade shake')).toBeNull();
    expect(await screen.findByText('630.0 kcal')).toBeTruthy();
  });
});
