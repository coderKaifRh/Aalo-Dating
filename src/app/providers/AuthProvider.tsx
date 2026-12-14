import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import type { AdminRole, Profile } from '@/types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  adminRole: AdminRole | null;
  isEmailVerified: boolean;
  isLoading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [adminRole, setAdminRole] = useState<AdminRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadUserContext = useCallback(async (uid: string, authUser?: User | null) => {
    let { data: prof } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();

    // Auto-provision profile from signup metadata if email was just verified
    if (!prof && authUser?.user_metadata?.display_name && authUser?.user_metadata?.date_of_birth) {
      const m = authUser.user_metadata as Record<string, unknown>;
      const { data: created } = await supabase
        .from('profiles')
        .upsert({
          id: uid,
          display_name: m.display_name,
          date_of_birth: m.date_of_birth,
          gender: m.gender || 'woman',
          interested_in: Array.isArray(m.interested_in) ? m.interested_in : ['man'],
          country_code: m.country_code || 'BD',
          city: m.city || 'Dhaka',
          timezone: m.timezone || 'Asia/Dhaka',
          lat_fuzzy: m.lat_fuzzy ?? 23.81,
          lng_fuzzy: m.lng_fuzzy ?? 90.41,
        })
        .select()
        .maybeSingle();

      if (created) {
        prof = created;
        await Promise.all([
          supabase.from('user_preferences').upsert({
            user_id: uid,
            interested_in: Array.isArray(m.interested_in) ? m.interested_in : ['man'],
          }),
          supabase.from('user_privacy_settings').upsert({ user_id: uid }),
          supabase.from('discovery_locations').upsert({
            user_id: uid,
            mode: 'actual',
            city: m.city || 'Dhaka',
            country_code: m.country_code || 'BD',
            lat_fuzzy: m.lat_fuzzy ?? 23.81,
            lng_fuzzy: m.lng_fuzzy ?? 90.41,
          }),
          supabase.from('profile_verifications').upsert({
            user_id: uid,
            email_verified: Boolean(authUser.email_confirmed_at),
          }),
        ]);
      }
    }

    const { data: admin } = await supabase.from('admin_roles').select('role').eq('user_id', uid).maybeSingle();
    setProfile((prof as Profile | null) ?? null);
    setAdminRole((admin?.role as AdminRole | undefined) ?? null);

    // Update last_active_at silently at most once every 5 minutes to reduce DB write load
    if (prof) {
      const lastActiveMs = prof.last_active_at ? new Date(prof.last_active_at).getTime() : 0;
      if (Date.now() - lastActiveMs > 5 * 60 * 1000) {
        void supabase
          .from('profiles')
          .update({ last_active_at: new Date().toISOString() })
          .eq('id', uid);
      }
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user?.id) {
      await loadUserContext(user.id, user);
    }
  }, [user, loadUserContext]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) {
        loadUserContext(data.session.user.id, data.session.user).finally(() => {
          if (mounted) setIsLoading(false);
        });
      } else {
        setIsLoading(false);
      }
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        void loadUserContext(nextSession.user.id, nextSession.user);
      } else {
        setProfile(null);
        setAdminRole(null);
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadUserContext]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setAdminRole(null);
  }, []);

  const isEmailVerified = Boolean(user?.email_confirmed_at);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        adminRole,
        isEmailVerified,
        isLoading,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
