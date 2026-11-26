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

  useEffect(() => {
    let mounted = true;

    async function initAuth() {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!mounted) return;
        const currentUser = session?.user ?? null;
        setUser(currentUser);

        if (currentUser) {
          await fetchProfile(currentUser.id);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) {
        // Defer Supabase query outside the auth callback tick
        setTimeout(() => {
          fetchProfile(currentUser.id);
        }, 0);
      } else {
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchProfile]);

  // Lightweight re-verification when user returns to browser tab
  // Throttled: only runs if last check was > 5 min ago
  useEffect(() => {
    if (!user?.id) return;
    let lastCheck = 0;
    const handleFocus = () => {
      const now = Date.now();
      if (now - lastCheck > 300000) { // 5 min throttle
        lastCheck = now;
        verifySessionLock(user.id);
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [user?.id, verifySessionLock]);

  const signIn = useCallback(
    async ({ email, password }) => {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) throw error;

      if (data?.user) {
        await bindDeviceSession(data.user.id);
        const loadedProfile = await fetchProfile(data.user.id);
        setUser(data.user);
        return { user: data.user, profile: loadedProfile };
      }
      return { user: null, profile: null };
    },
    [bindDeviceSession, fetchProfile]
  );

  const signUp = useCallback(
    async ({ fullName, email, phone, password }) => {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = fullName.trim();
      const cleanPhone = phone.trim();

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: cleanName,
            phone: cleanPhone,
          },
        },
      });

      if (error) throw error;

      if (data?.user && data?.session) {
        // Ensure profile exists and bind initial device session token
        const sessionToken = generateSessionToken();
        localStorage.setItem(SESSION_TOKEN_KEY, sessionToken);

        await supabase.from('profiles').upsert(
          {
            id: data.user.id,
            full_name: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            role: 'student',
            active_session_id: sessionToken,
          },
          { onConflict: 'id' }
        );

        const loadedProfile = await fetchProfile(data.user.id);
        setUser(data.user);
        return { user: data.user, profile: loadedProfile, needsEmailConfirm: false };
      }

      return { user: data?.user ?? null, profile: null, needsEmailConfirm: true };
    },
    [fetchProfile]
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
