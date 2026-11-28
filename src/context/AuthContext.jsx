import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase, generateSessionToken } from '../lib/supabase';
import { useToast } from './ToastContext';

const SESSION_TOKEN_KEY = 'edtech_active_session_token';
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { showToast } = useToast();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const signingOutRef = useRef(false);
  const profileChannelRef = useRef(null);

  const fetchProfile = useCallback(async (userId) => {
    if (!userId) {
      setProfile(null);
      return null;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, role, active_session_id, created_at')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.error('Failed to fetch profile:', error.message);
      return null;
    }
    setProfile(data);
    return data;
  }, []);

  /**
   * Generates a fresh sessionToken, stores it in localStorage,
   * and writes it to profiles.active_session_id to lock out other devices.
   */
  const bindDeviceSession = useCallback(async (userId) => {
    const sessionToken = generateSessionToken();
    localStorage.setItem(SESSION_TOKEN_KEY, sessionToken);

    const { error } = await supabase
      .from('profiles')
      .update({ active_session_id: sessionToken })
      .eq('id', userId);

    if (error) {
      console.error('Failed to bind device session:', error.message);
    }
    return sessionToken;
  }, []);

  const signOut = useCallback(
    async (toastMessage = null, toastType = 'info') => {
      if (signingOutRef.current) return;
      signingOutRef.current = true;
      try {
        localStorage.removeItem(SESSION_TOKEN_KEY);
        await supabase.auth.signOut();
        setUser(null);
        setProfile(null);
        if (toastMessage) {
          showToast(toastMessage, toastType, 6000);
        }
      } finally {
        signingOutRef.current = false;
      }
    },
    [showToast]
  );

  /**
   * Single-Device Session Lock verification.
   * Compares localStorage sessionToken against profiles.active_session_id.
   * Returns true if valid, false if invalidated and signed out.
   */
  const verifySessionLock = useCallback(
    async (explicitUserId = null) => {
      const targetUserId = explicitUserId || user?.id;
      if (!targetUserId) return false;

      const localToken = localStorage.getItem(SESSION_TOKEN_KEY);
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, phone, role, active_session_id')
        .eq('id', targetUserId)
        .maybeSingle();

      if (error || !data) return true; // Do not forcibly log out on transient network hiccup

      setProfile(data);

      // If no session has ever been registered in DB yet, bind current device
      if (!data.active_session_id) {
        const freshToken = await bindDeviceSession(targetUserId);
        setProfile((prev) => (prev ? { ...prev, active_session_id: freshToken } : prev));
        return true;
      }

      if (!localToken || data.active_session_id !== localToken) {
        await signOut(
          'Logged out because your account was signed in on another device.',
          'warning'
        );
        return false;
      }

      return true;
    },
    [user?.id, bindDeviceSession, signOut]
  );

  // Setup realtime subscription for profile changes (session lock)
  const setupProfileRealtime = useCallback((userId) => {
    if (!userId) return;

    // Clean up existing subscription
    if (profileChannelRef.current) {
      supabase.removeChannel(profileChannelRef.current);
    }

    const channel = supabase
      .channel(`profile_changes_${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${userId}`,
        },
        async (payload) => {
          console.log('Realtime profile change:', payload);
          
          // Update local profile state
          setProfile(payload.new);
          
          // Check session lock immediately on any profile update
          const localToken = localStorage.getItem(SESSION_TOKEN_KEY);
          if (!localToken || payload.new.active_session_id !== localToken) {
            // Session invalidated - sign out
            await signOut(
              'Logged out because your account was signed in on another device.',
              'warning'
            );
          }
        }
      )
      .subscribe();

    profileChannelRef.current = channel;
  }, [signOut]);

  useEffect(() => {
    let mounted = true;

    const initAuth = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!mounted) return;

      if (session?.user) {
        const loadedProfile = await fetchProfile(session.user.id);
        setUser(session.user);
        
        // Setup realtime for profile changes (session lock)
        setupProfileRealtime(session.user.id);
        
        // Verify session lock on initial load
        await verifySessionLock(session.user.id);
      } else {
        setUser(null);
        setProfile(null);
        setLoading(false);
      }
    };

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mounted) return;

      if (event === 'SIGNED_IN' && session?.user) {
        const loadedProfile = await fetchProfile(session.user.id);
        setUser(session.user);
        setupProfileRealtime(session.user.id);
        await verifySessionLock(session.user.id);
      } else if (event === 'SIGNED_OUT') {
        // Clean up realtime subscription
        if (profileChannelRef.current) {
          supabase.removeChannel(profileChannelRef.current);
        }
        localStorage.removeItem(SESSION_TOKEN_KEY);
        setUser(null);
        setProfile(null);
        setLoading(false);
      } else if (event === 'TOKEN_REFRESHED' && session?.user) {
        setUser(session.user);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
      if (profileChannelRef.current) {
        supabase.removeChannel(profileChannelRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchProfile, verifySessionLock, setupProfileRealtime]);

  const signIn = useCallback(
    async (credentials) => {
      // Support both signIn(email, password) and signIn({ email, password })
      const email = credentials?.email ?? credentials;
      const password = credentials?.password ?? arguments[1];
      
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) throw error;

      // Check email confirmation
      if (data.user && !data.user.email_confirmed_at) {
        await supabase.auth.signOut();
        return { user: null, profile: null, needsEmailConfirm: true };
      }

      // On successful sign-in, upsert profile + BIND DEVICE SESSION (atomic)
      if (data.user) {
        await supabase.from('profiles').upsert(
          {
            id: data.user.id,
            email: data.user.email,
            full_name: data.user.user_metadata?.full_name || '',
            phone: data.user.user_metadata?.phone || '',
            role: 'student',
          },
          { onConflict: 'id' }
        );

        // Bind device session BEFORE verifySessionLock - sets both localStorage & DB atomically
        await bindDeviceSession(data.user.id);

        const loadedProfile = await fetchProfile(data.user.id);
        setUser(data.user);
        setupProfileRealtime(data.user.id);
        // verifySessionLock will now find matching tokens (we just set them)
        await verifySessionLock(data.user.id);
        return { user: data.user, profile: loadedProfile, needsEmailConfirm: false };
      }

      return { user: data?.user ?? null, profile: null, needsEmailConfirm: true };
    },
    [fetchProfile, verifySessionLock, setupProfileRealtime, bindDeviceSession]
  );

  const signUp = useCallback(
    async (params) => {
      // Support both signUp({ email, password, fullName, phone }) and signUp(email, password, fullName, phone)
      const email = params?.email ?? params;
      const password = params?.password ?? arguments[1];
      const fullName = params?.fullName ?? arguments[2];
      const phone = params?.phone ?? arguments[3];
      
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName, phone },
        },
      });

      if (error) throw error;

      if (data.user && !data.session) {
        // Email confirmation required
        return { user: data.user, profile: null, needsEmailConfirm: true };
      }

      if (data.user && data.session) {
        // Auto-confirmed (email confirm disabled in Supabase)
        await supabase.from('profiles').upsert(
          {
            id: data.user.id,
            email: data.user.email,
            full_name: fullName,
            phone,
            role: 'student',
          },
          { onConflict: 'id' }
        );

        // Bind device session BEFORE verifySessionLock - sets both localStorage & DB atomically
        await bindDeviceSession(data.user.id);

        const loadedProfile = await fetchProfile(data.user.id);
        setUser(data.user);
        setupProfileRealtime(data.user.id);
        // verifySessionLock will now find matching tokens (we just set them)
        await verifySessionLock(data.user.id);
        return { user: data.user, profile: loadedProfile, needsEmailConfirm: false };
      }

      return { user: data?.user ?? null, profile: null, needsEmailConfirm: true };
    },
    [fetchProfile, verifySessionLock, setupProfileRealtime, bindDeviceSession]
  );

  const value = {
    user,
    profile,
    loading,
    isAdmin: profile?.role === 'admin',
    signIn,
    signUp,
    signOut,
    verifySessionLock,
    refreshProfile: () => (user?.id ? fetchProfile(user.id) : Promise.resolve(null)),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}