import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../services/api';
import toast from 'react-hot-toast';
import { usePageMeta } from '../hooks/usePageMeta';
import { isQcWalkEaseEnabled } from '../utils/qcWalkEase';

export default function ForgotPasswordPage() {
  const qcWalkEase = isQcWalkEaseEnabled();
  usePageMeta(
    'Forgot Password | QualCanvas',
    'Reset your QualCanvas password. Enter your email to receive a password reset link.',
  );
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    try {
      await authApi.forgotPassword(email.trim());
      setSent(true);
    } catch {
      toast.error('Could not send the reset link. Check your email address and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-50 via-white to-blue-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-800 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Link
            to="/"
            className="mb-3 inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-brand-600 hover:underline dark:text-brand-400"
          >
            QualCanvas
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Reset your password</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            {sent ? 'Check your email for a reset link.' : "Enter your email and we'll send you a reset link."}
          </p>
        </div>

        <div className="bg-white/95 dark:bg-gray-800/95 rounded-2xl shadow-xl backdrop-blur-sm p-8 ring-1 ring-gray-200/50 dark:ring-gray-700/50">
          {sent ? (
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
                    d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75"
                  />
                </svg>
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                If an account exists for <strong>{email}</strong>, you'll receive a password reset link shortly.
              </p>
              <Link
                to="/login"
                className={
                  qcWalkEase
                    ? 'inline-flex min-h-[44px] items-center px-2 text-sm text-brand-600 dark:text-brand-400 hover:underline font-medium'
                    : 'inline-block text-sm text-brand-600 dark:text-brand-400 hover:underline font-medium'
                }
              >
                Back to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="reset-email"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  Email address
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="reset-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  autoComplete="email"
                  autoFocus
                  required
                  className={
                    qcWalkEase
                      ? 'w-full min-h-[44px] text-base px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent'
                      : 'w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent'
                  }
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className={
                  qcWalkEase
                    ? 'w-full min-h-[44px] py-3 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50'
                    : 'w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50'
                }
              >
                {loading ? 'Sending...' : 'Send Reset Link'}
              </button>
              <div className="text-center">
                <Link
                  to="/login"
                  className={
                    qcWalkEase
                      ? 'inline-flex min-h-[44px] items-center px-2 text-sm text-gray-500 dark:text-gray-400 hover:underline'
                      : 'text-sm text-gray-500 dark:text-gray-400 hover:underline'
                  }
                >
                  Back to Sign In
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
