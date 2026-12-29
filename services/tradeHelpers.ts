export interface MarketOption {
  label: string;
  symbol: string;
  quote: string;
  binanceSymbol?: string;
  defaultRate: number;
  decimals: number;
}

export const MARKET_OPTIONS: MarketOption[] = [
  { label: 'ETH/BTC', symbol: 'BINANCE:ETHBTC', quote: 'BTC', binanceSymbol: 'ETHBTC', defaultRate: 0.0342097, decimals: 8 },
  { label: 'BTC/USDT', symbol: 'BINANCE:BTCUSDT', quote: 'USDT', binanceSymbol: 'BTCUSDT', defaultRate: 48578.85, decimals: 2 },
  { label: 'ETH/USDT', symbol: 'BINANCE:ETHUSDT', quote: 'USDT', binanceSymbol: 'ETHUSDT', defaultRate: 1550.45, decimals: 2 },
  { label: 'LTC/USDT', symbol: 'BINANCE:LTCUSDT', quote: 'USDT', binanceSymbol: 'LTCUSDT', defaultRate: 39.26, decimals: 2 },
  { label: 'DOGE/USDT', symbol: 'BINANCE:DOGEUSDT', quote: 'USDT', binanceSymbol: 'DOGEUSDT', defaultRate: 0.047, decimals: 5 },
  { label: 'EUR/USD', symbol: 'FX_IDC:EURUSD', quote: 'USD', defaultRate: 1.06702, decimals: 5 },
  { label: 'GBP/USD', symbol: 'FX_IDC:GBPUSD', quote: 'USD', defaultRate: 1.268, decimals: 5 },
  { label: 'XAU/USD', symbol: 'OANDA:XAUUSD', quote: 'USD', defaultRate: 2345.5, decimals: 2 },
];

export const TIME_PACKAGES = [
  '10 Second',
  '1 Minute',
  '5 Minute',
  '15 Minute',
  '30 Minute',
  '1 Hour',
  '3 Hour',
  '1 Day',
];

export const parseDurationSeconds = (pkg: string): number => {
  const lower = (pkg || '').toLowerCase();
  const numMatch = lower.match(/(\d+)/);
  const value = numMatch ? parseInt(numMatch[1], 10) : 10;

  if (lower.includes('second') || lower.includes('detik')) return Math.max(1, value);
  if (lower.includes('minute') || lower.includes('menit')) return Math.max(1, value) * 60;
  if (lower.includes('hour') || lower.includes('jam')) return Math.max(1, value) * 3600;
  if (lower.includes('day') || lower.includes('hari')) return Math.max(1, value) * 86400;
  return 10;
};

export const formatDHMS = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(days)}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
};

export const formatCommaNumber = (value: number): string => {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

export const formatStakeRp = (value: number): string => {
  return `Rp ${formatCommaNumber(value)}`;
};

export const formatStakeDate = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${weekdays[d.getDay()]}, ${pad(d.getDate())}-${months[d.getMonth()]}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

export const getMarketMeta = (marketLabel: string): MarketOption => {
  return (
    MARKET_OPTIONS.find((m) => m.label.toLowerCase() === (marketLabel || '').toLowerCase()) || {
      label: marketLabel || 'ETH/BTC',
      symbol: 'BINANCE:ETHBTC',
      quote: marketLabel?.includes('/') ? marketLabel.split('/')[1] : 'BTC',
      defaultRate: 0.0342097,
      decimals: 8,
    }
  );
};

export const formatMarketRate = (rate: number, marketLabel: string): string => {
  const meta = getMarketMeta(marketLabel);
  if (!Number.isFinite(rate) || rate <= 0) return '---';
  return `${rate.toFixed(meta.decimals)} ${meta.quote}`;
};

export const fetchLiveMarketRate = async (market: MarketOption): Promise<number> => {
  if (!market.binanceSymbol) return market.defaultRate;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${market.binanceSymbol}`, {
      signal: controller.signal,
    });
    if (res.ok) {
      const data = await res.json();
      const parsed = Number(data?.price);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Fallback cleanly to defaultRate
  } finally {
    window.clearTimeout(timer);
  }
  return market.defaultRate;
};

export interface PosterPayoutTier {
  modal: number;
  hasil: number;
  paket: string;
}

export const POSTER_WIN_PAYOUTS: PosterPayoutTier[] = [
  // PAKET BASIC
  { modal: 300000, hasil: 12000000, paket: 'BASIC' },
  { modal: 500000, hasil: 22000000, paket: 'BASIC' },
  { modal: 800000, hasil: 25000000, paket: 'BASIC' },
  { modal: 1000000, hasil: 31000000, paket: 'BASIC' },
  // PAKET SILVER
  { modal: 1200000, hasil: 36000000, paket: 'SILVER' },
  { modal: 1600000, hasil: 42000000, paket: 'SILVER' },
  { modal: 2000000, hasil: 48000000, paket: 'SILVER' },
  { modal: 2400000, hasil: 67500000, paket: 'SILVER' },
  // PAKET GOLD
  { modal: 3000000, hasil: 75000000, paket: 'GOLD' },
  { modal: 3500000, hasil: 105000000, paket: 'GOLD' },
  { modal: 4000000, hasil: 135000000, paket: 'GOLD' },
  { modal: 5000000, hasil: 180000000, paket: 'GOLD' },
  // PAKET PLATINUM
  { modal: 6000000, hasil: 240000000, paket: 'PLATINUM' },
  { modal: 7000000, hasil: 300000000, paket: 'PLATINUM' },
  { modal: 8000000, hasil: 360000000, paket: 'PLATINUM' },
  { modal: 9000000, hasil: 420000000, paket: 'PLATINUM' },
  // PAKET SIGNATURE
  { modal: 15000000, hasil: 460000000, paket: 'SIGNATURE' },
];

export const getPosterTier = (amount: number): PosterPayoutTier | undefined => {
  const rounded = Math.round(Number(amount) || 0);
  return POSTER_WIN_PAYOUTS.find((tier) => tier.modal === rounded);
};

export const getWinPayout = (amount: number): number => {
  const numeric = Number(amount) || 0;
  if (numeric <= 0) return 0;
  const tier = getPosterTier(numeric);
  if (tier) return tier.hasil;
  return numeric * 2;
};

export const getWinPercentLabel = (amount: number): string => {
  const numeric = Number(amount) || 0;
  if (numeric <= 0) return '0%';
  const payout = getWinPayout(numeric);
  const pct = (payout / numeric) * 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
};

export const formatTradeNotificationMessage = (trade: {
  id: string;
  market: string;
  trx: string;
  package: string;
  amount: number;
  status: 'Win' | 'Loss' | 'Pending';
}): string => {
  if (trade.status === 'Win') {
    const winAmount = getWinPayout(trade.amount);
    const pct = getWinPercentLabel(trade.amount);
    return `Trade WIN [${trade.id}] ${trade.market} (${trade.trx} ${trade.package}): Hasil ${formatStakeRp(winAmount)} (${pct}).`;
  }
  if (trade.status === 'Loss') {
    return `Trade LOSS [${trade.id}] ${trade.market} (${trade.trx} ${trade.package}): Stake ${formatStakeRp(trade.amount)} tidak mencapai target rate.`;
  }
  return `Trade PENDING [${trade.id}] ${trade.market} (${trade.trx} ${trade.package}): Stake ${formatStakeRp(trade.amount)} sedang diproses.`;
};
