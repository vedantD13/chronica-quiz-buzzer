import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { LockKey, Envelope, UserPlus, ArrowLeft } from '@phosphor-icons/react';
import { BrandMark } from '../../components/ui/BrandLogo';
import { useAuth } from '../../contexts/AuthContext';
import { Card, CardBody } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { ConfigBanner } from '../../components/ui/ConfigBanner';
import { isSupabaseConfigured } from '../../lib/supabase';

export function AdminLoginPage() {
  const { isAdmin, authError, signIn, signUpFirstAdmin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname || '/admin';

  const [mode, setMode] = useState('signin'); // 'signin' | 'bootstrap'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('Chief Quizmaster');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (isAdmin) {
      navigate(redirectTo, { replace: true });
    }
  }, [isAdmin, navigate, redirectTo]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        await signIn(email, password);
        navigate(redirectTo, { replace: true });
      } else {
        const res = await signUpFirstAdmin(email, password, fullName);
        if (res.needsEmailConfirmation) {
          setInfo(
            'Account created! Please verify your email address, then return here and Sign In to complete first-admin setup.'
          );
          setMode('signin');
        } else {
          navigate(redirectTo, { replace: true });
        }
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-parchment">
      <ConfigBanner />

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate hover:text-navy mb-5"
          >
            <ArrowLeft size={16} /> Back to Portal
          </Link>

          <Card className="overflow-hidden border-gold/40 shadow-md">
            <div className="bg-navy text-ivory px-6 py-6 border-b border-gold/30 text-center">
              <div className="flex justify-center mb-3">
                <BrandMark size={52} />
              </div>
              <h1 className="font-heritage text-2xl font-bold text-ivory">
                Chronica Console
              </h1>
              <p className="text-xs text-parchment/80 mt-1">
                Authorized Quizmaster & Administrator Access Only
              </p>
            </div>

            <CardBody className="p-6">
              {(error || authError) && (
                <div className="mb-4 p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-sm">
                  {error || authError}
                </div>
              )}
              {info && (
                <div className="mb-4 p-3 rounded-lg bg-success/10 border border-success/30 text-success text-sm">
                  {info}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'bootstrap' && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-parchment/50 border border-navy/20 text-navy text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
                      placeholder="Chief Quizmaster"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
                    Admin Email
                  </label>
                  <div className="relative">
                    <Envelope
                      size={17}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate"
                    />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-parchment/50 border border-navy/20 text-navy text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
                      placeholder="quizmaster@institution.edu"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <LockKey
                      size={17}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-parchment/50 border border-navy/20 text-navy text-sm focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/30"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={submitting || !isSupabaseConfigured}
                >
                  {submitting
                    ? 'Authenticating…'
                    : mode === 'signin'
                    ? 'Sign In to Admin Console'
                    : 'Register First Super Admin'}
                </Button>
              </form>

              <div className="mt-5 pt-4 border-t border-parchment-dark text-center">
                {mode === 'signin' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setMode('bootstrap');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-burgundy hover:underline cursor-pointer"
                  >
                    <UserPlus size={14} /> First-time setup? Register initial Super Admin
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setMode('signin');
                    }}
                    className="text-xs font-medium text-navy hover:underline cursor-pointer"
                  >
                    Already registered? Back to Sign In
                  </button>
                )}
              </div>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
