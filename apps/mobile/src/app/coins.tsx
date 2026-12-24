import { useRouter } from 'expo-router';

import { CoinsScreenContent } from '@/components/coins/CoinsScreenContent';
import { useCoinsData } from '@/hooks/use-coins-data';

export default function CoinsScreen() {
  const router = useRouter();
  const coins = useCoinsData();

  return (
    <CoinsScreenContent
      coins={coins}
      onBack={() => {
        if (router.canGoBack()) {
          router.back();
          return;
        }

        router.replace('/(tabs)/tasks');
      }}
    />
  );
}
