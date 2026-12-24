import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useAuth } from '@/providers/AuthProvider';
import {
  cancelProtectedBreak as cancelProtectedBreakRequest,
  completeTask as completeTaskRequest,
  getCoinsOverview,
  markNotificationRead as markNotificationReadRequest,
  purchaseProtectedBreak as purchaseProtectedBreakRequest,
} from '@/services/coins/coins.service';
import {
  formatNumber,
  getCoinsErrorMessage,
} from '@/services/coins/coins.domain';
import type { CoinsOverview } from '@/services/coins/coins.types';

export type CoinsData = {
  overview: CoinsOverview | null;
  loading: boolean;
  refreshing: boolean;
  hasLoaded: boolean;
  error: string | null;
  actionLoading: boolean;
  actionError: string | null;
  actionMessage: string | null;
  reload: () => void;
  completeTask: (taskId: string) => Promise<boolean>;
  purchaseBreak: (breakDate: string | null) => Promise<boolean>;
  cancelBreak: (breakId: string) => Promise<boolean>;
  markNotificationRead: (notificationId: string) => Promise<boolean>;
  clearActionFeedback: () => void;
};

export function useCoinsData(): CoinsData {
  const { user } = useAuth();
  const userId = user?.id;

  const [overview, setOverview] = useState<CoinsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const didInitialFocusRef = useRef(false);
  const lastUserIdRef = useRef<string | undefined>(undefined);
  const actionInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyOverview = useCallback(
    (nextOverview: CoinsOverview | null, loadError: unknown) => {
      if (loadError) {
        console.error('Coins overview load error:', loadError);
        setError(getCoinsErrorMessage(loadError));
      } else {
        setOverview(nextOverview);
        setError(null);
      }

      setHasLoaded(true);
    },
    [],
  );

  const loadOverview = useCallback(async () => {
    if (!userId) {
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    let nextOverview: CoinsOverview | null = null;
    let loadError: unknown = null;

    try {
      nextOverview = await getCoinsOverview(userId);
    } catch (error) {
      loadError = error;
    }

    if (requestId !== requestIdRef.current || !mountedRef.current) {
      return;
    }

    applyOverview(nextOverview, loadError);
    setLoading(false);
    setRefreshing(false);
  }, [applyOverview, userId]);

  useEffect(() => {
    if (lastUserIdRef.current !== userId) {
      lastUserIdRef.current = userId;
      requestIdRef.current += 1;
      setOverview(null);
      setError(null);
      setHasLoaded(false);
      setActionError(null);
      setActionMessage(null);
      setActionLoading(false);
      setLoading(Boolean(userId));
      setRefreshing(false);
    }

    if (!userId) {
      return;
    }

    void loadOverview();
  }, [userId, loadOverview]);

  useFocusEffect(
    useCallback(() => {
      if (!didInitialFocusRef.current) {
        didInitialFocusRef.current = true;
        return;
      }

      if (userId) {
        setRefreshing(true);
        void loadOverview();
      }
    }, [loadOverview, userId]),
  );

  const reload = useCallback(() => {
    setRefreshing(true);
    void loadOverview();
  }, [loadOverview]);

  const runAction = useCallback(
    async (action: () => Promise<string | null>): Promise<boolean> => {
      if (!userId || actionInFlightRef.current) {
        return false;
      }

      actionInFlightRef.current = true;
      setActionLoading(true);
      setActionError(null);
      setActionMessage(null);

      try {
        const message = await action();

        if (message && mountedRef.current) {
          setActionMessage(message);
        }

        setRefreshing(true);
        await loadOverview();
        return true;
      } catch (actionFailure) {
        if (mountedRef.current) {
          setActionError(getCoinsErrorMessage(actionFailure));
        }
        return false;
      } finally {
        actionInFlightRef.current = false;

        if (mountedRef.current) {
          setActionLoading(false);
        }
      }
    },
    [loadOverview, userId],
  );

  const completeTask = useCallback(
    async (taskId: string): Promise<boolean> => {
      return runAction(async () => {
        if (!userId) {
          return null;
        }

        const result = await completeTaskRequest(userId, taskId);

        if (result.already_completed) {
          return 'That task was already completed.';
        }

        if (result.reward_coins === null) {
          return 'Task completed. No coin reward is configured for this task.';
        }

        return `Task completed. +${formatNumber(result.reward_coins)} coins earned.`;
      });
    },
    [runAction, userId],
  );

  const purchaseBreak = useCallback(
    async (breakDate: string | null): Promise<boolean> => {
      return runAction(async () => {
        if (!userId) {
          return null;
        }

        const result = await purchaseProtectedBreakRequest(userId, breakDate);
        const priceLabel = `${formatNumber(result.price_coins)} coins`;

        return result.immediate
          ? `Protected break activated for today. ${priceLabel} spent.`
          : `Protected break reserved for ${result.break_date}. ${priceLabel} spent.`;
      });
    },
    [runAction, userId],
  );

  const cancelBreak = useCallback(
    async (breakId: string): Promise<boolean> => {
      return runAction(async () => {
        if (!userId) {
          return null;
        }

        const result = await cancelProtectedBreakRequest(userId, breakId);

        if (result.already_cancelled) {
          return 'This protected break was already cancelled.';
        }

        if (result.expired_refund_coins > 0) {
          return `Protected break cancelled. ${formatNumber(
            result.spendable_refund_coins,
          )} coins restored and ${formatNumber(
            result.expired_refund_coins,
          )} expired coins remain non-spendable.`;
        }

        return `Protected break cancelled. ${formatNumber(
          result.refunded_coins,
        )} coins refunded.`;
      });
    },
    [runAction, userId],
  );

  const markNotificationRead = useCallback(
    async (notificationId: string): Promise<boolean> => {
      return runAction(async () => {
        if (!userId) {
          return null;
        }

        await markNotificationReadRequest(userId, notificationId);
        return null;
      });
    },
    [runAction, userId],
  );

  const clearActionFeedback = useCallback(() => {
    setActionError(null);
    setActionMessage(null);
  }, []);

  return {
    overview,
    loading: userId ? loading : false,
    refreshing,
    hasLoaded: userId ? hasLoaded : true,
    error,
    actionLoading,
    actionError,
    actionMessage,
    reload,
    completeTask,
    purchaseBreak,
    cancelBreak,
    markNotificationRead,
    clearActionFeedback,
  };
}
