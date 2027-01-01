/// <reference types="jest" />

import { render } from '@testing-library/react-native';

import DietScreen from '@/app/diet';
import { DietScreenContent } from '@/components/diet/DietScreenContent';
import { useAuth } from '@/providers/AuthProvider';
import { createFoodLogRepository } from '@/services/food-logging/food-logging.repository';
import { searchFoodCatalogue } from '@/services/food-catalogue/food-catalogue.search';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    canGoBack: jest.fn(() => true),
    back: jest.fn(),
    replace: jest.fn(),
  }),
}));

jest.mock('@/providers/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/components/diet/DietScreenContent', () => ({
  DietScreenContent: jest.fn(() => null),
}));

jest.mock('@/services/food-logging/food-logging.repository', () => ({
  createFoodLogRepository: jest.fn(() => ({})),
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockCreateFoodLogRepository =
  createFoodLogRepository as jest.MockedFunction<
    typeof createFoodLogRepository
  >;
const mockDietScreenContent = DietScreenContent as jest.MockedFunction<
  typeof DietScreenContent
>;

describe('Diet route catalogue wiring', () => {
  it('passes the signed expanded catalogue into the screen and repository', async () => {
    mockUseAuth.mockReturnValue({
      session: { user: { id: 'user-1' } },
      user: { id: 'user-1' },
      loading: false,
    } as ReturnType<typeof useAuth>);

    await render(<DietScreen />);

    expect(mockDietScreenContent).toHaveBeenCalledTimes(1);
    const props = mockDietScreenContent.mock.calls[0][0];
    expect(props.userId).toBe('user-1');
    expect(props.authLoading).toBe(false);
    expect(props.index.items).toHaveLength(7867);
    expect(
      props.index.items.reduce(
        (count, item) => count + item.sources.length,
        0,
      ),
    ).toBe(7871);
    expect(
      props.index.items.reduce(
        (count, item) =>
          count +
          item.sources.reduce(
            (sourceCount, source) =>
              sourceCount + source.standardPortions.length,
            0,
          ),
        0,
      ),
    ).toBe(14069);
    expect(
      props.index.items.every((item) =>
        item.sources.every(
          (source) =>
            source.sourcePolicy.acceptanceStatus === 'accepted' &&
            source.attributionText.includes('FoodData Central'),
        ),
      ),
    ).toBe(true);
    for (const name of [
      'Beans, snap, green, raw',
      'Beans, snap, green, canned, regular pack, drained solids',
      'Beef, ground, 80% lean meat / 20% fat, raw',
      'Bread, whole-wheat, commercially prepared',
    ]) {
      expect(searchFoodCatalogue(props.index, { query: name }).items[0]?.food.displayName).toBe(
        name,
      );
    }
    expect(mockCreateFoodLogRepository).toHaveBeenCalledWith(props.index);
  });
});
