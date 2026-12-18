import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { fetchCompetitions } from '../services/competitionService';

const CompetitionContext = createContext(null);
const STORAGE_KEY = 'hq_selected_competition_id';

export function CompetitionProvider({ children }) {
  const [competitions, setCompetitions] = useState([]);
  const [competitionId, setCompetitionIdState] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const setCompetitionId = useCallback((id) => {
    setCompetitionIdState(id || '');
    try {
      if (id) localStorage.setItem(STORAGE_KEY, id);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const refreshCompetitions = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return [];
    }
    try {
      const list = await fetchCompetitions();
      setCompetitions(list);
      setCompetitionIdState((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        const chosen = list.find((c) => c.status === 'active')?.id || list[0]?.id || '';
        try {
          if (chosen) localStorage.setItem(STORAGE_KEY, chosen);
        } catch {
          // Ignore
        }
        return chosen;
      });
      setError('');
      return list;
    } catch (err) {
      setError(err.message);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshCompetitions();
    if (!isSupabaseConfigured || !supabase) return undefined;

    const channel = supabase
      .channel('admin-competitions-context')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'competitions' },
        (payload) => {
          if (payload?.eventType === 'UPDATE' && payload?.new) {
            setCompetitions((prev) => {
              if (!prev.some((c) => c.id === payload.new.id)) return prev;
              return prev.map((c) =>
                c.id === payload.new.id ? { ...c, ...payload.new } : c
              );
            });
          } else {
            refreshCompetitions();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [refreshCompetitions]);

  const activeCompetition = competitions.find((c) => c.id === competitionId) || null;

  return (
    <CompetitionContext.Provider
      value={{
        competitions,
        competitionId,
        setCompetitionId,
        activeCompetition,
        loading,
        error,
        refreshCompetitions,
      }}
    >
      {children}
    </CompetitionContext.Provider>
  );
}

export function useCompetition() {
  const ctx = useContext(CompetitionContext);
  if (!ctx) throw new Error('useCompetition must be used inside CompetitionProvider');
  return ctx;
}
