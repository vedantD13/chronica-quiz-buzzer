import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [adminProfile, setAdminProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  const loadAdminProfile = useCallback(async (authUser) => {
    if (!supabase || !authUser) {
      setAdminProfile(null);
      return { profile: null, error: null };
    }

    const { data, error } = await supabase
      .from('admins')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (error) {
      setAuthError(error.message);
      setAdminProfile(null);
      return { profile: null, error };
    }

    setAdminProfile(data);
    return { profile: data, error: null };
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return undefined;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(async ({ data: { session } }) => {
        if (!mounted) return;
        const currentUser = session?.user ?? null;
        setUser(currentUser);
        if (currentUser) {
          await loadAdminProfile(currentUser);
        }
      })
      .catch((err) => {
        if (mounted) setAuthError(err.message);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    // IMPORTANT: Keep onAuthStateChange synchronous (no awaited Supabase queries inside)
    // to avoid deadlocking @supabase/supabase-js's internal auth lock during signIn.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (!currentUser) {
        setAdminProfile(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadAdminProfile]);

  // Load admin profile whenever user changes (runs safely outside onAuthStateChange)
  useEffect(() => {
    if (!user || !isSupabaseConfigured || !supabase) return;
    let cancelled = false;

    (async () => {
      const { profile, error } = await loadAdminProfile(user);
      if (cancelled || profile || error) return;

      // Also bootstrap automatically if arriving right after email confirmation when admins is empty
      const { error: bootErr } = await supabase.rpc('admin_bootstrap_self', {
        p_full_name: user.user_metadata?.full_name || 'Chief Quizmaster',
      });
      if (!bootErr && !cancelled) {
        await loadAdminProfile(user);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, loadAdminProfile]);

  const bootstrapIfFirstAdmin = async (authUser, fullName) => {
    const { error: bootErr } = await supabase.rpc('admin_bootstrap_self', {
      p_full_name: fullName || authUser.user_metadata?.full_name || 'Chief Quizmaster',
    });
    if (bootErr) {
      throw bootErr;
    }
    return loadAdminProfile(authUser);
  };

  const signIn = async (email, password) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    setAuthError(null);

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;

    setUser(data.user);
    const { profile: existingProfile, error: profileErr } = await loadAdminProfile(data.user);
    if (profileErr) {
      throw new Error(profileErr.message);
    }
    let profile = existingProfile;

    if (!profile) {
      try {
        profile = await bootstrapIfFirstAdmin(data.user);
      } catch (bootErr) {
        await supabase.auth.signOut();
        setUser(null);
        setAdminProfile(null);
        throw new Error(
          bootErr?.message ||
            'This account is not authorized as an administrator. Contact the Super Admin.'
        );
      }
    }

    return profile;
  };

  const signUpFirstAdmin = async (email, password, fullName) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    setAuthError(null);

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: fullName.trim() },
      },
    });
    if (error) throw error;

    if (!data.session) {
      return { needsEmailConfirmation: true };
    }

    setUser(data.user);
    const { profile } = await bootstrapIfFirstAdmin(data.user, fullName.trim());
    return { needsEmailConfirmation: false, profile };
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setUser(null);
    setAdminProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        adminProfile,
        isAdmin: Boolean(user && adminProfile),
        loading,
        authError,
        signIn,
        signUpFirstAdmin,
        signOut,
        refreshAdminProfile: () => loadAdminProfile(user),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
