export type CoinTransactionType =
  | 'mandatory_task_reward'
  | 'optional_task_reward'
  | 'protected_break_purchase'
  | 'protected_break_refund'
  | 'refund_expired_coins'
  | 'coin_expiry';

export type TodayStatus = 'maintained' | 'protected' | 'pending' | 'broken';

export type ProtectedBreakStatus = 'scheduled' | 'used' | 'cancelled';

export type CoinWallet = {
  available_balance: number;
  total_earned: number;
  total_spent: number;
  total_expired: number;
  total_refunded: number;
};

export type CoinBatch = {
  id: string;
  earned_amount: number;
  remaining_amount: number;
  earned_at: string;
  expires_at: string;
  status: 'active' | 'expired';
};

export type CoinTransaction = {
  id: string;
  transaction_type: CoinTransactionType;
  amount: number;
  balance_after: number;
  source_type: string | null;
  source_id: string | null;
  description: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type ProtectedBreak = {
  id: string;
  break_date: string;
  week_start_date: string;
  status: ProtectedBreakStatus;
  price_coins: number;
  purchased_at: string;
  used_at: string | null;
  cancelled_at: string | null;
  refunded_at: string | null;
  cancellable: boolean;
};

export type CoinsNotification = {
  id: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  scheduled_for: string;
  delivered_at: string | null;
  read_at: string | null;
  created_at: string;
};

export type DailyTask = {
  id: string;
  task_definition_id: string;
  task_date: string;
  title: string;
  is_mandatory: boolean;
  reward_coins: number | null;
  completed_at: string | null;
  created_at: string;
};

export type StreakOverview = {
  current_streak: number;
  best_streak: number;
  today_status: TodayStatus;
  today_date: string;
  last_qualifying_date: string | null;
  mandatory_total: number;
  mandatory_completed: number;
  optional_total: number;
  optional_completed: number;
};

export type WeeklyBreakOverview = {
  week_start_date: string;
  limit: number;
  consumed: number;
  remaining: number;
};

export type CoinsOverview = {
  local_date: string;
  timezone: string;
  price_coins: number;
  coin_expiry_days: number;
  wallet: CoinWallet;
  batches: CoinBatch[];
  transactions: CoinTransaction[];
  breaks: ProtectedBreak[];
  notifications: CoinsNotification[];
  tasks: DailyTask[];
  streak: StreakOverview;
  weekly: WeeklyBreakOverview;
};

export type SyncCoinsStateResult = {
  local_date: string;
  timezone: string;
  balance: number;
  price_coins: number;
};

export type CompleteTaskResult = {
  completed: boolean;
  already_completed: boolean;
  completion_id: string;
  task_id: string;
  reward_coins: number | null;
  batch_id: string | null;
  transaction_id?: string | null;
  wallet_balance: number;
  local_date: string;
};

export type PurchaseProtectedBreakResult = {
  break_id: string;
  break_date: string;
  status: ProtectedBreakStatus;
  immediate: boolean;
  price_coins: number;
  wallet_balance: number;
  week_start_date: string;
  weekly_consumed: number;
  weekly_limit: number;
  weekly_remaining: number;
};

export type CancelProtectedBreakResult = {
  break_id: string;
  cancelled: boolean;
  already_cancelled: boolean;
  refunded_coins: number;
  spendable_refund_coins: number;
  expired_refund_coins: number;
  wallet_balance: number;
  week_start_date: string;
  weekly_consumed: number;
  weekly_limit: number;
  weekly_remaining: number;
};
