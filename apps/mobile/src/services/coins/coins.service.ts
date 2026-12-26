import { supabase } from '@/lib/supabase/client';
import { getClientTimeZone } from '@/services/coins/coins.domain';
import type {
  CancelProtectedBreakResult,
  CoinsOverview,
  CompleteTaskResult,
  PurchaseProtectedBreakResult,
  SyncCoinsStateResult,
} from '@/services/coins/coins.types';

async function resolveAuthenticatedUserId(userId: string): Promise<string> {
  const { data, error } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  const authenticatedUserId = data.session?.user.id;

  if (!authenticatedUserId) {
    throw new Error('You must be signed in to manage coins and streaks.');
  }

  if (authenticatedUserId !== userId) {
    throw new Error('You can only manage your own coins and streaks.');
  }

  return authenticatedUserId;
}

export async function syncCoinsState(
  userId: string,
  timezone?: string,
): Promise<SyncCoinsStateResult> {
  await resolveAuthenticatedUserId(userId);

  const { data, error } = await supabase.rpc('elixer_sync_state', {
    p_timezone: timezone ?? getClientTimeZone(),
  });

  if (error) {
    throw error;
  }

  if (!data) {
    throw new Error('Unable to sync coin and streak state.');
  }

  return data as SyncCoinsStateResult;
}

export async function getCoinsOverview(
  userId: string,
  timezone?: string,
): Promise<CoinsOverview> {
  await resolveAuthenticatedUserId(userId);

  const { data, error } = await supabase.rpc('elixer_get_overview', {
    p_timezone: timezone ?? getClientTimeZone(),
  });

  if (error) {
    throw error;
  }

  if (!data) {
    throw new Error('Unable to load your coins and streaks.');
  }

  return data as CoinsOverview;
}

export async function completeTask(
  userId: string,
  taskId: string,
): Promise<CompleteTaskResult> {
  await resolveAuthenticatedUserId(userId);

  const { data, error } = await supabase.rpc('elixer_complete_task', {
    p_task_id: taskId,
  });

  if (error) {
    throw error;
  }

  if (!data) {
    throw new Error('Task completion did not return a result.');
  }

  return data as CompleteTaskResult;
}

export async function purchaseProtectedBreak(
  userId: string,
  breakDate: string | null,
): Promise<PurchaseProtectedBreakResult> {
  await resolveAuthenticatedUserId(userId);

  const { data, error } = await supabase.rpc(
    'elixer_purchase_protected_break',
    {
      p_break_date: breakDate,
    },
  );

  if (error) {
    throw error;
  }

  if (!data) {
    throw new Error('Protected break purchase did not return a result.');
  }

  return data as PurchaseProtectedBreakResult;
}

export async function cancelProtectedBreak(
  userId: string,
  breakId: string,
): Promise<CancelProtectedBreakResult> {
  await resolveAuthenticatedUserId(userId);

  const { data, error } = await supabase.rpc(
    'elixer_cancel_protected_break',
    {
      p_break_id: breakId,
    },
  );

  if (error) {
    throw error;
  }

  if (!data) {
    throw new Error('Protected break cancellation did not return a result.');
  }

  return data as CancelProtectedBreakResult;
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
): Promise<void> {
  await resolveAuthenticatedUserId(userId);

  const { error } = await supabase.rpc('elixer_mark_notification_read', {
    p_notification_id: notificationId,
  });

  if (error) {
    throw error;
  }
}
