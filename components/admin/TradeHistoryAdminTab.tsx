import React, { useMemo, useState } from 'react';
import { TradeDirection, TradeHistoryItem, TradeStatus, User } from '../../types';
import * as tradeService from '../../services/tradeService';
import * as authService from '../../services/authService';
import { useAuth } from '../../context/AuthContext';
import { useTransactions } from '../../context/TransactionContext';
import {
  formatStakeRp,
  getWinPayout,
  getWinPercentLabel,
  getPosterTier,
  formatTradeNotificationMessage,
} from '../../services/tradeHelpers';
import Button from '../common/Button';
import {
  CheckCircleIcon,
  XCircleIcon,
  ClockIcon,
  PlusIcon,
  PencilSquareIcon,
  TrashIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
  ChartBarIcon,
  CheckIcon,
} from '@heroicons/react/24/outline';

interface TradeHistoryAdminTabProps {
  users: User[];
  tradeHistory: TradeHistoryItem[];
  isRefreshing: boolean;
  onRefresh: () => Promise<void>;
  onMessage: (msg: { type: 'success' | 'error'; text: string }) => void;
}

const MARKET_PRESETS = ['ETH/BTC', 'BTC/USDT', 'ETH/USDT', 'EUR/USD', 'GBP/USD', 'XAU/USD'];
const PACKAGE_PRESETS = ['10 Second', '1 Minute', '5 Minute', '15 Minute', '30 Minute', '1 Hour', '3 Hour', '1 Day'];

const toLocalDateTimeInput = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

interface TradeFormState {
  userId: string;
  market: string;
  trx: TradeDirection;
  package: string;
  amount: string;
  rateStake: string;
  rateEnd: string;
  status: TradeStatus;
  date: string;
}

