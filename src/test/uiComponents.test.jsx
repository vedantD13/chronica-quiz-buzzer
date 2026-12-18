import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { HomePage } from '../pages/HomePage';
import { TeamBuzzerPage } from '../pages/TeamBuzzerPage';
import { ProtectedAdminRoute } from '../components/auth/ProtectedAdminRoute';
import { QrJoinModal } from '../components/ui/QrJoinModal';
import { EmptyState, OfflineNotice } from '../components/ui/EmptyState';
import { SkeletonRows } from '../components/ui/Skeleton';

// Mock AuthContext for route protection verification
const mockAuthState = {
  isAdmin: false,
  loading: false,
  user: null,
  adminProfile: null,
};

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

// Mock competitionService so UI tests work deterministically without live Supabase credentials
const mockTeamLogin = vi.fn();
const mockTeamGetState = vi.fn();
const mockSubmitBuzz = vi.fn();
const mockResolveJoinCode = vi.fn();
const mockRotateJoinCode = vi.fn();

vi.mock('../services/competitionService', () => ({
  fetchActiveOrLatestCompetition: vi.fn().mockResolvedValue({
    id: 'c1',
    title: 'Heritage Cup',
    join_code: 'HERITAGE8',
    status: 'active',
    buzzer_state: 'waiting',
    question_timer_seconds: 30,
    rules_text: '1. Only one phone per team.\n2. Respect the Quizmaster ruling.',
  }),
  fetchRounds: vi.fn().mockResolvedValue([
    {
      id: 'r1',
      round_number: 1,
      title: 'Classical Era',
      default_points: 15,
      negative_points: 5,
      bonus_points: 5,
      time_limit_seconds: 30,
    },
  ]),
  fetchPublicTeams: vi.fn().mockResolvedValue([
    { id: 't1', name: 'Athena', institution: 'Academy' },
    { id: 't2', name: 'Sparta', institution: 'College' },
  ]),
  fetchScores: vi.fn().mockResolvedValue([
    { competition_id: 'c1', round_id: 'r1', team_id: 't1', points: 25, bonus_points: 0, penalty_points: 0, total_points: 25 },
    { competition_id: 'c1', round_id: 'r1', team_id: 't2', points: 10, bonus_points: 0, penalty_points: 0, total_points: 10 },
  ]),
  teamLoginWithPin: (...args) => mockTeamLogin(...args),
  teamGetState: (...args) => mockTeamGetState(...args),
  teamLogout: vi.fn().mockResolvedValue({ ok: true }),
  submitTeamBuzz: (...args) => mockSubmitBuzz(...args),
  resolveJoinCode: (...args) => mockResolveJoinCode(...args),
  rotateJoinCode: (...args) => mockRotateJoinCode(...args),
  getRoomBroadcastTopic: (compId) => `live-room-${compId}`,
}));

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    channel: () => ({
      on: function on() {
        return this;
      },
      subscribe: () => ({}),
    }),
    removeChannel: () => {},
  },
}));

