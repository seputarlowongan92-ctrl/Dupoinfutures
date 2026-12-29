import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTransactions } from '../../context/TransactionContext';
import { TradeDirection, TradeHistoryItem, TradeStatus } from '../../types';
import * as tradeService from '../../services/tradeService';
import * as authService from '../../services/authService';
import {
  MARKET_OPTIONS,
  TIME_PACKAGES,
  MarketOption,
  parseDurationSeconds,
  formatDHMS,
  formatCommaNumber,
  formatStakeRp,
  formatStakeDate,
  formatMarketRate,
  fetchLiveMarketRate,
  getWinPayout,
  getWinPercentLabel,
  getPosterTier,
  formatTradeNotificationMessage,
} from '../../services/tradeHelpers';
import {
  ClockIcon,
  ChevronRightIcon,
  CheckCircleIcon,
  XCircleIcon,
  ChevronDownIcon,
} from '@heroicons/react/24/outline';

type HistoryFilter = 'ALL' | TradeStatus;

const DottedSpinnerIcon: React.FC = () => (
  <svg
    className="w-4 h-4 animate-spin text-white shrink-0"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <circle cx="12" cy="3" r="2" fill="currentColor" fillOpacity="1" />
    <circle cx="18.36" cy="5.64" r="1.8" fill="currentColor" fillOpacity="0.88" />
    <circle cx="21" cy="12" r="1.6" fill="currentColor" fillOpacity="0.76" />
    <circle cx="18.36" cy="18.36" r="1.5" fill="currentColor" fillOpacity="0.64" />
    <circle cx="12" cy="21" r="1.4" fill="currentColor" fillOpacity="0.52" />
    <circle cx="5.64" cy="18.36" r="1.3" fill="currentColor" fillOpacity="0.4" />
    <circle cx="3" cy="12" r="1.2" fill="currentColor" fillOpacity="0.28" />
    <circle cx="5.64" cy="5.64" r="1.1" fill="currentColor" fillOpacity="0.16" />
  </svg>
);

