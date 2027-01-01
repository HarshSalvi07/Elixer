import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import { DietScreenContent } from '@/components/diet/DietScreenContent';
import { useAuth } from '@/providers/AuthProvider';
import {
  PUBLISHED_FOOD_CATALOGUE_ENTRIES,
  PUBLISHED_SOURCE_LICENCE_POLICIES,
} from '@/services/food-catalogue/food-catalogue.published';
import { buildFoodCatalogueSearchIndex } from '@/services/food-catalogue/food-catalogue.search';
import { createFoodLogRepository } from '@/services/food-logging/food-logging.repository';

export default function DietScreen() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const index = useMemo(
    () =>
      buildFoodCatalogueSearchIndex(PUBLISHED_FOOD_CATALOGUE_ENTRIES, {
        policies: PUBLISHED_SOURCE_LICENCE_POLICIES,
      }),
    [],
  );
  const repository = useMemo(() => createFoodLogRepository(index), [index]);

  function handleBack() {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/pois');
    }
  }

  return (
    <DietScreenContent
      userId={user?.id ?? null}
      authLoading={loading}
      index={index}
      repository={repository}
      onBack={handleBack}
    />
  );
}