describe('UI Routing, Admin Protection & Team Buzzer States', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    mockAuthState.isAdmin = false;
    mockAuthState.loading = false;
  });

  it('renders Chronica Portal with active competition, buzzer, and scoreboard navigation', async () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );
    expect(screen.getByText(/History Quiz Competition/i)).toBeInTheDocument();
    expect(screen.getByText(/Enter Team Buzzer/i)).toBeInTheDocument();
    expect(screen.getByText(/Live Scoreboard/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Heritage Cup')).toBeInTheDocument();
    });
  });

  it('blocks unauthenticated users from Admin routes and redirects to /admin/login', () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route
            path="/admin"
            element={
              <ProtectedAdminRoute>
                <div>Secret Admin Panel</div>
              </ProtectedAdminRoute>
            }
          />
          <Route path="/admin/login" element={<div>Admin Login Screen</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText('Secret Admin Panel')).not.toBeInTheDocument();
    expect(screen.getByText('Admin Login Screen')).toBeInTheDocument();
  });

  it('allows Team login, displays active buzzer, and handles winning buzz state', async () => {
    mockTeamLogin.mockResolvedValue({
      success: true,
      session_token: 'session-abc',
      team: { id: 't1', name: 'Athena' },
    });
    mockTeamGetState.mockResolvedValue({
      valid: true,
      team: { id: 't1', name: 'Athena', institution: 'Academy', total_score: 10 },
      competition: {
        id: 'c1',
        title: 'Heritage Cup',
        status: 'active',
        buzzer_state: 'open',
        buzz_epoch: 1,
        winning_team_id: null,
        winning_team_name: null,
        question_timer_seconds: 30,
        question_started_at: new Date().toISOString(),
      },
      round: { id: 'r1', round_number: 1, title: 'Classical Era' },
      question: {
        id: 'q1',
        question_number: 1,
        prompt: 'Who authored The Histories?',
        historical_era: 'Ancient Greece',
        points: 10,
      },
    });
    mockSubmitBuzz.mockResolvedValue({
      outcome: 'won',
      winning_team_id: 't1',
      winning_team_name: 'Athena',
      response_ms: 142,
      buzz_epoch: 1,
    });

    render(
      <MemoryRouter>
        <TeamBuzzerPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText(/Enter exact registered team name/i), {
      target: { value: 'Athena' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect Team Buzzer/i }));

    await waitFor(() => {
      expect(screen.getByText('BUZZ IN!')).toBeInTheDocument();
    });

    // Simulate server updating state after win
    mockTeamGetState.mockResolvedValue({
      valid: true,
      team: { id: 't1', name: 'Athena', institution: 'Academy', total_score: 10 },
      competition: {
        id: 'c1',
        title: 'Heritage Cup',
        status: 'active',
        buzzer_state: 'locked',
        buzz_epoch: 1,
        winning_team_id: 't1',
        winning_team_name: 'Athena',
        question_timer_seconds: 30,
        question_started_at: new Date().toISOString(),
      },
      round: { id: 'r1', round_number: 1, title: 'Classical Era' },
      question: {
        id: 'q1',
        question_number: 1,
        prompt: 'Who authored The Histories?',
        historical_era: 'Ancient Greece',
        points: 10,
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /BUZZ IN!/i }));

    await waitFor(() => {
      expect(screen.getByText('YOU BUZZED FIRST!')).toBeInTheDocument();
    });
  });

  it('displays official competition rules and round scoring table to players', async () => {
    render(
      <MemoryRouter>
        <TeamBuzzerPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Rules/i }));

    await waitFor(() => {
      expect(screen.getByText('Official Competition Rules')).toBeInTheDocument();
      expect(screen.getByText('Only one phone per team.')).toBeInTheDocument();
      expect(screen.getByText(/Round I:/)).toBeInTheDocument();
    });
  });

  it('renders archival EmptyState SVG, OfflineNotice, and SkeletonRows cleanly', () => {
    const onRetry = vi.fn();
    render(
      <div>
        <EmptyState variant="crest" title="Empty Crest" description="Nothing added yet." />
        <OfflineNotice onRetry={onRetry} />
        <SkeletonRows rows={2} />
      </div>
    );

    expect(screen.getByText('Empty Crest')).toBeInTheDocument();
    expect(screen.getByText('No Internet Connection')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry Connection/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('isolates team session and fingerprint per tab via sessionStorage rather than localStorage', async () => {
    const { saveTeamSession, loadTeamSession, clearTeamSession, getDeviceFingerprint } =
      await import('../lib/device');

    const fp = getDeviceFingerprint();
    expect(fp.startsWith('tab-')).toBe(true);

    saveTeamSession({ sessionToken: 'tok-tab-1', teamId: 't1', teamName: 'Athena' });
    expect(localStorage.getItem('hq_team_session_v1')).toBeNull();
    expect(loadTeamSession()?.sessionToken).toBe('tok-tab-1');

    clearTeamSession();
    expect(loadTeamSession()).toBeNull();
  });

  it('safely unlocks audio context without throwing in headless environments', async () => {
    const { unlockAudio } = await import('../lib/audio');
    expect(() => unlockAudio()).not.toThrow();
  });

  it('generates unique join URL & code per competition and rotates QR code on demand', async () => {
    mockRotateJoinCode.mockResolvedValue({ ok: true, join_code: 'NEWCODE9' });
    const onRotated = vi.fn();

    render(
      <QrJoinModal
        open
        onClose={() => {}}
        competition={{ id: 'c1', title: 'Heritage Cup', join_code: 'INITCODE1' }}
        canRotate
        onCodeRotated={onRotated}
      />
    );

    expect(screen.getByText('INITCODE1')).toBeInTheDocument();
    expect(screen.getByText(/\/buzz\?code=INITCODE1/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /New QR & Code/i }));

    await waitFor(() => {
      expect(mockRotateJoinCode).toHaveBeenCalledWith('c1');
      expect(screen.getByText('NEWCODE9')).toBeInTheDocument();
      expect(screen.getByText(/\/buzz\?code=NEWCODE9/)).toBeInTheDocument();
      expect(onRotated).toHaveBeenCalledWith('NEWCODE9');
    });
  });

  it('resolves ?code= from QR URL, sends joinCode on login, and prevents duplicate rapid buzzes', async () => {
    mockResolveJoinCode.mockResolvedValue({
      valid: true,
      competition: { id: 'c1', title: 'Heritage Cup', join_code: 'QR7X9K2M', status: 'active' },
    });
    mockTeamLogin.mockResolvedValue({
      success: true,
      session_token: 'session-qr',
      team: { id: 't1', name: 'Athena' },
    });
    mockTeamGetState.mockResolvedValue({
      valid: true,
      team: { id: 't1', name: 'Athena', institution: 'Academy', total_score: 0 },
      competition: {
        id: 'c1',
        title: 'Heritage Cup',
        join_code: 'QR7X9K2M',
        status: 'active',
        buzzer_state: 'open',
        buzz_epoch: 1,
        winning_team_id: null,
        winning_team_name: null,
        question_timer_seconds: 30,
        question_started_at: new Date().toISOString(),
      },
      round: { id: 'r1', round_number: 1, title: 'Classical Era' },
      question: {
        id: 'q1',
        question_number: 1,
        prompt: 'Who authored The Histories?',
        points: 10,
      },
    });
    mockSubmitBuzz.mockResolvedValue({
      outcome: 'won',
      winning_team_id: 't1',
      winning_team_name: 'Athena',
      response_ms: 88,
      buzz_epoch: 1,
    });

    render(
      <MemoryRouter initialEntries={['/buzz?code=QR7X9K2M']}>
        <TeamBuzzerPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/QR Verified:/i)).toBeInTheDocument();
      expect(screen.getByText('QR7X9K2M')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/Enter exact registered team name/i), {
      target: { value: 'Athena' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect Team Buzzer/i }));

    await waitFor(() => {
      expect(mockTeamLogin).toHaveBeenCalledWith(
        expect.objectContaining({ teamName: 'Athena', pinCode: '123456', joinCode: 'QR7X9K2M' })
      );
      expect(screen.getByText('BUZZ IN!')).toBeInTheDocument();
    });

    const buzzBtn = screen.getByRole('button', { name: /BUZZ IN!/i });
    fireEvent.pointerDown(buzzBtn, { button: 0, pointerType: 'touch' });
    fireEvent.click(buzzBtn);

    await waitFor(() => {
      expect(mockSubmitBuzz).toHaveBeenCalledTimes(1);
      expect(screen.getByText('YOU BUZZED FIRST!')).toBeInTheDocument();
    });
  });

  it('opens in-buzzer Live Standings drawer and confirms before disconnecting team device', async () => {
    mockTeamLogin.mockResolvedValue({
      success: true,
      session_token: 'session-nav',
      team: { id: 't1', name: 'Athena' },
    });
    mockTeamGetState.mockResolvedValue({
      valid: true,
      team: { id: 't1', name: 'Athena', institution: 'Academy', total_score: 25 },
      competition: {
        id: 'c1',
        title: 'Heritage Cup',
        status: 'active',
        buzzer_state: 'waiting',
        buzz_epoch: 1,
        winning_team_id: null,
        question_timer_seconds: 30,
      },
      round: null,
      question: null,
    });

    render(
      <MemoryRouter>
        <TeamBuzzerPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText(/Enter exact registered team name/i), {
      target: { value: 'Athena' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect Team Buzzer/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /View live standings/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /View live standings/i }));
    await waitFor(() => {
      expect(screen.getByText('Live Standings')).toBeInTheDocument();
      expect(screen.getByText('You')).toBeInTheDocument();
      expect(screen.getByText('Sparta')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Close modal/i }));

    fireEvent.click(screen.getByRole('button', { name: /Disconnect team device/i }));
    expect(screen.getByText('Disconnect Team Device')).toBeInTheDocument();
    expect(screen.queryByText('Team Buzzer Login')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => {
      expect(screen.getByText('Team Buzzer Login')).toBeInTheDocument();
    });
  });
});
