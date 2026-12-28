import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { TradeDirection, TradeHistoryItem } from '../../types';
import * as tradeService from '../../services/tradeService';
import { ClockIcon, ArrowPathIcon, ChevronRightIcon } from '@heroicons/react/24/outline';

const TIME_PACKAGES = ['10 Detik', '1 Menit', '5 Menit', '15 Menit', '30 Menit', '1 Jam', '3 Jam', '1 Hari'];

interface MarketOption {
  label: string;
  symbol: string;
  defaultRate: number;
}

const MARKET_OPTIONS: MarketOption[] = [
  { label: 'ETH/BTC', symbol: 'BINANCE:ETHBTC', defaultRate: 0.03212 },
  { label: 'BTC/USDT', symbol: 'BINANCE:BTCUSDT', defaultRate: 64250.0 },
  { label: 'ETH/USDT', symbol: 'BINANCE:ETHUSDT', defaultRate: 3150.0 },
  { label: 'LTC/USDT', symbol: 'BINANCE:LTCUSDT', defaultRate: 54.48 },
  { label: 'DOGE/USDT', symbol: 'BINANCE:DOGEUSDT', defaultRate: 0.09526 },
  { label: 'EUR/USD', symbol: 'FX_IDC:EURUSD', defaultRate: 1.0845 },
  { label: 'GBP/USD', symbol: 'FX_IDC:GBPUSD', defaultRate: 1.268 },
  { label: 'XAU/USD', symbol: 'OANDA:XAUUSD', defaultRate: 2345.5 },
];

