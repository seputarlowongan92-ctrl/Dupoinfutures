import { TradeHistoryItem, TradeStatus, TradeDirection } from '../types';
import { supabase } from './supabaseClient';

const LOCAL_STORAGE_TRADES_KEY = 'dupoin_trade_history';

const generateTradeId = (): string => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
  let suffix = '';
  for (let i = 0; i < 10; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `IT${suffix}`;
};

const getLocalTrades = (): TradeHistoryItem[] => {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_TRADES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveLocalTrades = (trades: TradeHistoryItem[]) => {
  try {
    localStorage.setItem(LOCAL_STORAGE_TRADES_KEY, JSON.stringify(trades));
  } catch (e) {
    console.error('Failed to save trade history locally', e);
  }
};

const mapRowToTrade = (row: any): TradeHistoryItem => ({
  id: String(row.id),
  userId: String(row.user_id),
  date: row.date || row.created_at || new Date().toISOString(),
  market: row.market || 'ETH/BTC',
  trx: (String(row.trx || 'BUY').toUpperCase() === 'SELL' ? 'SELL' : 'BUY') as TradeDirection,
  package: row.package || '3 Jam',
  amount: Number(row.amount) || 0,
  rateStake: Number(row.rate_stake) || 0,
  rateEnd: Number(row.rate_end) || 0,
  status: (row.status === 'Win' || row.status === 'Loss' || row.status === 'Pending'
    ? row.status
    : 'Pending') as TradeStatus,
});

const mapTradeToRow = (trade: TradeHistoryItem) => ({
  id: trade.id,
  user_id: trade.userId,
  date: trade.date,
  market: trade.market,
  trx: trade.trx,
  package: trade.package,
  amount: trade.amount,
  rate_stake: trade.rateStake,
  rate_end: trade.rateEnd,
  status: trade.status,
});

const mergeTrades = (localList: TradeHistoryItem[], dbList: TradeHistoryItem[]): TradeHistoryItem[] => {
  const map = new Map<string, TradeHistoryItem>();
  for (const item of localList) {
    map.set(item.id, item);
  }
  for (const item of dbList) {
    map.set(item.id, item);
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
};

export const getAllTradeHistory = async (): Promise<TradeHistoryItem[]> => {
  let dbTrades: TradeHistoryItem[] = [];
  let dbSucceeded = false;

  try {
    const { data, error } = await supabase
      .from('trade_history')
      .select('*')
      .order('date', { ascending: false });

    if (!error && Array.isArray(data)) {
      dbTrades = data.map(mapRowToTrade);
      dbSucceeded = true;
    }
  } catch (err) {
    console.warn('Failed to fetch all trade history from Supabase:', err);
  }

  const localTrades = getLocalTrades();
  const merged = dbSucceeded ? mergeTrades(localTrades, dbTrades) : [...localTrades].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  saveLocalTrades(merged);
  return merged;
};

export const getUserTradeHistory = async (userId: string): Promise<TradeHistoryItem[]> => {
  let dbTrades: TradeHistoryItem[] = [];
  let dbSucceeded = false;

  try {
    const { data, error } = await supabase
      .from('trade_history')
      .select('*')
      .eq('user_id', userId)
      .order('date', { ascending: false });

    if (!error && Array.isArray(data)) {
      dbTrades = data.map(mapRowToTrade);
      dbSucceeded = true;
    }
  } catch (err) {
    console.warn('Failed to fetch user trade history from Supabase:', err);
  }

  const allLocal = getLocalTrades();
  const userLocal = allLocal.filter(t => t.userId === userId);
  const otherLocal = allLocal.filter(t => t.userId !== userId);

  const mergedUser = dbSucceeded ? mergeTrades(userLocal, dbTrades) : [...userLocal].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  saveLocalTrades([...mergedUser, ...otherLocal]);
  return mergedUser;
};

export const createTradeHistory = async (
  payload: Omit<TradeHistoryItem, 'id' | 'date'> & { date?: string }
): Promise<{ trade: TradeHistoryItem; syncedToDb: boolean }> => {
  const newTrade: TradeHistoryItem = {
    id: generateTradeId(),
    userId: payload.userId,
    date: payload.date || new Date().toISOString(),
    market: payload.market.trim() || 'ETH/BTC',
    trx: payload.trx,
    package: payload.package.trim() || '3 Jam',
    amount: Math.max(0, Number(payload.amount) || 0),
    rateStake: Number(payload.rateStake) || 0,
    rateEnd: Number(payload.rateEnd) || 0,
    status: payload.status,
  };

  const localTrades = getLocalTrades();
  saveLocalTrades([newTrade, ...localTrades.filter(t => t.id !== newTrade.id)]);

  let syncedToDb = false;
  try {
    const { error } = await supabase
      .from('trade_history')
      .insert([{ ...mapTradeToRow(newTrade), created_at: new Date().toISOString() }]);
    if (!error) {
      syncedToDb = true;
    } else {
      console.warn('Gagal menyimpan riwayat perdagangan ke Supabase:', error);
    }
  } catch (err) {
    console.warn('Error saving trade history to Supabase:', err);
  }

  return { trade: newTrade, syncedToDb };
};

export const updateTradeHistory = async (
  tradeId: string,
  updates: Partial<Omit<TradeHistoryItem, 'id'>>
): Promise<{ trade: TradeHistoryItem | null; syncedToDb: boolean }> => {
  const localTrades = getLocalTrades();
  const idx = localTrades.findIndex(t => t.id === tradeId);

  let updatedTrade: TradeHistoryItem | null = null;
  if (idx >= 0) {
    updatedTrade = {
      ...localTrades[idx],
      ...updates,
      amount: updates.amount !== undefined ? Math.max(0, Number(updates.amount) || 0) : localTrades[idx].amount,
      rateStake: updates.rateStake !== undefined ? Number(updates.rateStake) || 0 : localTrades[idx].rateStake,
      rateEnd: updates.rateEnd !== undefined ? Number(updates.rateEnd) || 0 : localTrades[idx].rateEnd,
    };
    localTrades[idx] = updatedTrade;
    saveLocalTrades(localTrades);
  }

  const dbPayload: Record<string, any> = {};
  if (updates.userId !== undefined) dbPayload.user_id = updates.userId;
  if (updates.date !== undefined) dbPayload.date = updates.date;
  if (updates.market !== undefined) dbPayload.market = updates.market;
  if (updates.trx !== undefined) dbPayload.trx = updates.trx;
  if (updates.package !== undefined) dbPayload.package = updates.package;
  if (updates.amount !== undefined) dbPayload.amount = Math.max(0, Number(updates.amount) || 0);
  if (updates.rateStake !== undefined) dbPayload.rate_stake = Number(updates.rateStake) || 0;
  if (updates.rateEnd !== undefined) dbPayload.rate_end = Number(updates.rateEnd) || 0;
  if (updates.status !== undefined) dbPayload.status = updates.status;

  let syncedToDb = false;
  try {
    const { data, error } = await supabase
      .from('trade_history')
      .update(dbPayload)
      .eq('id', tradeId)
      .select();
    if (!error) {
      syncedToDb = true;
      if (!updatedTrade && Array.isArray(data) && data.length > 0) {
        updatedTrade = mapRowToTrade(data[0]);
      }
    } else {
      console.warn('Gagal memperbarui riwayat perdagangan di Supabase:', error);
    }
  } catch (err) {
    console.warn('Error updating trade history in Supabase:', err);
  }

  return { trade: updatedTrade, syncedToDb };
};

export const deleteTradeHistory = async (tradeId: string): Promise<boolean> => {
  const localTrades = getLocalTrades();
  saveLocalTrades(localTrades.filter(t => t.id !== tradeId));

  try {
    const { error } = await supabase
      .from('trade_history')
      .delete()
      .eq('id', tradeId);
    if (error) {
      console.warn('Gagal menghapus riwayat perdagangan di Supabase:', error);
    }
  } catch (err) {
    console.warn('Error deleting trade history from Supabase:', err);
  }

  return true;
};

export const parseRupiahInput = (raw: string): number => {
  const cleaned = raw.replace(/[^\d]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};