const TradePage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const { balance, fetchTransactions } = useTransactions();
  const containerRef = useRef<HTMLDivElement>(null);
  const stakeCardRef = useRef<HTMLDivElement>(null);
  const settlingIdsRef = useRef<Set<string>>(new Set());

  const [selectedMarket, setSelectedMarket] = useState<MarketOption>(MARKET_OPTIONS[0]);
  const [stakeAmount, setStakeAmount] = useState('');
  const [tradeTime, setTradeTime] = useState('10 Second');
  const [tradeHistory, setTradeHistory] = useState<TradeHistoryItem[]>([]);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('ALL');
  const [selectedStakeId, setSelectedStakeId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const [isSubmittingTrade, setIsSubmittingTrade] = useState(false);
  const [tradeNotice, setTradeNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingCloseNoticeId, setPendingCloseNoticeId] = useState<string | null>(null);

  const loadTradeHistory = useCallback(async () => {
    if (!user?.id) {
      setTradeHistory([]);
      return;
    }
    try {
      const items = await tradeService.getUserTradeHistory(user.id);
      setTradeHistory(items);
    } catch (err) {
      console.error('Error loading trade history:', err);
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

  // Mount TradingView chart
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

  // All active Pending trades MUST remain visible at all times until timer finishes or Admin sets Win/Loss
  const pendingTrades = useMemo(
    () => tradeHistory.filter((t) => t.status === 'Pending'),
    [tradeHistory]
  );

  // Also allow viewing a completed (Win/Loss) trade when clicked in history or right after settlement
  const visibleStakeCards = useMemo(() => {
    const list: TradeHistoryItem[] = [...pendingTrades];
    if (selectedStakeId) {
      const selected = tradeHistory.find((t) => t.id === selectedStakeId);
      if (selected && !list.some((t) => t.id === selected.id)) {
        list.unshift(selected);
      }
    }
    return list;
  }, [pendingTrades, selectedStakeId, tradeHistory]);

  const hasPending = pendingTrades.length > 0;

  // Tick every 1 second while any position is Pending
  useEffect(() => {
    if (!hasPending) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasPending]);

  // Poll every 4 seconds while any position is Pending so Admin Win/Loss changes reflect immediately
  useEffect(() => {
    if (!hasPending || !user?.id) return;
    const pollInterval = window.setInterval(() => {
      loadTradeHistory();
      refreshUser();
      fetchTransactions();
    }, 4000);
    return () => window.clearInterval(pollInterval);
  }, [hasPending, user?.id, loadTradeHistory, refreshUser, fetchTransactions]);

  // Settle any pending trade whose countdown has reached 00d 00h 00m 00s (works for 10s, 1h, 3h, 1d, etc.)
  const settleTrade = useCallback(
    async (trade: TradeHistoryItem) => {
      if (!user?.id || settlingIdsRef.current.has(trade.id)) return;
      settlingIdsRef.current.add(trade.id);

      try {
        // Re-check latest state in case Admin already changed status to Win/Loss
        const latestList = await tradeService.getUserTradeHistory(user.id);
        const latest = latestList.find((t) => t.id === trade.id);
        if (!latest || latest.status !== 'Pending') {
          setTradeHistory(latestList);
          return;
        }

        const marketObj = MARKET_OPTIONS.find((m) => m.label === latest.market) || MARKET_OPTIONS[0];
        const liveEndRate = await fetchLiveMarketRate(marketObj);

        let finalRateEnd = liveEndRate;
        if (Math.abs(finalRateEnd - latest.rateStake) < latest.rateStake * 0.0001) {
          const factor = (Math.random() * 0.003 + 0.0008) * (Math.random() > 0.5 ? 1 : -1);
          finalRateEnd = Math.max(0.00000001, latest.rateStake * (1 + factor));
        }
        finalRateEnd = Number(finalRateEnd.toFixed(marketObj.decimals));

        const won =
          latest.trx === 'BUY' ? finalRateEnd > latest.rateStake : finalRateEnd < latest.rateStake;
        const finalStatus: TradeStatus = won ? 'Win' : 'Loss';
        const returnAmount = getWinPayout(latest.amount);

        await tradeService.updateTradeHistory(latest.id, {
          rateEnd: finalRateEnd,
          status: finalStatus,
        });

        if (won) {
          const currentUser = await authService.getCurrentUser();
          const currentBal = currentUser ? Number(currentUser.balance) : balance;
          await authService.updateUserBalance(user.id, currentBal + returnAmount);
        }

        await authService.replaceTradeNotification(
          user.id,
          latest.id,
          formatTradeNotificationMessage({
            ...latest,
            status: finalStatus,
          })
        );

        // Keep settled card open so user sees final WIN/LOSS result until they click Close
        setSelectedStakeId(latest.id);
        await refreshUser();
        await fetchTransactions();
        await loadTradeHistory();
      } catch (err) {
        console.error('Error settling trade:', err);
      } finally {
        settlingIdsRef.current.delete(trade.id);
      }
    },
    [user?.id, balance, refreshUser, fetchTransactions, loadTradeHistory]
  );

  useEffect(() => {
    pendingTrades.forEach((trade) => {
      const startMs = new Date(trade.date).getTime();
      const durationSec = parseDurationSeconds(trade.package);
      const endMs = startMs + durationSec * 1000;
      if (nowMs >= endMs) {
        settleTrade(trade);
      }
    });
  }, [nowMs, pendingTrades, settleTrade]);

  const handleStakeInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawDigits = e.target.value.replace(/[^\d]/g, '');
    if (!rawDigits) {
      setStakeAmount('');
      return;
    }
    const num = Number(rawDigits);
    if (!Number.isFinite(num)) return;
    setStakeAmount(formatCommaNumber(num));
  };

  const handleMarketChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const found = MARKET_OPTIONS.find((m) => m.symbol === e.target.value);
    if (found) setSelectedMarket(found);
  };

  const handlePlaceTrade = async (direction: TradeDirection) => {
    if (!user?.id) return;
    const numericAmount = tradeService.parseRupiahInput(stakeAmount);
    if (!numericAmount || numericAmount <= 0) {
      setTradeNotice({ type: 'error', text: 'Masukkan Stake Amount yang valid.' });
      setTimeout(() => setTradeNotice(null), 4000);
      return;
    }
    if (balance < numericAmount) {
      setTradeNotice({
        type: 'error',
        text: `Saldo tidak mencukupi. Saldo Anda saat ini ${formatStakeRp(balance)}.`,
      });
      setTimeout(() => setTradeNotice(null), 4000);
      return;
    }

    setIsSubmittingTrade(true);
    try {
      const liveRate = await fetchLiveMarketRate(selectedMarket);
      const roundedRate = Number(liveRate.toFixed(selectedMarket.decimals));

      const newBalance = Math.max(0, balance - numericAmount);
      await authService.updateUserBalance(user.id, newBalance);

      const { trade } = await tradeService.createTradeHistory({
        userId: user.id,
        market: selectedMarket.label,
        trx: direction,
        package: tradeTime,
        amount: numericAmount,
        rateStake: roundedRate,
        rateEnd: 0,
        status: 'Pending',
      });

      setNowMs(Date.now());
      setSelectedStakeId(trade.id);
      setPendingCloseNoticeId(null);
      await refreshUser();
      await fetchTransactions();
      await loadTradeHistory();

      window.setTimeout(() => {
        stakeCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
    } catch {
      setTradeNotice({ type: 'error', text: 'Gagal memproses perdagangan.' });
      setTimeout(() => setTradeNotice(null), 4000);
    } finally {
      setIsSubmittingTrade(false);
    }
  };

  const handleCloseStakeCard = (stake: TradeHistoryItem) => {
    if (stake.status === 'Pending') {
      // Never hide a Pending position until timer expires or Admin sets Win/Loss
      setPendingCloseNoticeId(stake.id);
      window.setTimeout(() => {
        setPendingCloseNoticeId((prev) => (prev === stake.id ? null : prev));
      }, 3500);
      return;
    }
    setSelectedStakeId((prev) => (prev === stake.id ? null : prev));
  };

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'ALL') return tradeHistory;
    return tradeHistory.filter((item) => item.status === historyFilter);
  }, [tradeHistory, historyFilter]);

  const getCountdownSeconds = (trade: TradeHistoryItem): number => {
    const startMs = new Date(trade.date).getTime();
    const endMs = startMs + parseDurationSeconds(trade.package) * 1000;
    return Math.max(0, Math.ceil((endMs - nowMs) / 1000));
  };

  const getDateEndIso = (trade: TradeHistoryItem): string => {
    const startMs = new Date(trade.date).getTime();
    const endMs = startMs + parseDurationSeconds(trade.package) * 1000;
    return new Date(endMs).toISOString();
  };

  return (
    <div className="w-full flex flex-col space-y-4 sm:space-y-5">
      {/* 1. Page Title & Breadcrumb Card */}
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

      {/* 2. Trading Terminal Card */}
      <div className="bg-white rounded-md border border-gray-200/80 shadow-sm p-3 sm:p-4 flex flex-col gap-3">
        {/* Market Selector Dropdown */}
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
        <div className="relative w-full h-[380px] sm:h-[520px] lg:h-[600px] bg-white border border-gray-200/80 rounded overflow-hidden">
          <div
            id="tradingview_chart"
            className="tradingview-widget-container w-full h-full"
            ref={containerRef}
          />
        </div>

        {/* Bottom Control Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 sm:gap-3 pt-1">
          {/* IDR Stake Input */}
          <div className="flex items-center bg-white border border-gray-300 focus-within:border-[#08B9ED] focus-within:ring-2 focus-within:ring-[#08B9ED]/20 rounded-md overflow-hidden w-full lg:max-w-[220px] transition-all">
            <div className="px-3.5 py-2.5 text-[#89939D] text-xs sm:text-sm font-semibold border-r border-gray-200 bg-[#F8FAFC]">
              IDR
            </div>
            <input
              type="text"
              inputMode="numeric"
              value={stakeAmount}
              onChange={handleStakeInputChange}
              placeholder="Stake Amount"
              className="w-full px-3 py-2.5 text-[#45545C] placeholder:text-[#9CA3AF] text-sm font-medium outline-none font-sans tabular-nums bg-white"
              aria-label="Stake Amount"
            />
          </div>

          {/* Duration Dropdown */}
          <div className="relative flex items-center bg-white border border-gray-300 hover:border-[#08B9ED] rounded-md overflow-hidden w-full lg:max-w-[200px] transition-colors">
            <div className="px-3 py-2.5 text-[#89939D] border-r border-gray-200 bg-[#F8FAFC]">
              <ClockIcon className="w-4 h-4" />
            </div>
            <select
              value={tradeTime}
              onChange={(e) => setTradeTime(e.target.value)}
              className="w-full appearance-none px-3 py-2.5 pr-8 text-[#45545C] text-sm font-medium bg-white outline-none cursor-pointer"
              aria-label="Durasi perdagangan"
            >
              {TIME_PACKAGES.map((pkg) => (
                <option key={pkg} value={pkg}>
                  {pkg}
                </option>
              ))}
            </select>
            <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9CA3AF]" />
          </div>

          {/* Buy 100% / Sell 100% */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 w-full lg:flex-1">
            <button
              onClick={() => handlePlaceTrade('BUY')}
              disabled={isSubmittingTrade}
              className="bg-[#00C99A] hover:bg-[#00B68B] disabled:opacity-60 text-white font-bold py-2.5 sm:py-3 px-3 sm:px-6 rounded-md flex items-center justify-center gap-2 transition-all active:scale-[0.99] shadow-sm cursor-pointer"
            >
              <span className="bg-white/25 w-5 h-5 rounded-full flex items-center justify-center shrink-0">
                <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 10l7-7m0 0l7 7m-7-7v18" />
                </svg>
              </span>
              <span className="text-sm sm:text-base tracking-wide whitespace-nowrap">Buy 100%</span>
            </button>

            <button
              onClick={() => handlePlaceTrade('SELL')}
              disabled={isSubmittingTrade}
              className="bg-[#FA7E6E] hover:bg-[#F26452] disabled:opacity-60 text-white font-bold py-2.5 sm:py-3 px-3 sm:px-6 rounded-md flex items-center justify-center gap-2 transition-all active:scale-[0.99] shadow-sm cursor-pointer"
            >
              <span className="bg-white/25 w-5 h-5 rounded-full flex items-center justify-center shrink-0 rotate-180">
                <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 10l7-7m0 0l7 7m-7-7v18" />
                </svg>
              </span>
              <span className="text-sm sm:text-base tracking-wide whitespace-nowrap">Sell 100%</span>
            </button>
          </div>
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

      {/* 3. Persistent Active Stake Cards (matches reference screenshot exactly — never disappears while Pending) */}
      {visibleStakeCards.map((stake, idx) => {
        const remainingSec = getCountdownSeconds(stake);
        const tier = getPosterTier(stake.amount);

        return (
          <div
            key={stake.id}
            ref={idx === 0 ? stakeCardRef : undefined}
            className="bg-white rounded-md border border-gray-200/80 shadow-sm px-5 py-6 sm:px-7 sm:py-7 animate-fade-in"
          >
            {/* Title */}
            <h2 className="text-[22px] sm:text-[26px] font-normal text-[#3F4D59] tracking-tight leading-snug mb-3">
              Stake [{stake.id}]
            </h2>

            {/* Soft coral Close button right under title */}
            <div className="mb-6">
              <button
                onClick={() => handleCloseStakeCard(stake)}
                className="bg-[#FC9A7E] hover:bg-[#FA8664] text-white text-sm font-medium px-4 py-1.5 rounded transition-colors cursor-pointer"
              >
                Close
              </button>
              {pendingCloseNoticeId === stake.id && stake.status === 'Pending' && (
                <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-1.5 inline-block">
                  Posisi sedang berjalan — kartu tetap tampil sampai waktu selesai atau hasil ditentukan Admin.
                </p>
              )}
            </div>

            {/* Centered Countdown / Result Section */}
            <div className="text-center pb-6 border-b border-gray-200/80">
              {stake.status === 'Pending' && (
                <>
                  <div className="text-base sm:text-lg font-medium text-[#7A8691] mb-1.5">
                    Time Remaining
                  </div>
                  <div className="text-[30px] sm:text-[36px] font-bold text-[#C82333] tracking-tight tabular-nums leading-none">
                    {formatDHMS(remainingSec)}
                  </div>
                </>
              )}
              {stake.status === 'Win' && (
                <>
                  <div className="text-base sm:text-lg font-medium text-[#7A8691] mb-1.5">
                    Result
                  </div>
                  <div className="text-2xl sm:text-3xl font-bold text-[#00B87C] tracking-tight tabular-nums leading-tight">
                    You WIN {formatStakeRp(getWinPayout(stake.amount))} ({getWinPercentLabel(stake.amount)})
                  </div>
                </>
              )}
              {stake.status === 'Loss' && (
                <>
                  <div className="text-base sm:text-lg font-medium text-[#7A8691] mb-1.5">
                    Result
                  </div>
                  <div className="text-2xl sm:text-3xl font-bold text-[#C82333] tracking-tight tabular-nums leading-tight">
                    You LOSS {formatStakeRp(stake.amount)} (0%)
                  </div>
                </>
              )}
            </div>

            {/* Detail Rows (exact structure and labels from reference screenshot) */}
            <div className="text-sm sm:text-[15px]">
              <div className="flex items-center justify-between py-4 border-b border-gray-200/80 gap-3">
                <span className="text-[#7A8691]">Stake date :</span>
                <span className="text-[#3F4D59] text-right tabular-nums">
                  {formatStakeDate(stake.date)}
                </span>
              </div>

              <div className="flex items-center justify-between py-4 border-b border-gray-200/80 gap-3">
                <span className="text-[#7A8691]">Market :</span>
                <span className="text-[#3F4D59] text-right">{stake.market}</span>
              </div>

              <div className="flex items-center justify-between py-4 border-b border-gray-200/80 gap-3">
                <span className="text-[#7A8691]">Amount Stake :</span>
                <div className="flex items-center gap-2">
                  {tier && (
                    <span className="px-2 py-0.5 rounded bg-[#08B9ED]/15 text-[#08B9ED] text-[10px] font-bold uppercase">
                      PAKET {tier.paket}
                    </span>
                  )}
                  <span className="text-[#3F4D59] text-right tabular-nums">
                    {formatStakeRp(stake.amount)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between py-3.5 border-b border-gray-200/80 gap-3">
                <span className="text-[#7A8691]">Type :</span>
                <span
                  className={`px-4 py-1.5 rounded-md text-xs sm:text-[13px] font-bold uppercase text-white tracking-wide ${
                    stake.trx === 'BUY' ? 'bg-[#00B894]' : 'bg-[#E11D48]'
                  }`}
                >
                  {stake.trx} {stake.package.toUpperCase()}
                </span>
              </div>

              <div className="flex items-center justify-between py-4 border-b border-gray-200/80 gap-3">
                <span className="text-[#7A8691]">Date End :</span>
                <span className="text-[#3F4D59] text-right tabular-nums">
                  {formatStakeDate(getDateEndIso(stake))}
                </span>
              </div>

              <div className="flex items-center justify-between py-4 border-b border-gray-200/80 gap-3">
                <span className="text-[#7A8691]">Rate Stake :</span>
                <span className="text-[#3F4D59] text-right tabular-nums">
                  {formatMarketRate(stake.rateStake, stake.market)}
                </span>
              </div>

              <div className="flex items-center justify-between py-4 border-b border-gray-200/80 gap-3">
                <span className="text-[#7A8691]">Rate End :</span>
                <span className="text-[#3F4D59] text-right tabular-nums">
                  {stake.status === 'Pending' || !stake.rateEnd
                    ? '---'
                    : formatMarketRate(stake.rateEnd, stake.market)}
                </span>
              </div>

              <div className="flex items-center justify-between py-3.5 border-b border-gray-200/80 gap-3">
                <span className="text-[#7A8691]">Status :</span>
                {stake.status === 'Pending' && (
                  <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-md text-xs sm:text-[13px] font-bold uppercase bg-[#F6B024] text-white tracking-wide">
                    <DottedSpinnerIcon />
                    <span>PENDING</span>
                  </span>
                )}
                {stake.status === 'Win' && (
                  <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs sm:text-[13px] font-bold uppercase bg-[#00C99A] text-white tracking-wide">
                    <CheckCircleIcon className="w-4 h-4" />
                    <span>WIN</span>
                  </span>
                )}
                {stake.status === 'Loss' && (
                  <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs sm:text-[13px] font-bold uppercase bg-[#E11D48] text-white tracking-wide">
                    <XCircleIcon className="w-4 h-4" />
                    <span>LOSS</span>
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between pt-4 gap-3">
                <span className="text-[#7A8691]">Win/Lost :</span>
                {stake.status === 'Pending' && (
                  <span className="text-[#3F4D59] text-right">---</span>
                )}
                {stake.status === 'Win' && (
                  <span className="text-[#00B87C] font-bold text-right tabular-nums">
                    +{formatStakeRp(getWinPayout(stake.amount))} ({getWinPercentLabel(stake.amount)})
                  </span>
                )}
                {stake.status === 'Loss' && (
                  <span className="text-[#C82333] font-bold text-right tabular-nums">
                    -{formatStakeRp(stake.amount)} (0%)
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {/* 4. Riwayat Perdagangan Card */}
      <div className="bg-white rounded-md border border-gray-200/80 overflow-hidden shadow-sm">
        <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-gray-100">
          <h2 className="text-lg sm:text-xl font-bold text-[#45545C] mb-3">Riwayat Perdagangan</h2>
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5">
            {([
              { key: 'ALL', label: 'Semua' },
              { key: 'Pending', label: 'PENDING' },
              { key: 'Win', label: 'WIN' },
              { key: 'Loss', label: 'LOSS' },
            ] as Array<{ key: HistoryFilter; label: string }>).map((tab) => (
              <button
                key={tab.key}
                onClick={() => setHistoryFilter(tab.key)}
                className={`px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  historyFilter === tab.key
                    ? 'bg-[#E5E7EB] text-[#374151]'
                    : 'text-[#6B7280] hover:bg-gray-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[980px]">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-gray-200 text-[#6B7280] text-xs font-semibold">
                <th className="px-4 py-3.5 whitespace-nowrap">Stake ID</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Tanggal</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Market</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Type</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Amount</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Rate Stake</th>
                <th className="px-4 py-3.5 whitespace-nowrap">Rate End</th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap">Status</th>
                <th className="px-4 py-3.5 text-right whitespace-nowrap">Win/Lost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs text-[#45545C]">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-4 text-center text-[#89939D] text-sm">
                    {tradeHistory.length === 0
                      ? 'Belum ada riwayat transaksi perdagangan.'
                      : `Tidak ada riwayat perdagangan dengan status ${historyFilter.toUpperCase()}.`}
                  </td>
                </tr>
              ) : (
                filteredHistory.map((item) => (
                  <tr
                    key={item.id}
                    className={`hover:bg-slate-50 transition-colors ${
                      selectedStakeId === item.id || item.status === 'Pending' ? 'bg-[#08B9ED]/5' : ''
                    }`}
                  >
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <button
                        onClick={() => {
                          setSelectedStakeId(item.id);
                          window.setTimeout(() => {
                            stakeCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }, 50);
                        }}
                        className="text-[#08B9ED] hover:underline font-mono font-bold cursor-pointer"
                      >
                        {item.id}
                      </button>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-[#6B7280] tabular-nums">
                      {formatStakeDate(item.date)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap font-bold">{item.market}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase text-white ${
                          item.trx === 'BUY' ? 'bg-[#00B894]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {item.trx} {item.package.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap font-bold tabular-nums">
                      {formatStakeRp(item.amount)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap font-mono tabular-nums">
                      {formatMarketRate(item.rateStake, item.market)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap font-mono tabular-nums">
                      {item.status === 'Pending' || !item.rateEnd
                        ? '---'
                        : formatMarketRate(item.rateEnd, item.market)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-center">
                      {item.status === 'Win' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#00C99A] text-white">
                          WIN
                        </span>
                      )}
                      {item.status === 'Loss' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#E11D48] text-white">
                          LOSS
                        </span>
                      )}
                      {item.status === 'Pending' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#F6B024] text-white">
                          PENDING
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-bold tabular-nums">
                      {item.status === 'Win' && (
                        <span className="text-[#00B87C]">
                          +{formatStakeRp(getWinPayout(item.amount))} ({getWinPercentLabel(item.amount)})
                        </span>
                      )}
                      {item.status === 'Loss' && (
                        <span className="text-[#C82333]">-{formatStakeRp(item.amount)} (0%)</span>
                      )}
                      {item.status === 'Pending' && <span className="text-[#89939D]">---</span>}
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