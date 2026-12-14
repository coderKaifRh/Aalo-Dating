import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Flame,
  Heart,
  Users,
  MessageCircle,
  Sparkles,
  User,
  Settings,
  Shield,
  Bell,
  LogOut,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { useAuth } from '@/app/providers/AuthProvider';
import { supabase } from '@/lib/supabase/client';
import { initSoundUnlock, playNotificationSound } from '@/services/notificationSound';
import { registerServiceWorker } from '@/services/pushService';
import type { NotificationItem } from '@/types/database';

const NAV_ITEMS = [
  { to: '/app/discover', label: 'Discover', icon: Flame },
  { to: '/app/likes', label: 'Likes', icon: Heart },
  { to: '/app/matches', label: 'Matches', icon: Users },
  { to: '/app/messages', label: 'Messages', icon: MessageCircle },
  { to: '/app/top-picks', label: 'Top Picks', icon: Sparkles },
  { to: '/app/profile', label: 'Profile', icon: User },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

export const AppShell: React.FC = () => {
  const { user, adminRole, signOut } = useAuth();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);

  useEffect(() => {
    const cleanupSound = initSoundUnlock();
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      void registerServiceWorker();
    }
    return cleanupSound;
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(15)
      .then(({ data }) => {
        if (data) setNotifications(data as NotificationItem[]);
      });

    const channel = supabase
      .channel(`notifs:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => {
          const item = payload.new as NotificationItem;
          setNotifications((prev) => [item, ...prev.slice(0, 14)]);
          playNotificationSound();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markAllRead = async () => {
    if (!user?.id || unreadCount === 0) return;
    await supabase.from('notifications').update({ is_read: true }).eq('user_id', user.id).eq('is_read', false);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-white border-r border-slate-100 z-30">
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-100">
          <BrandLogo size="sm" />
          <button
            type="button"
            onClick={() => {
              setShowNotifs((s) => !s);
              if (!showNotifs) void markAllRead();
            }}
            aria-label="Notifications"
            className="relative p-2 rounded-full hover:bg-slate-100 text-slate-600"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-[#FF4D78]" />
            )}
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold transition-colors ${
                  isActive
                    ? 'gradient-brand text-white shadow-md shadow-[#FF4D78]/20'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-[#202124]'
                }`
              }
            >
              <item.icon className="w-5 h-5" />
              <span>{item.label}</span>
            </NavLink>
          ))}

          {adminRole && (
            <NavLink
              to="/app/admin"
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#111827] text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-[#202124]'
                }`
              }
            >
              <Shield className="w-5 h-5" />
              <span>Moderation Admin</span>
            </NavLink>
          )}
        </nav>

        <div className="p-4 border-t border-slate-100">
          <button
            type="button"
            onClick={async () => {
              await signOut();
              navigate('/');
            }}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-600 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 h-14 bg-white border-b border-slate-100 px-4 flex items-center justify-between">
        <BrandLogo size="sm" />
        <div className="flex items-center gap-1">
          {adminRole && (
            <NavLink
              to="/app/admin"
              aria-label="Moderation Admin"
              title="Moderation Admin"
              className={({ isActive }) =>
                `p-2 rounded-full hover:bg-slate-100 ${isActive ? 'text-[#FF4D78]' : 'text-slate-600'}`
              }
            >
              <Shield className="w-5 h-5" />
            </NavLink>
          )}
          <button
            type="button"
            onClick={() => {
              setShowNotifs((s) => !s);
              if (!showNotifs) void markAllRead();
            }}
            aria-label="Notifications"
            className="relative p-2 rounded-full hover:bg-slate-100 text-slate-600"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-[#FF4D78]" />
            )}
          </button>
          <NavLink
            to="/app/settings"
            aria-label="Settings"
            className={({ isActive }) =>
              `p-2 rounded-full hover:bg-slate-100 ${isActive ? 'text-[#FF4D78]' : 'text-slate-600'}`
            }
          >
            <Settings className="w-5 h-5" />
          </NavLink>
          <button
            type="button"
            onClick={async () => {
              await signOut();
              navigate('/');
            }}
            aria-label="Sign Out"
            title="Sign Out"
            className="p-2 rounded-full hover:bg-rose-50 text-slate-600 hover:text-rose-600 transition-colors"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Notification Drawer */}
      {showNotifs && (
        <div className="fixed top-16 right-4 md:left-68 md:right-auto z-50 w-80 max-h-96 overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-100 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display font-bold text-sm">Notifications</h3>
            <button
              type="button"
              onClick={() => setShowNotifs(false)}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No notifications yet.</p>
          ) : (
            <ul className="space-y-2">
              {notifications.map((n) => (
                <li key={n.id} className="p-2.5 rounded-xl bg-slate-50 text-xs">
                  <p className="font-semibold text-[#202124]">{n.title}</p>
                  <p className="text-slate-600 mt-0.5">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-8">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 md:py-6">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-100 flex items-center justify-around min-h-16 px-1 pb-[env(safe-area-inset-bottom)]"
      >
        {NAV_ITEMS.slice(0, 5).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-xl text-[11px] font-medium ${
                isActive ? 'text-[#FF4D78]' : 'text-slate-500'
              }`
            }
          >
            <item.icon className="w-5 h-5" />
            <span>{item.label}</span>
          </NavLink>
        ))}
        <NavLink
          to="/app/profile"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-xl text-[11px] font-medium ${
              isActive ? 'text-[#FF4D78]' : 'text-slate-500'
            }`
          }
        >
          <User className="w-5 h-5" />
          <span>Profile</span>
        </NavLink>
      </nav>
    </div>
  );
};