const TradeHistoryAdminTab: React.FC<TradeHistoryAdminTabProps> = ({
  users,
  tradeHistory,
  isRefreshing,
  onRefresh,
  onMessage,
}) => {
  const { refreshUser } = useAuth();
  const { fetchTransactions } = useTransactions();
  const [statusFilter, setStatusFilter] = useState<'ALL' | TradeStatus>('ALL');
  const [userFilter, setUserFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Inline amount drafts keyed by trade id
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create / Edit Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState<TradeHistoryItem | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [formState, setFormState] = useState<TradeFormState>({
    userId: '',
    market: 'ETH/BTC',
    trx: 'BUY',
    package: '3 Jam',
    amount: '50000',
    rateStake: '0.03250',
    rateEnd: '0.03285',
    status: 'Win',
    date: toLocalDateTimeInput(new Date().toISOString()),
  });

  const getUser = (userId: string) => users.find(u => u.id === userId);

  const filteredTrades = useMemo(() => {
    let list = [...tradeHistory];
    if (statusFilter !== 'ALL') {
      list = list.filter(t => t.status === statusFilter);
    }
    if (userFilter !== 'ALL') {
      list = list.filter(t => t.userId === userFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(t => {
        const u = getUser(t.userId);
        return (
          t.id.toLowerCase().includes(q) ||
          t.market.toLowerCase().includes(q) ||
          t.trx.toLowerCase().includes(q) ||
          t.userId.toLowerCase().includes(q) ||
          (u?.fullName && u.fullName.toLowerCase().includes(q)) ||
          (u?.email && u.email.toLowerCase().includes(q))
        );
      });
    }
    return list;
  }, [tradeHistory, statusFilter, userFilter, searchQuery, users]);

  const stats = useMemo(() => {
    const winCount = tradeHistory.filter(t => t.status === 'Win').length;
    const lossCount = tradeHistory.filter(t => t.status === 'Loss').length;
    const pendingCount = tradeHistory.filter(t => t.status === 'Pending').length;
    return {
      total: tradeHistory.length,
      winCount,
      lossCount,
      pendingCount,
    };
  }, [tradeHistory]);

  const openCreateModal = () => {
    const defaultUser = userFilter !== 'ALL' ? userFilter : (users[0]?.id || '');
    setEditingTrade(null);
    setModalError(null);
    setFormState({
      userId: defaultUser,
      market: 'ETH/BTC',
      trx: 'BUY',
      package: '3 Jam',
      amount: '50000',
      rateStake: '0.03250',
      rateEnd: '0.03285',
      status: 'Win',
      date: toLocalDateTimeInput(new Date().toISOString()),
    });
    setIsModalOpen(true);
  };

  const openEditModal = (trade: TradeHistoryItem) => {
    setEditingTrade(trade);
    setModalError(null);
    setFormState({
      userId: trade.userId,
      market: trade.market,
      trx: trade.trx,
      package: trade.package,
      amount: String(trade.amount),
      rateStake: String(trade.rateStake),
      rateEnd: String(trade.rateEnd),
      status: trade.status,
      date: toLocalDateTimeInput(trade.date),
    });
    setIsModalOpen(true);
  };

  const syncBalanceAndNotification = async (
    oldTrade: TradeHistoryItem | null,
    updatedTrade: TradeHistoryItem
  ) => {
    const targetUsers = await authService.getAllUsers();
    const targetUser = targetUsers.find((u) => u.id === updatedTrade.userId);

    if (targetUser && oldTrade) {
      const oldPayout = oldTrade.status === 'Win' ? getWinPayout(oldTrade.amount) : 0;
      const newPayout = updatedTrade.status === 'Win' ? getWinPayout(updatedTrade.amount) : 0;
      const diff = newPayout - oldPayout;
      if (diff !== 0) {
        const nextBalance = Math.max(0, (Number(targetUser.balance) || 0) + diff);
        await authService.updateUserBalance(targetUser.id, nextBalance);
      }
    }

    await authService.replaceTradeNotification(
      updatedTrade.userId,
      updatedTrade.id,
      formatTradeNotificationMessage(updatedTrade)
    );

    await refreshUser();
    await fetchTransactions();
  };

  const handleQuickStatus = async (trade: TradeHistoryItem, newStatus: TradeStatus) => {
    if (trade.status === newStatus) return;
    setSavingId(trade.id);
    try {
      const { syncedToDb } = await tradeService.updateTradeHistory(trade.id, { status: newStatus });
      const updatedTrade: TradeHistoryItem = { ...trade, status: newStatus };
      await syncBalanceAndNotification(trade, updatedTrade);

      const payoutText =
        newStatus === 'Win'
          ? ` (Hasil: ${formatStakeRp(getWinPayout(trade.amount))})`
          : '';
      onMessage({
        type: 'success',
        text: `Status perdagangan #${trade.id} diubah menjadi ${newStatus.toUpperCase()}${payoutText}. Notifikasi lama diganti dengan notifikasi ${newStatus.toUpperCase()}${syncedToDb ? ' di database.' : ' (tersimpan lokal).'}`,
      });
      await onRefresh();
    } catch {
      onMessage({
        type: 'error',
        text: 'Gagal memperbarui status perdagangan.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleInlineAmountSave = async (trade: TradeHistoryItem) => {
    const raw = amountDrafts[trade.id];
    if (raw === undefined) return;
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric < 0) {
      onMessage({ type: 'error', text: 'Masukkan nominal Amount yang valid (angka >= 0).' });
      return;
    }
    setSavingId(trade.id);
    try {
      const { syncedToDb } = await tradeService.updateTradeHistory(trade.id, { amount: numeric });
      const updatedTrade: TradeHistoryItem = { ...trade, amount: numeric };
      await syncBalanceAndNotification(trade, updatedTrade);

      setAmountDrafts(prev => {
        const next = { ...prev };
        delete next[trade.id];
        return next;
      });
      onMessage({
        type: 'success',
        text: `Amount perdagangan #${trade.id} diperbarui menjadi ${formatStakeRp(numeric)} (Hasil Win: ${formatStakeRp(getWinPayout(numeric))}) & notifikasi disinkronkan${syncedToDb ? ' ke database.' : ' (tersimpan lokal).'}`,
      });
      await onRefresh();
    } catch {
      onMessage({
        type: 'error',
        text: 'Gagal memperbarui Amount perdagangan.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteTrade = async (trade: TradeHistoryItem) => {
    setSavingId(trade.id);
    try {
      await tradeService.deleteTradeHistory(trade.id);
      await authService.deleteTradeNotifications(trade.userId, trade.id);
      await refreshUser();
      await fetchTransactions();
      setConfirmDeleteId(null);
      onMessage({
        type: 'success',
        text: `Riwayat perdagangan #${trade.id} dan notifikasinya berhasil dihapus.`,
      });
      await onRefresh();
    } catch {
      onMessage({
        type: 'error',
        text: 'Gagal menghapus riwayat perdagangan.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!formState.userId) {
      setModalError('Pilih member terlebih dahulu.');
      return;
    }
    const parsedAmount = Number(formState.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setModalError('Nominal Amount harus berupa angka yang valid (>= 0).');
      return;
    }
    const parsedStake = Number(formState.rateStake) || 0;
    const parsedEnd = Number(formState.rateEnd) || 0;
    const isoDate = formState.date ? new Date(formState.date).toISOString() : new Date().toISOString();

    setModalLoading(true);
    try {
      if (editingTrade) {
        const updatedFields = {
          userId: formState.userId,
          market: formState.market.trim() || 'ETH/BTC',
          trx: formState.trx,
          package: formState.package.trim() || '10 Second',
          amount: parsedAmount,
          rateStake: parsedStake,
          rateEnd: parsedEnd,
          status: formState.status,
          date: isoDate,
        };
        const { syncedToDb } = await tradeService.updateTradeHistory(editingTrade.id, updatedFields);
        const updatedTrade: TradeHistoryItem = {
          ...editingTrade,
          ...updatedFields,
        };
        if (editingTrade.userId !== updatedTrade.userId) {
          await authService.deleteTradeNotifications(editingTrade.userId, editingTrade.id);
        }
        await syncBalanceAndNotification(editingTrade, updatedTrade);

        onMessage({
          type: 'success',
          text: `Riwayat perdagangan #${editingTrade.id} diperbarui (${formState.status}, ${formatStakeRp(parsedAmount)}) & notifikasi diperbarui${syncedToDb ? '.' : ' — tersimpan lokal.'}`,
        });
      } else {
        const { trade, syncedToDb } = await tradeService.createTradeHistory({
          userId: formState.userId,
          market: formState.market.trim() || 'ETH/BTC',
          trx: formState.trx,
          package: formState.package.trim() || '10 Second',
          amount: parsedAmount,
          rateStake: parsedStake,
          rateEnd: parsedEnd,
          status: formState.status,
          date: isoDate,
        });
        await syncBalanceAndNotification(null, trade);

        onMessage({
          type: 'success',
          text: `Riwayat perdagangan #${trade.id} ditambahkan (${formState.status}, ${formatStakeRp(parsedAmount)}) & notifikasi dikirim${syncedToDb ? '.' : ' — tersimpan lokal.'}`,
        });
      }
      setIsModalOpen(false);
      await onRefresh();
    } catch {
      setModalError('Terjadi kesalahan saat menyimpan riwayat perdagangan.');
    } finally {
      setModalLoading(false);
    }
  };

  return (
    <div className="p-6">
      {/* Stats Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-[#F8FAFC] border border-gray-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-[#89939D] text-xs font-semibold uppercase mb-1">
            <span>Total Riwayat Trade</span>
            <ChartBarIcon className="w-4 h-4 text-[#08B9ED]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#45545C] tabular-nums">{stats.total}</span>
            <span className="text-xs text-gray-500">transaksi tercatat</span>
          </div>
        </div>

        <div className="bg-[#F8FAFC] border border-gray-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-[#89939D] text-xs font-semibold uppercase mb-1">
            <span>Total Win</span>
            <CheckCircleIcon className="w-4 h-4 text-[#00C99A]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#009E78] tabular-nums">{stats.winCount}</span>
            <span className="text-xs text-gray-500">posisi menang</span>
          </div>
        </div>

        <div className="bg-[#F8FAFC] border border-gray-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-[#89939D] text-xs font-semibold uppercase mb-1">
            <span>Total Loss</span>
            <XCircleIcon className="w-4 h-4 text-[#F20D16]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#D10B12] tabular-nums">{stats.lossCount}</span>
            <span className="text-xs text-gray-500">posisi kalah</span>
          </div>
        </div>

        <div className="bg-[#F8FAFC] border border-gray-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-[#89939D] text-xs font-semibold uppercase mb-1">
            <span>Pending</span>
            <ClockIcon className="w-4 h-4 text-amber-500" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-amber-600 tabular-nums">{stats.pendingCount}</span>
            <span className="text-xs text-gray-500">perlu diatur</span>
          </div>
        </div>
      </div>

      {/* Filter & Action Toolbar */}
      <div className="bg-slate-50 border border-gray-200 rounded-xl p-4 mb-6">
        <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-4">
          {/* Status Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 xl:pb-0">
            <span className="text-xs text-[#89939D] font-bold uppercase mr-1 whitespace-nowrap">Status:</span>
            <button
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                statusFilter === 'ALL'
                  ? 'bg-[#08B9ED] text-white shadow-sm'
                  : 'bg-white text-[#45545C] border border-gray-200 hover:bg-gray-100'
              }`}
            >
              Semua ({stats.total})
            </button>
            <button
              onClick={() => setStatusFilter('Win')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                statusFilter === 'Win'
                  ? 'bg-[#00C99A] text-white shadow-sm'
                  : 'bg-white text-[#45545C] border border-gray-200 hover:bg-gray-100'
              }`}
            >
              Win ({stats.winCount})
            </button>
            <button
              onClick={() => setStatusFilter('Loss')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                statusFilter === 'Loss'
                  ? 'bg-[#F20D16] text-white shadow-sm'
                  : 'bg-white text-[#45545C] border border-gray-200 hover:bg-gray-100'
              }`}
            >
              Loss ({stats.lossCount})
            </button>
            <button
              onClick={() => setStatusFilter('Pending')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                statusFilter === 'Pending'
                  ? 'bg-amber-500 text-white shadow-sm'
                  : 'bg-white text-[#45545C] border border-gray-200 hover:bg-gray-100'
              }`}
            >
              Pending ({stats.pendingCount})
            </button>
          </div>

          {/* User Filter, Search, Add Button */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <select
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="bg-white border border-gray-300 text-[#45545C] text-xs font-semibold rounded-lg px-2.5 py-2 outline-none focus:border-[#08B9ED] cursor-pointer"
            >
              <option value="ALL">Semua Member</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>
                  {u.fullName} ({u.email})
                </option>
              ))}
            </select>

            <div className="relative w-full sm:w-56">
              <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                placeholder="Cari market, member, ID..."
                className="w-full bg-white border border-gray-300 rounded-lg pl-9 pr-3 py-2 text-xs text-[#45545C] outline-none focus:border-[#08B9ED]"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <Button variant="primary" size="sm" onClick={openCreateModal} className="whitespace-nowrap">
              <PlusIcon className="w-4 h-4 mr-1.5" />
              Tambah Riwayat
            </Button>
          </div>
        </div>
      </div>

      {/* Trade History Table */}
      <div className="overflow-x-auto border border-gray-200 rounded-xl shadow-sm">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-[#F8FAFC]">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#89939D] uppercase tracking-wider">
                Tanggal & ID
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#89939D] uppercase tracking-wider">
                Member
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#89939D] uppercase tracking-wider">
                Market / Trx / Paket
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[#89939D] uppercase tracking-wider">
                Amount (Rp)
              </th>
              <th className="px-4 py-3 text-center text-xs font-semibold text-[#89939D] uppercase tracking-wider">
                Rate Stake / End
              </th>
              <th className="px-4 py-3 text-center text-xs font-semibold text-[#89939D] uppercase tracking-wider">
                Status Saat Ini
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-[#89939D] uppercase tracking-wider">
                Atur Win / Loss & Aksi
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 bg-white">
            {filteredTrades.map((trade) => {
              const member = getUser(trade.userId);
              const draftVal = amountDrafts[trade.id];
              const isAmountDirty = draftVal !== undefined && Number(draftVal) !== trade.amount;
              const isBusy = isRefreshing || savingId === trade.id;

              return (
                <tr key={trade.id} className="hover:bg-slate-50 transition-colors">
                  {/* Tanggal & ID */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="text-xs font-bold text-[#45545C] font-mono">{trade.id}</div>
                    <div className="text-[11px] text-[#89939D]">
                      {new Date(trade.date).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}, {new Date(trade.date).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </td>

                  {/* Member */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="text-xs font-bold text-[#45545C]">{member?.fullName || 'Pengguna'}</div>
                    <div className="text-[11px] text-[#89939D]">{member?.email || trade.userId}</div>
                  </td>

                  {/* Market / Trx / Paket */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-[#45545C]">{trade.market}</span>
                      <span
                        className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded ${
                          trade.trx === 'BUY'
                            ? 'bg-[#00C99A]/15 text-[#009E78]'
                            : 'bg-[#F20D16]/15 text-[#D10B12]'
                        }`}
                      >
                        {trade.trx}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#89939D] mt-0.5">Paket: {trade.package}</div>
                  </td>

                  {/* Inline Editable Amount */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center bg-white border border-gray-300 rounded-lg overflow-hidden focus-within:border-[#08B9ED] focus-within:ring-1 focus-within:ring-[#08B9ED]/30">
                        <span className="px-2 py-1.5 text-[11px] font-semibold text-[#89939D] bg-gray-50 border-r border-gray-200">
                          Rp
                        </span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={draftVal !== undefined ? draftVal : String(trade.amount)}
                          onChange={(e) =>
                            setAmountDrafts(prev => ({ ...prev, [trade.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && isAmountDirty) {
                              e.preventDefault();
                              handleInlineAmountSave(trade);
                            }
                          }}
                          disabled={isBusy}
                          className="w-28 px-2 py-1.5 text-xs font-bold text-[#45545C] font-sans tabular-nums outline-none bg-white"
                          aria-label={`Amount untuk ${trade.id}`}
                        />
                      </div>
                      {isAmountDirty && (
                        <button
                          onClick={() => handleInlineAmountSave(trade)}
                          disabled={isBusy}
                          title="Simpan perubahan Amount"
                          className="p-1.5 rounded-lg bg-[#08B9ED] hover:bg-[#069CC7] text-white transition-colors cursor-pointer"
                        >
                          <CheckIcon className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="text-[10px] text-[#009E78] font-semibold mt-1 tabular-nums">
                      Win: {formatStakeRp(getWinPayout(draftVal !== undefined ? Number(draftVal) || 0 : trade.amount))}
                      {getPosterTier(draftVal !== undefined ? Number(draftVal) || 0 : trade.amount)
                        ? ` (${getPosterTier(draftVal !== undefined ? Number(draftVal) || 0 : trade.amount)!.paket})`
                        : ` (${getWinPercentLabel(draftVal !== undefined ? Number(draftVal) || 0 : trade.amount)})`}
                    </div>
                  </td>

                  {/* Rates */}
                  <td className="px-4 py-3.5 whitespace-nowrap text-center text-[11px] tabular-nums">
                    <div className="text-[#45545C] font-medium">{trade.rateStake.toFixed(5)}</div>
                    <div className="text-[#89939D]">{trade.rateEnd.toFixed(5)}</div>
                  </td>

                  {/* Status Badge */}
                  <td className="px-4 py-3.5 whitespace-nowrap text-center">
                    {trade.status === 'Win' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-[#00C99A]/15 text-[#009E78] border border-[#00C99A]/30">
                        <CheckCircleIcon className="w-3.5 h-3.5 text-[#00C99A]" />
                        Win
                      </span>
                    )}
                    {trade.status === 'Loss' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-[#F20D16]/10 text-[#D10B12] border border-[#F20D16]/30">
                        <XCircleIcon className="w-3.5 h-3.5 text-[#F20D16]" />
                        Loss
                      </span>
                    )}
                    {trade.status === 'Pending' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-300">
                        <ClockIcon className="w-3.5 h-3.5 text-amber-600" />
                        Pending
                      </span>
                    )}
                  </td>

                  {/* Quick Actions */}
                  <td className="px-4 py-3.5 whitespace-nowrap text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => handleQuickStatus(trade, 'Win')}
                        disabled={trade.status === 'Win' || isBusy}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          trade.status === 'Win'
                            ? 'bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed'
                            : 'bg-[#00C99A] hover:bg-[#00B087] text-white shadow-sm'
                        }`}
                        title="Atur status menjadi Win"
                      >
                        Win
                      </button>
                      <button
                        onClick={() => handleQuickStatus(trade, 'Loss')}
                        disabled={trade.status === 'Loss' || isBusy}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          trade.status === 'Loss'
                            ? 'bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed'
                            : 'bg-[#F20D16] hover:bg-[#D10B12] text-white shadow-sm'
                        }`}
                        title="Atur status menjadi Loss"
                      >
                        Loss
                      </button>
                      <button
                        onClick={() => handleQuickStatus(trade, 'Pending')}
                        disabled={trade.status === 'Pending' || isBusy}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          trade.status === 'Pending'
                            ? 'bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed'
                            : 'bg-amber-500 hover:bg-amber-600 text-white shadow-sm'
                        }`}
                        title="Atur status menjadi Pending"
                      >
                        Pending
                      </button>

                      <button
                        onClick={() => openEditModal(trade)}
                        disabled={isBusy}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#45545C] transition-colors cursor-pointer"
                        title="Edit detail perdagangan"
                      >
                        <PencilSquareIcon className="w-4 h-4" />
                      </button>

                      {confirmDeleteId === trade.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleDeleteTrade(trade)}
                            disabled={isBusy}
                            className="px-2 py-1 rounded bg-[#F20D16] text-white text-[10px] font-bold hover:bg-[#D10B12] cursor-pointer"
                          >
                            Ya
                          </button>
                          <button
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded bg-gray-200 text-[#45545C] text-[10px] font-bold hover:bg-gray-300 cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmDeleteId(trade.id)}
                          disabled={isBusy}
                          className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-[#F20D16] transition-colors cursor-pointer"
                          title="Hapus riwayat perdagangan"
                        >
                          <TrashIcon className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}

            {filteredTrades.length === 0 && (
              <tr>
                <td colSpan={7} className="px-6 py-12 text-center">
                  <p className="text-sm text-[#89939D] mb-3">
                    {tradeHistory.length === 0
                      ? 'Belum ada riwayat perdagangan user. Tambahkan riwayat baru atau tunggu user melakukan trade.'
                      : 'Tidak ada riwayat perdagangan yang sesuai dengan filter.'}
                  </p>
                  {tradeHistory.length === 0 && (
                    <Button variant="primary" size="sm" onClick={openCreateModal}>
                      <PlusIcon className="w-4 h-4 mr-1.5" />
                      Tambah Riwayat Perdagangan Pertama
                    </Button>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden font-sans">
            <div className="bg-[#F8FAFC] p-4 border-b border-gray-200 flex justify-between items-center">
              <h3 className="text-[#45545C] text-lg font-bold flex items-center gap-2">
                <ChartBarIcon className="w-5 h-5 text-[#08B9ED]" />
                <span>{editingTrade ? `Edit Perdagangan #${editingTrade.id}` : 'Tambah Riwayat Perdagangan User'}</span>
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <XMarkIcon className="w-6 h-6" />
              </button>
            </div>

            <form onSubmit={handleModalSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {modalError && (
                <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm border border-red-200">
                  {modalError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                  Pilih Member
                </label>
                <select
                  value={formState.userId}
                  onChange={(e) => setFormState({ ...formState, userId: e.target.value })}
                  className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2.5 text-sm text-[#45545C] outline-none focus:border-[#08B9ED]"
                  required
                >
                  <option value="">-- Pilih Member --</option>
                  {users.map(u => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                    Market
                  </label>
                  <input
                    type="text"
                    list="market-presets"
                    value={formState.market}
                    onChange={(e) => setFormState({ ...formState, market: e.target.value })}
                    className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2.5 text-sm text-[#45545C] outline-none focus:border-[#08B9ED]"
                    placeholder="ETH/BTC"
                    required
                  />
                  <datalist id="market-presets">
                    {MARKET_PRESETS.map(m => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                    Paket / Durasi
                  </label>
                  <input
                    type="text"
                    list="package-presets"
                    value={formState.package}
                    onChange={(e) => setFormState({ ...formState, package: e.target.value })}
                    className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2.5 text-sm text-[#45545C] outline-none focus:border-[#08B9ED]"
                    placeholder="3 Jam"
                    required
                  />
                  <datalist id="package-presets">
                    {PACKAGE_PRESETS.map(p => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                    Arah Transaksi (Trx)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['BUY', 'SELL'] as TradeDirection[]).map(dir => (
                      <button
                        type="button"
                        key={dir}
                        onClick={() => setFormState({ ...formState, trx: dir })}
                        className={`py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                          formState.trx === dir
                            ? dir === 'BUY'
                              ? 'bg-[#00C99A] text-white border-[#00C99A]'
                              : 'bg-[#F20D16] text-white border-[#F20D16]'
                            : 'bg-white text-[#45545C] border-gray-300 hover:bg-gray-50'
                        }`}
                      >
                        {dir}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                    Amount / Jumlah (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={formState.amount}
                    onChange={(e) => setFormState({ ...formState, amount: e.target.value })}
                    className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2.5 text-sm font-bold text-[#45545C] tabular-nums outline-none focus:border-[#08B9ED]"
                    placeholder="50000"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                  Hasil / Status (Win / Loss / Pending)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Win', 'Loss', 'Pending'] as TradeStatus[]).map(st => (
                    <button
                      type="button"
                      key={st}
                      onClick={() => setFormState({ ...formState, status: st })}
                      className={`py-2.5 rounded-lg text-xs font-bold border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        formState.status === st
                          ? st === 'Win'
                            ? 'bg-[#00C99A] text-white border-[#00C99A] shadow-sm'
                            : st === 'Loss'
                            ? 'bg-[#F20D16] text-white border-[#F20D16] shadow-sm'
                            : 'bg-amber-500 text-white border-amber-500 shadow-sm'
                          : 'bg-white text-[#45545C] border-gray-300 hover:bg-gray-50'
                      }`}
                    >
                      {st === 'Win' && <CheckCircleIcon className="w-4 h-4" />}
                      {st === 'Loss' && <XCircleIcon className="w-4 h-4" />}
                      {st === 'Pending' && <ClockIcon className="w-4 h-4" />}
                      <span>{st}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                    Rate Stake
                  </label>
                  <input
                    type="number"
                    step="0.00001"
                    value={formState.rateStake}
                    onChange={(e) => setFormState({ ...formState, rateStake: e.target.value })}
                    className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-[#45545C] tabular-nums outline-none focus:border-[#08B9ED]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                    Rate End
                  </label>
                  <input
                    type="number"
                    step="0.00001"
                    value={formState.rateEnd}
                    onChange={(e) => setFormState({ ...formState, rateEnd: e.target.value })}
                    className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-[#45545C] tabular-nums outline-none focus:border-[#08B9ED]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#89939D] mb-1.5">
                  Tanggal & Waktu
                </label>
                <input
                  type="datetime-local"
                  value={formState.date}
                  onChange={(e) => setFormState({ ...formState, date: e.target.value })}
                  className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-[#45545C] outline-none focus:border-[#08B9ED]"
                />
              </div>

              <div className="flex space-x-3 pt-4 border-t border-gray-200">
                <Button
                  type="button"
                  variant="ghost"
                  fullWidth
                  onClick={() => setIsModalOpen(false)}
                  disabled={modalLoading}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  isLoading={modalLoading}
                  disabled={modalLoading}
                >
                  {editingTrade ? 'Simpan Perubahan' : 'Tambahkan Riwayat'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TradeHistoryAdminTab;
