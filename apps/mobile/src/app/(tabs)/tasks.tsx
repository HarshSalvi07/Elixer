import { type Href, useRouter } from 'expo-router';

import { TasksScreenContent } from '@/components/tasks/TasksScreenContent';
import { useCoinsData } from '@/hooks/use-coins-data';

export default function TasksScreen() {
  const router = useRouter();
  const coins = useCoinsData();

  return (
    <TasksScreenContent
      coins={coins}
      onOpenCoins={() => router.push('/coins' as Href)}
    />
  );
}