const TradePage: React.FC = () => {
  const { user } = useAuth();
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedMarket, setSelectedMarket] = useState<MarketOption>(MARKET_OPTIONS[0]);
  const [stakeAmount, setStakeAmount] = useState('50.000');
  const [tradeTime, setTradeTime] = useState('3 Jam');
  const [tradeHistory, setTradeHistory] = useState<TradeHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSubmittingTrade, setIsSubmittingTrade] = useState(false);
  const [tradeNotice, setTradeNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadTradeHistory = useCallback(async () => {
    if (!user?.id) {
      setTradeHistory([]);
      return;
    }
    setIsLoadingHistory(true);
    try {
      const items = await tradeService.getUserTradeHistory(user.id);
      setTradeHistory(items);
    } catch (err) {
      console.error('Error loading trade history:', err);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadTradeHistory();
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'dupoin_trade_history') {
        loadTradeHistory();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [loadTradeHistory]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    container.innerHTML = '';

    const widgetContainer = document.createElement('div');
    widgetContainer.className = 'tradingview-widget-container__widget';
    widgetContainer.style.height = '100%';
    widgetContainer.style.width = '100%';
    container.appendChild(widgetContainer);

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 1024;

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: selectedMarket.symbol,
      interval: '1',
      timezone: 'Etc/UTC',
      theme: 'light',
      style: '1',
      locale: 'en',
      enable_publishing: false,
      hide_top_toolbar: false,
      hide_side_toolbar: isMobile,
      hide_legend: false,
      hide_volume: false,
      save_image: true,
      allow_symbol_change: false,
      calendar: false,
      withdateranges: false,
      studies: ['STD;Bollinger_Bands', 'STD;Parabolic_SAR'],
      support_host: 'https://www.tradingview.com',
    });
    container.appendChild(script);

    return () => {
      container.innerHTML = '';
    };
  }, [selectedMarket.symbol]);

  const handleMarketChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const found = MARKET_OPTIONS.find((m) => m.symbol === e.target.value);
    if (found) setSelectedMarket(found);
  };

  const handlePlaceTrade = async (direction: TradeDirection) => {
    if (!user?.id) return;
    const numericAmount = tradeService.parseRupiahInput(stakeAmount);
    if (!numericAmount || numericAmount <= 0) {
      setTradeNotice({ type: 'error', text: 'Masukkan nominal trade yang valid.' });
      setTimeout(() => setTradeNotice(null), 4000);
      return;
    }

    setIsSubmittingTrade(true);
    try {
      const { trade } = await tradeService.createTradeHistory({
        userId: user.id,
        market: selectedMarket.label,
        trx: direction,
        package: tradeTime,
        amount: numericAmount,
        rateStake: selectedMarket.defaultRate,
        rateEnd: selectedMarket.defaultRate,
        status: 'Pending',
      });
      setTradeNotice({
        type: 'success',
        text: `Order ${direction} ${selectedMarket.label} Rp ${trade.amount.toLocaleString('id-ID')} (${tradeTime}) tercatat dengan status Pending.`,
      });
      setTimeout(() => setTradeNotice(null), 4000);
      await loadTradeHistory();
    } catch {
      setTradeNotice({ type: 'error', text: 'Gagal mencatat order perdagangan.' });
      setTimeout(() => setTradeNotice(null), 4000);
    } finally {
      setIsSubmittingTrade(false);
    }
  };

  return (
    <div className="w-full flex flex-col space-y-4 sm:space-y-5">
      {/* 1. Page Title & Breadcrumb Card (matching reference mobile layout) */}
      <div className="bg-white rounded-md border border-gray-200/80 shadow-sm px-4 py-4 sm:px-5 sm:py-5">
        <h1 className="text-[22px] sm:text-2xl font-normal text-[#45545C] leading-tight mb-3">
          Trade
        </h1>
        <nav
          aria-label="Breadcrumb"
          className="bg-[#E9ECEF] rounded px-3 py-2 flex items-center gap-2 text-xs text-[#6B7280]"
        >
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[#4B5563] hover:text-[#08B9ED] transition-colors font-medium"
          >
            <svg
              className="w-3.5 h-3.5 text-[#4B5563] shrink-0"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 4a9 9 0 0 0-9 9c0 2.02.67 3.88 1.79 5.38a1 1 0 0 0 .8.4h12.82a1 1 0 0 0 .8-.4A8.96 8.96 0 0 0 21 13a9 9 0 0 0-9-9zm-4 9a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm4-4a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm4 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm-3.29 2.71a1 1 0 0 1-1.42 0 1 1 0 0 1 0-1.42l2.83-2.83a.75.75 0 0 1 1.06 1.06l-2.47 3.19z" />
            </svg>
            <span>Home</span>
          </Link>
          <ChevronRightIcon className="w-3 h-3 text-[#9CA3AF] shrink-0" />
          <span className="text-[#89939D] font-normal">Trade</span>
        </nav>
      </div>

      {/* 2. Trading Terminal Card (matching reference mobile layout) */}
      <div className="bg-white rounded-md border border-gray-200/80 shadow-sm p-3 sm:p-4 flex flex-col gap-3">
        {/* Market Selector Dropdown Box */}
        <div className="relative w-full">
          <select
            value={selectedMarket.symbol}
            onChange={handleMarketChange}
            aria-label="Pilih Market"
            className="w-full appearance-none bg-white border border-gray-300/90 hover:border-gray-400 focus:border-[#08B9ED] rounded px-3.5 py-2.5 pr-9 text-sm font-medium text-[#45545C] outline-none transition-colors cursor-pointer"
          >
            {MARKET_OPTIONS.map((m) => (
              <option key={m.symbol} value={m.symbol}>
                {m.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF]">
            <svg className="w-3 h-3 fill-current" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M6 8.5L1.5 3.5h9L6 8.5z" />
            </svg>
          </span>
        </div>

        {/* Chart Frame */}
        <div className="relative w-full h-[460px] sm:h-[540px] lg:h-[620px] bg-white border border-gray-200/80 rounded overflow-hidden">
          <div
            id="tradingview_chart"
            className="tradingview-widget-container w-full h-full"
            ref={containerRef}
          />
        </div>

        {/* Trade Controls */}
        <div className="pt-1 flex flex-wrap lg:flex-nowrap items-center gap-2.5 sm:gap-3">
          <div className="flex items-center bg-white border border-gray-300 rounded overflow-hidden w-full sm:w-auto flex-grow lg:max-w-[200px]">
            <div className="px-3 py-2.5 text-[#89939D] text-xs sm:text-sm font-semibold border-r border-gray-200 bg-gray-50">
              IDR
            </div>
            <input
              type="text"
              value={stakeAmount}
              onChange={(e) => setStakeAmount(e.target.value)}
              className="w-full px-3 py-2.5 text-[#45545C] text-sm outline-none font-sans tabular-nums bg-white"
              aria-label="Nominal Trade IDR"
            />
          </div>

          <div className="flex items-center bg-white border border-gray-300 rounded overflow-hidden w-full sm:w-auto flex-grow lg:max-w-[180px] hover:border-[#08B9ED] transition-colors">
            <div className="px-3 py-2.5 text-[#89939D] border-r border-gray-200 bg-gray-50">
              <ClockIcon className="w-4 h-4" />
            </div>
            <select
              value={tradeTime}
              onChange={(e) => setTradeTime(e.target.value)}
              className="w-full px-3 py-2.5 text-[#45545C] text-sm font-medium bg-white outline-none cursor-pointer"
              aria-label="Durasi perdagangan"
            >
              {TIME_PACKAGES.map((pkg) => (
                <option key={pkg} value={pkg}>
                  {pkg}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() => handlePlaceTrade('BUY')}
            disabled={isSubmittingTrade}
            className="flex-1 bg-[#00C99A] hover:bg-[#00B68B] disabled:opacity-60 text-white font-bold py-3 px-4 sm:px-6 rounded flex items-center justify-center space-x-2 transition-all active:scale-[0.99] shadow-sm cursor-pointer"
          >
            <div className="bg-white/20 p-1 rounded-full">
              <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 10l7-7m0 0l7 7m-7-7v18" />
              </svg>
            </div>
            <span className="text-sm sm:text-base tracking-wide">Buy 99%</span>
          </button>

          <button
            onClick={() => handlePlaceTrade('SELL')}
            disabled={isSubmittingTrade}
            className="flex-1 bg-[#F20D16] hover:bg-[#D90B13] disabled:opacity-60 text-white font-bold py-3 px-4 sm:px-6 rounded flex items-center justify-center space-x-2 transition-all active:scale-[0.99] shadow-sm cursor-pointer"
          >
            <div className="bg-white/20 p-1 rounded-full rotate-180">
              <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 10l7-7m0 0l7 7m-7-7v18" />
              </svg>
            </div>
            <span className="text-sm sm:text-base tracking-wide">Sell 99%</span>
          </button>
        </div>

        {tradeNotice && (
          <div
            className={`px-3.5 py-2.5 text-xs font-semibold rounded border ${
              tradeNotice.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {tradeNotice.text}
          </div>
        )}
      </div>

      {/* 3. History Card */}
      <div className="bg-white rounded-md border border-gray-200/80 overflow-hidden shadow-sm">
        <div className="px-4 sm:px-6 py-4 border-b border-gray-100 bg-[#F8FAFC] flex items-center justify-between">
          <h2 className="text-lg sm:text-xl font-bold text-[#45545C]">Riwayat Perdagangan</h2>
          <button
            onClick={loadTradeHistory}
            disabled={isLoadingHistory}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#45545C] bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-60 cursor-pointer"
          >
            <ArrowPathIcon className={`w-3.5 h-3.5 text-[#08B9ED] ${isLoadingHistory ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="overflow-x-auto min-h-[200px]">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-[#89939D] text-xs font-semibold">
                <th className="px-5 py-3.5">Tanggal</th>
                <th className="px-5 py-3.5">Market</th>
                <th className="px-5 py-3.5">Trx</th>
                <th className="px-5 py-3.5">Paket</th>
                <th className="px-5 py-3.5">Jumlah</th>
                <th className="px-5 py-3.5 text-center">Rate Stake</th>
                <th className="px-5 py-3.5 text-center">Rate End</th>
                <th className="px-5 py-3.5 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs text-[#45545C]">
              {tradeHistory.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#89939D] text-sm">
                    Belum ada riwayat transaksi perdagangan.
                  </td>
                </tr>
              ) : (
                tradeHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3.5 text-[#89939D] font-sans tabular-nums">
                      {new Date(item.date).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}, {new Date(item.date).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="px-5 py-3.5 font-bold">{item.market}</td>
                    <td className="px-5 py-3.5 font-bold">
                      <span className={item.trx === 'BUY' ? 'text-[#00C99A]' : 'text-[#F20D16]'}>
                        {item.trx}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">{item.package}</td>
                    <td className="px-5 py-3.5 font-bold font-sans tabular-nums">
                      Rp {item.amount.toLocaleString('id-ID')}
                    </td>
                    <td className="px-5 py-3.5 text-center font-sans tabular-nums">{item.rateStake.toFixed(5)}</td>
                    <td className="px-5 py-3.5 text-center font-sans tabular-nums">{item.rateEnd.toFixed(5)}</td>
                    <td className="px-5 py-3.5 text-center">
                      <span
                        className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                          item.status === 'Win'
                            ? 'bg-[#00C99A]/15 text-[#009E78]'
                            : item.status === 'Pending'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-[#F20D16]/15 text-[#D10B12]'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default TradePage;