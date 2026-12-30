import React, { useCallback, useEffect, useState } from 'react';
import { NotificationItem, User } from '../../types';
import * as authService from '../../services/authService';
import Button from '../common/Button';
import {
  BellIcon,
  TrashIcon,
  XMarkIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';

interface UserNotificationsModalProps {
  targetUser: User;
  onClose: () => void;
  onMessage: (msg: { type: 'success' | 'error'; text: string }) => void;
  onChanged: () => Promise<void>;
}

const UserNotificationsModal: React.FC<UserNotificationsModalProps> = ({
  targetUser,
  onClose,
  onMessage,
  onChanged,
}) => {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const data = await authService.getUserNotifications(targetUser.id);
      setItems(data);
    } catch {
      onMessage({ type: 'error', text: 'Gagal memuat notifikasi user.' });
    } finally {
      setLoading(false);
    }
  }, [targetUser.id, onMessage]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleDeleteOne = async (notif: NotificationItem) => {
    setBusyId(notif.id);
    try {
      const res = await authService.deleteUserNotification(targetUser.id, notif.id);
      setItems((prev) => prev.filter((n) => n.id !== notif.id));
      await onChanged();
      if (res.dbError) {
        onMessage({
          type: 'error',
          text: `Notifikasi terhapus lokal, gagal di Supabase: ${res.dbError}`,
        });
      } else {
        onMessage({
          type: 'success',
          text: `1 notifikasi milik ${targetUser.fullName} berhasil dihapus.`,
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAll = async () => {
    setClearingAll(true);
    try {
      const res = await authService.clearUserNotifications(targetUser.id);
      setItems([]);
      setConfirmClearAll(false);
      await onChanged();
      if (res.dbError) {
        onMessage({
          type: 'error',
          text: `Notifikasi dibersihkan lokal, gagal di Supabase: ${res.dbError}`,
        });
      } else {
        onMessage({
          type: 'success',
          text: `Semua notifikasi milik ${targetUser.fullName} berhasil dibersihkan.`,
        });
      }
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-white border border-gray-200 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden font-sans flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="bg-[#F8FAFC] p-4 border-b border-gray-200 flex items-center justify-between">
          <div className="min-w-0">
            <h3 className="text-[#45545C] text-base sm:text-lg font-bold flex items-center gap-2">
              <BellIcon className="w-5 h-5 text-[#08B9ED] shrink-0" />
              <span>Kelola Notifikasi User</span>
            </h3>
            <p className="text-xs text-[#89939D] truncate mt-0.5">
              {targetUser.fullName} ({targetUser.email})
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
            aria-label="Tutup modal notifikasi"
          >
            <XMarkIcon className="w-6 h-6" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="px-4 py-3 border-b border-gray-100 bg-white flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#89939D]">
            Total: <span className="text-[#45545C] font-bold">{items.length}</span> notifikasi
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={loadNotifications}
              disabled={loading || clearingAll}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#45545C] bg-slate-50 border border-gray-200 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <ArrowPathIcon className={`w-3.5 h-3.5 text-[#08B9ED] ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            {items.length > 0 && !confirmClearAll && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => setConfirmClearAll(true)}
                disabled={clearingAll}
              >
                <TrashIcon className="w-3.5 h-3.5 mr-1.5" />
                Bersihkan Semua
              </Button>
            )}

            {confirmClearAll && (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={handleClearAll}
                  isLoading={clearingAll}
                  disabled={clearingAll}
                >
                  Ya, Hapus Semua
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClearAll(false)}
                  disabled={clearingAll}
                >
                  Batal
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* List */}
        <div className="p-4 overflow-y-auto flex-1 space-y-2.5 bg-[#FAFAFA]">
          {loading ? (
            <div className="py-12 text-center text-sm text-[#89939D]">Memuat notifikasi...</div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center">
              <BellIcon className="w-10 h-10 text-gray-300 mx-auto mb-2" />
              <p className="text-sm text-[#89939D]">Tidak ada notifikasi untuk user ini.</p>
            </div>
          ) : (
            items.map((notif) => (
              <div
                key={notif.id}
                className="bg-white border border-gray-200 rounded-xl p-3.5 flex items-start justify-between gap-3 shadow-xs hover:border-[#08B9ED]/40 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm text-[#45545C] leading-relaxed break-words">
                    {notif.message}
                  </p>
                  <div className="flex items-center gap-2 mt-1.5 text-[10px] text-[#89939D]">
                    <span className="font-mono tabular-nums">
                      {new Date(notif.date).toLocaleString('id-ID')}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-bold uppercase ${
                        notif.read
                          ? 'bg-gray-100 text-gray-500'
                          : 'bg-[#08B9ED]/15 text-[#08B9ED]'
                      }`}
                    >
                      {notif.read ? 'Dibaca' : 'Baru'}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteOne(notif)}
                  disabled={busyId === notif.id || clearingAll}
                  className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-[#F20D16] transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
                  title="Hapus notifikasi ini"
                  aria-label="Hapus notifikasi"
                >
                  <TrashIcon className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-gray-200 bg-white flex justify-end">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Tutup
          </Button>
        </div>
      </div>
    </div>
  );
};

export default UserNotificationsModal;
