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
