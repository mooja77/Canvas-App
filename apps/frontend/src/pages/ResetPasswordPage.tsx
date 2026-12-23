import { useState } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { apiErrorMessage, authApi } from '../services/api';
import toast from 'react-hot-toast';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuthStore } from '../stores/authStore';
import AccessReview, { type AccessReviewDetails } from '../components/AccessReview';

// Reset token + email arrive in URL fragment to keep them out of Referer
// headers and server logs. Falls back to query params for backwards
// compatibility with any pending pre-rollout emails.
function readResetParams(searchParams: URLSearchParams): { token: string; email: string } {
  const hash = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : '';
  const fragmentParams = new URLSearchParams(hash);
  return {
    token: fragmentParams.get('token') || searchParams.get('token') || '',
    email: fragmentParams.get('email') || searchParams.get('email') || '',
  };
}

export default function ResetPasswordPage() {
  usePageMeta('Reset Password — QualCanvas', 'Create a new password for your QualCanvas account.');
  const mobile44px = import.meta.env.VITE_MOBILE_RESET_PASSWORD_44PX_ENABLED === 'true';
  const [searchParams] = useSearchParams();
  const { token, email } = readResetParams(searchParams);
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [review, setReview] = useState<AccessReviewDetails | null>(null);
  const setEmailAuth = useAuthStore((s) => s.setEmailAuth);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      toast.error('Passwords do not match');
      return;
    }
    if (password.length < 12) {
      toast.error('Password must be at least 12 characters');
      return;
    }
    setLoading(true);
    try {
      const res = await authApi.resetPassword(email, token, password);
      const data = res?.data?.data;
      if (data?.accessReview && data.user) {
        // Already signed in, with one question to answer before carrying on.
        const { id, ...user } = data.user;
        setEmailAuth({ ...user, userId: id });
        setReview(data.accessReview);
        return;
      }
      setDone(true);
      toast.success('Password reset successfully!');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(
        apiErrorMessage(err, "We couldn't reset your password right now. Try again, or request a new reset link."),
      );
    } finally {
      setLoading(false);
    }
  };

  if (!token || !email) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-50 via-white to-blue-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-800 px-4">
        <div className="text-center">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Invalid Reset Link</h1>
          <p className="text-gray-500 dark:text-gray-400 mb-4">This password reset link is invalid or has expired.</p>
          <Link
            to="/forgot-password"
            className={
              mobile44px
                ? 'text-brand-600 dark:text-brand-400 hover:underline font-medium inline-flex items-center min-h-11'
                : 'text-brand-600 dark:text-brand-400 hover:underline font-medium'
            }
          >
            Request a new reset link
          </Link>
        </div>
      </div>
    );
  }

  if (review) return <AccessReview passwordSaved review={review} onDone={() => navigate('/canvas')} />;

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-50 via-white to-blue-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-800 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Set new password</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">Enter your new password below.</p>
        </div>

        <div className="bg-white/95 dark:bg-gray-800/95 rounded-2xl shadow-xl backdrop-blur-sm p-8 ring-1 ring-gray-200/50 dark:ring-gray-700/50">
          {done ? (
            <div className="text-center space-y-4">
              <div className="inline-flex items-center justify-center w-12 h-12 bg-green-100 dark:bg-green-900/30 rounded-full">
                <svg
                  className="w-6 h-6 text-green-600 dark:text-green-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={1.5}
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                Your password has been reset. You can now sign in with your new password.
              </p>
              <button
                onClick={() => navigate('/login')}
                className={
                  mobile44px
                    ? 'w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors min-h-11'
                    : 'w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors'
                }
              >
                Go to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="new-password"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  New Password
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="new-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 12 characters"
                  autoComplete="new-password"
                  autoFocus
                  required
                  minLength={12}
                  className={
                    mobile44px
                      ? 'w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent min-h-11 text-base sm:text-sm'
                      : 'w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent'
                  }
                />
              </div>
              <div>
                <label
                  htmlFor="confirm-password"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  Confirm Password
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Re-enter your new password"
                  autoComplete="new-password"
                  required
                  minLength={12}
                  className={
                    mobile44px
                      ? 'w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent min-h-11 text-base sm:text-sm'
                      : 'w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent'
                  }
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className={
                  mobile44px
                    ? 'w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50 min-h-11'
                    : 'w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50'
                }
              >
                {loading ? 'Resetting...' : 'Reset Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
