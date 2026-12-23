import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../stores/authStore';
import { apiErrorMessage, authApi } from '../services/api';
import { usePageMeta } from '../hooks/usePageMeta';
import { trackEvent } from '../utils/analytics';
import { isQcWalkEaseEnabled } from '../utils/qcWalkEase';
import { isQcWalkFixEnabled, safeReturnPath } from '../utils/qcWalkFix';
import toast from 'react-hot-toast';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential: string }) => void;
            auto_select?: boolean;
          }) => void;
          renderButton: (
            element: HTMLElement,
            config: {
              theme?: string;
              size?: string;
              width?: number;
              text?: string;
              shape?: string;
              logo_alignment?: string;
            },
          ) => void;
        };
      };
    };
  }
}

function getPasswordStrength(pw: string): { label: string; color: string; width: string } {
  if (!pw) return { label: '', color: '', width: '0%' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^a-zA-Z0-9]/.test(pw)) score++;
  if (score <= 1) return { label: 'Weak', color: 'bg-red-500', width: '25%' };
  if (score <= 2) return { label: 'Fair', color: 'bg-amber-500', width: '50%' };
  if (score <= 3) return { label: 'Good', color: 'bg-yellow-500', width: '75%' };
  return { label: 'Strong', color: 'bg-green-500', width: '100%' };
}

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  // Default to the register tab when arriving from a signup-intent CTA
  // (e.g. /login?mode=register from "Start free" on / or /pricing).
  const [mode, setMode] = useState<'login' | 'register'>(
    searchParams.get('mode') === 'register' ? 'register' : 'login',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [showAccessCode, setShowAccessCode] = useState(false);
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [googleStatus, setGoogleStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  const walkFix = isQcWalkFixEnabled();
  const returnTarget = walkFix ? safeReturnPath(searchParams.get('next')) : '/canvas';
  const { t } = useTranslation();
  const setAuth = useAuthStore((s) => s.setAuth);
  const setEmailAuth = useAuthStore((s) => s.setEmailAuth);
  const navigate = useNavigate();
  usePageMeta(
    mode === 'register' ? 'Create an account — QualCanvas' : 'Sign In — QualCanvas',
    mode === 'register'
      ? 'Create a QualCanvas account with Google or three email-signup fields. Start free, without a card.'
      : 'Sign in to QualCanvas with email, Google, or access code.',
  );

  const googleButtonRef = useRef<HTMLDivElement>(null);
  const loginTabRef = useRef<HTMLButtonElement>(null);
  const registerTabRef = useRef<HTMLButtonElement>(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const qcWalkEase = isQcWalkEaseEnabled();

  const selectAuthMode = useCallback((nextMode: 'login' | 'register', moveFocus = false) => {
    setMode(nextMode);
    if (moveFocus) {
      const nextTab = nextMode === 'login' ? loginTabRef.current : registerTabRef.current;
      nextTab?.focus();
    }
  }, []);

  const handleTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      let nextMode: 'login' | 'register' | null = null;
      if (event.key === 'Home') nextMode = 'login';
      else if (event.key === 'End') nextMode = 'register';
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        nextMode = event.currentTarget.id === 'auth-tab-login' ? 'register' : 'login';
      }
      if (!nextMode) return;
      event.preventDefault();
      selectAuthMode(nextMode, true);
    },
    [selectAuthMode],
  );

  const handleGoogleCallback = useCallback(
    async (response: { credential: string }) => {
      setLoading(true);
      try {
        const res = await authApi.googleLogin(response.credential);
        const { jwt, user } = res.data.data;
        setEmailAuth({
          jwt,
          email: user.email,
          userId: user.id,
          name: user.name,
          role: user.role,
          plan: user.plan,
          emailVerified: user.emailVerified,
        });
        trackEvent('login', { method: 'google', app_name: 'QualCanvas' });
        toast.success(`Welcome, ${user.name}!`);
        if (res.data.data.accountSecured) {
          // The address had an unverified password account. Google proved who
          // owns it, so the server signed out every other session and removed
          // that password. Say so, or a returning user thinks it broke.
          toast(
            'Your email is now verified with Google. For your security we signed out other sessions and removed the old password. Use "Forgot password" to set a new one.',
            { duration: 10000 },
          );
        }
        navigate(returnTarget);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } catch (err: any) {
        toast.error(err.response?.data?.error || 'Google sign-in failed');
      } finally {
        setLoading(false);
      }
    },
    [setEmailAuth, navigate, returnTarget],
  );

  useEffect(() => {
    if (!googleClientId) return;

    let disposed = false;
    let loadingTimer: ReturnType<typeof setTimeout> | undefined;
    const unavailable = () => {
      if (disposed) return;
      if (loadingTimer) clearTimeout(loadingTimer);
      setGoogleStatus('unavailable');
    };

    const initializeGoogle = () => {
      if (disposed) return;
      if (window.google && googleButtonRef.current) {
        try {
          window.google.accounts.id.initialize({
            client_id: googleClientId,
            callback: handleGoogleCallback,
          });
          const containerWidth = googleButtonRef.current.parentElement?.offsetWidth || 400;
          window.google.accounts.id.renderButton(googleButtonRef.current, {
            theme: 'outline',
            size: 'large',
            width: Math.max(240, Math.min(400, containerWidth - 16)),
            text: 'continue_with',
            shape: 'rectangular',
            logo_alignment: 'left',
          });
          if (loadingTimer) clearTimeout(loadingTimer);
          setGoogleStatus('ready');
        } catch {
          unavailable();
        }
      }
    };

    // If script already loaded, just initialize
    if (window.google) {
      initializeGoogle();
      return () => {
        disposed = true;
      };
    }

    // Share one SDK script across remounts, but clean up this page's listeners.
    setGoogleStatus('loading');
    let script = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    const needsScript = !script;
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
    }
    script.addEventListener('load', initializeGoogle);
    script.addEventListener('error', unavailable);
    loadingTimer = setTimeout(unavailable, 8000);
    if (needsScript) document.head.appendChild(script);

    return () => {
      disposed = true;
      if (loadingTimer) clearTimeout(loadingTimer);
      script.removeEventListener('load', initializeGoogle);
      script.removeEventListener('error', unavailable);
      // Don't remove the script on cleanup — it's shared.
    };
  }, [googleClientId, handleGoogleCallback]);

  useEffect(() => {
    if (searchParams.get('expired') === 'true') {
      toast.error('Your session expired. Please sign in again.');
    }
  }, [searchParams]);

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setLoading(true);
    try {
      const res = await authApi.emailLogin(email.trim(), password);
      const { jwt, user } = res.data.data;
      setEmailAuth({
        jwt,
        email: user.email,
        userId: user.id,
        name: user.name,
        role: user.role,
        plan: user.plan,
        emailVerified: user.emailVerified,
      });
      trackEvent('login', { method: 'email', app_name: 'QualCanvas' });
      toast.success(`Welcome back, ${user.name}!`);
      navigate(returnTarget);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(apiErrorMessage(err, 'Could not sign you in right now. Try again in a moment.'));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password || !name.trim()) return;
    if (password.length < 12) {
      toast.error('Password must be at least 12 characters');
      return;
    }
    setLoading(true);
    try {
      const res = await authApi.emailSignup(email.trim(), password, name.trim(), marketingConsent);
      const { jwt, user } = res.data.data;
      setEmailAuth({
        jwt,
        email: user.email,
        userId: user.id,
        name: user.name,
        role: user.role,
        plan: user.plan,
        emailVerified: user.emailVerified,
      });
      trackEvent('sign_up', { method: 'email', app_name: 'QualCanvas' });
      toast.success(`Welcome, ${user.name}!`);
      navigate(returnTarget);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(apiErrorMessage(err, "We couldn't create your account right now. Check your details and try again."));
    } finally {
      setLoading(false);
    }
  };

  const handleAccessCodeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setLoading(true);
    try {
      const res = await authApi.login(code.trim());
      const { jwt, name: userName, role, dashboardAccessId } = res.data.data;
      // The backend has exchanged the reusable code for an httpOnly cookie;
      // retain only the non-secret account identity needed by the UI.
      setAuth({ jwt, name: userName, role, dashboardAccessId });
      toast.success(`Welcome back, ${userName}!`);
      navigate(returnTarget);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Invalid access code');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main
      className={
        walkFix
          ? 'min-h-screen flex items-start sm:items-center justify-center pt-3 pb-6 sm:py-0 bg-gradient-to-br from-brand-50 via-white to-blue-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-800 px-4 relative overflow-hidden'
          : 'min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-50 via-white to-blue-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-800 px-4 relative overflow-hidden'
      }
    >
      {/* Decorative background circles */}
      <div className="absolute top-0 left-0 w-96 h-96 bg-brand-200/20 dark:bg-brand-900/10 rounded-full -translate-x-1/2 -translate-y-1/2 blur-3xl" />
      <div className="absolute bottom-0 right-0 w-96 h-96 bg-blue-200/20 dark:bg-blue-900/10 rounded-full translate-x-1/2 translate-y-1/2 blur-3xl" />
      <div className="w-full max-w-md relative z-10">
        <div className={walkFix ? 'text-center mb-3 sm:mb-8' : 'text-center mb-8'}>
          <div
            className={
              walkFix
                ? 'inline-flex items-center justify-center w-10 h-10 mb-1.5 sm:w-16 sm:h-16 sm:mb-4 bg-gradient-to-br from-brand-500 to-brand-700 rounded-xl sm:rounded-2xl shadow-lg shadow-brand-500/20'
                : 'inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-brand-500 to-brand-700 rounded-2xl mb-4 shadow-lg shadow-brand-500/20'
            }
          >
            <svg
              className={walkFix ? 'w-5 h-5 sm:w-8 sm:h-8 text-white' : 'w-8 h-8 text-white'}
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.455 2.456L21.75 6l-1.036.259a3.375 3.375 0 00-2.455 2.456z"
              />
            </svg>
          </div>
          <h1
            className={
              walkFix
                ? 'text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white'
                : 'text-3xl font-bold text-gray-900 dark:text-white'
            }
          >
            {mode === 'register' ? 'Create your account' : 'Sign in'}
          </h1>
          <p
            className={
              walkFix
                ? 'text-xs sm:text-base text-gray-500 dark:text-gray-400 mt-0.5 sm:mt-1'
                : 'text-gray-500 dark:text-gray-400 mt-1'
            }
          >
            QualCanvas: visual workspace for qualitative research
          </p>
        </div>

        {searchParams.get('expired') === 'true' && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
            Your session has expired. Please sign in again.
          </div>
        )}

        <div
          className={
            walkFix
              ? 'modal-enter bg-white/95 dark:bg-gray-800/95 rounded-2xl shadow-xl shadow-gray-200/50 dark:shadow-none backdrop-blur-sm p-4 sm:p-8 ring-1 ring-gray-200/50 dark:ring-gray-700/50'
              : 'modal-enter bg-white/95 dark:bg-gray-800/95 rounded-2xl shadow-xl shadow-gray-200/50 dark:shadow-none backdrop-blur-sm p-8 ring-1 ring-gray-200/50 dark:ring-gray-700/50'
          }
        >
          <div
            className={
              walkFix
                ? 'flex mb-3 sm:mb-6 bg-gray-100 dark:bg-gray-700 rounded-lg p-1'
                : 'flex mb-6 bg-gray-100 dark:bg-gray-700 rounded-lg p-1'
            }
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              ref={loginTabRef}
              role="tab"
              id="auth-tab-login"
              aria-controls="auth-panel-login"
              aria-selected={mode === 'login'}
              tabIndex={mode === 'login' ? 0 : -1}
              onClick={() => selectAuthMode('login')}
              onKeyDown={handleTabKeyDown}
              className={`flex-1 min-h-11 py-2 text-sm font-medium rounded-md transition-colors ${
                mode === 'login'
                  ? 'bg-white dark:bg-gray-600 shadow text-brand-600 dark:text-brand-200'
                  : 'text-gray-600 dark:text-gray-300'
              }`}
            >
              {t('auth.signIn')}
            </button>
            <button
              ref={registerTabRef}
              role="tab"
              id="auth-tab-register"
              aria-controls="auth-panel-register"
              aria-selected={mode === 'register'}
              tabIndex={mode === 'register' ? 0 : -1}
              onClick={() => selectAuthMode('register')}
              onKeyDown={handleTabKeyDown}
              className={`flex-1 min-h-11 py-2 text-sm font-medium rounded-md transition-colors ${
                mode === 'register'
                  ? 'bg-white dark:bg-gray-600 shadow text-brand-600 dark:text-brand-200'
                  : 'text-gray-600 dark:text-gray-300'
              }`}
            >
              {t('auth.signUp')}
            </button>
          </div>

          {/* Google Sign-In */}
          {googleClientId && (
            <div className={walkFix ? 'mb-3 sm:mb-6' : 'mb-6'}>
              <div
                ref={googleButtonRef}
                className={
                  qcWalkEase
                    ? 'flex min-h-[44px] w-full items-center justify-center [&_iframe]:!h-[44px] [&_iframe]:!min-h-[44px]'
                    : 'flex min-h-11 w-full justify-center'
                }
              />
              {googleStatus !== 'ready' && (
                <p role="status" className="mt-2 text-center text-xs text-gray-600 dark:text-gray-300">
                  {googleStatus === 'loading'
                    ? 'Loading Google sign-in. You can use email below.'
                    : 'Google sign-in is unavailable. Use email below, or reload this page to try Google again.'}
                </p>
              )}
              <div className={walkFix ? 'relative mt-3 sm:mt-5' : 'relative mt-5'}>
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-300 dark:border-gray-600" />
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="bg-white dark:bg-gray-800 px-3 text-gray-500 dark:text-gray-400">
                    or continue with email
                  </span>
                </div>
              </div>
            </div>
          )}

          {mode === 'login' ? (
            <form
              id="auth-panel-login"
              role="tabpanel"
              aria-labelledby="auth-tab-login"
              onSubmit={handleEmailLogin}
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  {t('auth.email')}
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  autoComplete="email"
                  className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                  autoFocus
                />
              </div>
              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  {t('auth.password')}
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-gray-500 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-400 dark:hover:text-gray-200"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88"
                        />
                      </svg>
                    ) : (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"
                        />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50"
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                      />
                    </svg>
                    {t('auth.signingIn')}
                  </span>
                ) : (
                  t('auth.signIn')
                )}
              </button>
              <div className="text-center">
                <Link
                  to="/forgot-password"
                  className="inline-flex min-h-11 items-center px-2 text-sm text-brand-600 dark:text-brand-400 hover:underline"
                >
                  {t('auth.forgotPassword')}
                </Link>
              </div>
            </form>
          ) : (
            <form
              id="auth-panel-register"
              role="tabpanel"
              aria-labelledby="auth-tab-register"
              onSubmit={handleEmailSignup}
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="register-name"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  {t('auth.yourName')}
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="register-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Dr. Jane Doe"
                  autoComplete="name"
                  className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                  autoFocus
                />
              </div>
              <div>
                <label
                  htmlFor="register-email"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  {t('auth.email')}
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="register-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  autoComplete="email"
                  className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                />
              </div>
              <div>
                <label
                  htmlFor="register-password"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  {t('auth.password')}
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <div className="relative">
                  <input
                    id="register-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={12}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 12 characters"
                    autoComplete="new-password"
                    aria-describedby={qcWalkEase ? 'register-password-rule' : 'register-password-hint'}
                    className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-gray-500 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-400 dark:hover:text-gray-200"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88"
                        />
                      </svg>
                    ) : (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"
                        />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                    )}
                  </button>
                </div>
                {qcWalkEase ? (
                  <p id="register-password-rule" className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                    Use at least 12 characters.
                  </p>
                ) : (
                  <p id="register-password-hint" className="mt-1.5 text-xs text-gray-600 dark:text-gray-400">
                    At least 12 characters
                  </p>
                )}
                {password && (
                  <div className="mt-2">
                    <div className="h-1.5 bg-gray-200 dark:bg-gray-600 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${getPasswordStrength(password).color} rounded-full transition-all duration-300`}
                        style={{ width: getPasswordStrength(password).width }}
                      />
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      {getPasswordStrength(password).label}
                    </p>
                  </div>
                )}
              </div>
              <label className="flex min-h-11 items-start gap-3 text-sm text-gray-600 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={marketingConsent}
                  onChange={(event) => setMarketingConsent(event.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
                <span>
                  Send me optional onboarding tips, training guidance, and product updates. I can unsubscribe at any
                  time.
                </span>
              </label>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50"
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                      />
                    </svg>
                    {t('auth.creatingAccount')}
                  </span>
                ) : (
                  t('auth.createFreeAccount')
                )}
              </button>
              <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
                Start free, upgrade anytime. Verified academic emails get 40% off Pro.
              </p>
              <div
                className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-300"
                data-testid="signup-data-summary"
              >
                <p className="font-medium text-gray-900 dark:text-gray-100">Your research data</p>
                <ul className="mt-1 space-y-1">
                  <li>Stored in the US with HTTPS in transit and encryption at rest.</li>
                  <li>Export your work anytime (CSV on Free; QDPX, Word, and Excel on paid plans).</li>
                  <li>
                    Delete canvases or your whole account anytime from Account settings.{' '}
                    <a href="/trust" className="underline hover:text-gray-900 dark:hover:text-white">
                      How we store data
                    </a>
                  </li>
                </ul>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 text-center mt-2">
                By creating an account, you agree to our{' '}
                <a href="/terms" className="underline hover:text-gray-700 dark:hover:text-gray-300">
                  Terms of Service
                </a>{' '}
                and{' '}
                <a href="/privacy" className="underline hover:text-gray-700 dark:hover:text-gray-300">
                  Privacy Policy
                </a>
                .
              </p>
            </form>
          )}

          {/* Legacy access code login */}
          <div className="mt-6 pt-6 border-t border-gray-200 dark:border-gray-700">
            <button
              type="button"
              onClick={() => setShowAccessCode(!showAccessCode)}
              className="flex min-h-11 w-full items-center justify-center gap-1 py-2.5 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
            >
              <svg
                className={`h-4 w-4 transition-transform ${showAccessCode ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
              </svg>
              {t('auth.signInWithCode')}
            </button>
            {showAccessCode && (
              <form onSubmit={handleAccessCodeLogin} className="mt-4 space-y-3">
                {/* Orient non-technical users: with two sign-in forms stacked
                    on one page, say plainly who this second one is for. */}
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Access codes are used for workshops, demos, and legacy accounts. Most users sign in with email above.
                </p>
                <label
                  htmlFor="access-code-input"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Access code
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="access-code-input"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Enter your access code"
                  required
                  className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent text-sm"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 bg-gray-600 hover:bg-gray-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50 text-sm"
                >
                  {loading ? t('auth.signingIn') : t('auth.signInWithCode')}
                </button>
              </form>
            )}
          </div>
        </div>

        <p className="flex items-center justify-center gap-1 text-center text-sm text-gray-600 dark:text-gray-400 mt-4">
          <Link to="/pricing" className="inline-flex min-h-11 items-center px-2 hover:underline">
            View pricing
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/" className="inline-flex min-h-11 items-center px-2 hover:underline">
            Home
          </Link>
        </p>
      </div>
    </main>
  );
}
