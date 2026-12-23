import { useState, useEffect } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../stores/authStore';
import { apiErrorMessage, authApi, billingApi, reportApi, emailApi, type EmailPreferences } from '../services/api';
import AiAccountSection from '../components/ai/AiAccountSection';
import { getFrontendPlanLimits } from '../config/planLimits';
import { usePageMeta } from '../hooks/usePageMeta';
import IntegrationSettingsPanel from '../components/canvas/panels/IntegrationSettingsPanel';
import AccessReview, { type AccessReviewDetails } from '../components/AccessReview';
import SeatsPanel from '../components/billing/SeatsPanel';
import ConfirmDialog from '../components/canvas/ConfirmDialog';
import toast from 'react-hot-toast';

interface UserProfile {
  user: {
    id?: string;
    email?: string;
    name: string;
    role: string;
    plan: string;
    /** Trial-aware plan the server actually enforces; 'pro' for a free user mid-trial. */
    effectivePlan?: string;
    emailVerified?: boolean;
    createdAt?: string;
    hasPassword?: boolean;
  };
  subscription: {
    status: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
  } | null;
  usage: {
    canvasCount: number;
    totalTranscripts: number;
    totalCodes: number;
    totalShares: number;
    /** Canvases owned only via a legacy access code; not cascaded by account deletion. */
    legacyCanvasCount?: number;
  } | null;
  authType: string;
  accessReview?: AccessReviewDetails | null;
}

export default function AccountPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { authenticated, logout, authType: _authType, setEmailAuth, setName } = useAuthStore();
  usePageMeta('Account | QualCanvas', 'Manage your QualCanvas account, profile, plan, and billing.');

  // Edit profile state
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Delete account state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteLegacyCanvases, setDeleteLegacyCanvases] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exportingAccount, setExportingAccount] = useState(false);
  const [pendingProfileUpdate, setPendingProfileUpdate] = useState<Record<string, string> | null>(null);

  // Scheduled reports state
  interface ReportSchedule {
    id: string;
    frequency: string;
    dayOfWeek: number | null;
    enabled: boolean;
    canvasId: string | null;
    lastSent: string | null;
  }
  const [reportSchedules, setReportSchedules] = useState<ReportSchedule[]>([]);
  const [scheduleStatus, setScheduleStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [scheduleAttempt, setScheduleAttempt] = useState(0);
  const [reportFrequency, setReportFrequency] = useState('weekly');
  const [reportSaving, setReportSaving] = useState(false);
  const [reportGenerating, setReportGenerating] = useState(false);

  // Engagement email preferences
  const [emailPreferences, setEmailPreferences] = useState<EmailPreferences | null>(null);
  const [emailSaving, setEmailSaving] = useState(false);

  // Post-upgrade welcome state
  const [searchParams, setSearchParams] = useSearchParams();
  const [showWelcome, setShowWelcome] = useState(false);

  // Link-account form (legacy access-code users adding an email)
  const [linkEmail, setLinkEmail] = useState('');
  const [linkPassword, setLinkPassword] = useState('');
  const [linkName, setLinkName] = useState('');
  const [linking, setLinking] = useState(false);
  const [showLinkForm, setShowLinkForm] = useState(false);

  useEffect(() => {
    if (searchParams.get('session_id')) {
      setShowWelcome(true);
      // Clean the URL
      searchParams.delete('session_id');
      setSearchParams(searchParams, { replace: true });
      // Auto-dismiss after 10 seconds
      const timer = setTimeout(() => setShowWelcome(false), 10000);
      return () => clearTimeout(timer);
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!authenticated) {
      navigate('/login');
      return;
    }
    let active = true;
    setLoading(true);
    setProfile(null);
    authApi
      .getMe()
      .then((res) => {
        if (!active) return;
        const data = res.data?.data;
        if (
          !data?.user ||
          typeof data.user.name !== 'string' ||
          typeof data.user.plan !== 'string' ||
          typeof data.user.role !== 'string' ||
          !['email', 'legacy'].includes(data.authType)
        ) {
          throw new Error('Invalid account response');
        }
        setProfile(data);
        setEditName(data.user.name);
        setEditEmail(data.user.email || '');
        setProfileError(false);
      })
      .catch(() => {
        if (active) setProfileError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authenticated, navigate, profileAttempt]);

  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    setScheduleStatus('loading');
    reportApi
      .getSchedules()
      .then((res) => {
        if (!active) return;
        const schedules = res.data?.data;
        if (
          !Array.isArray(schedules) ||
          schedules.some(
            (schedule) =>
              !schedule ||
              typeof schedule.id !== 'string' ||
              typeof schedule.frequency !== 'string' ||
              typeof schedule.enabled !== 'boolean',
          )
        )
          throw new Error('Invalid schedules response');
        setReportSchedules(schedules);
        setScheduleStatus('ready');
      })
      .catch(() => {
        if (active) setScheduleStatus('error');
      });
    return () => {
      active = false;
    };
  }, [authenticated, scheduleAttempt]);

  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    emailApi
      .getPreferences()
      .then((res) => {
        if (active) setEmailPreferences(res.data.data);
      })
      .catch(() => {
        /* legacy access-code users do not have email preferences */
      });
    return () => {
      active = false;
    };
  }, [authenticated]);

  // The AI-setup banner links here with a #ai fragment. The AI Settings section
  // is email-auth-only and renders after the profile fetch resolves, so the
  // browser's native hash-scroll fires before the element exists. Scroll to it
  // ourselves once the section is on the page.
  useEffect(() => {
    if (!loading && profile?.authType === 'email' && window.location.hash === '#ai') {
      requestAnimationFrame(() => {
        document.getElementById('ai')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [loading, profile]);

  const handleManageBilling = async () => {
    try {
      const res = await billingApi.createPortal();
      const { url } = res.data.data;
      if (url) window.location.href = url;
    } catch {
      toast.error("We couldn't open your billing page right now. Try again in a moment.");
    }
  };

  const handleSaveProfile = async () => {
    if (!editName.trim()) return;
    const data: Record<string, string> = {};
    if (editName.trim() !== profile?.user.name) data.name = editName.trim();
    const emailChanging = editEmail.trim() !== profile?.user.email;
    if (emailChanging) data.email = editEmail.trim();
    if (Object.keys(data).length === 0) {
      toast('No changes to save');
      return;
    }
    // Changing the email is a credential change: the server invalidates the
    // session and clears the auth cookie. Warn first so the user isn't
    // surprised by a "session expired" bounce, then sign out cleanly.
    if (emailChanging) {
      setPendingProfileUpdate(data);
      return;
    }
    await submitProfileUpdate(data, false);
  };

  const submitProfileUpdate = async (data: Record<string, string>, emailChanging: boolean) => {
    setPendingProfileUpdate(null);
    setSavingProfile(true);
    try {
      const res = await authApi.updateProfile(data);
      if (emailChanging) {
        toast.success('Email updated. Please log in again to verify it.');
        // preserveLocalData: changing your own email address is not a change of
        // person. A bare logout() here wiped the same local-only research data
        // the link-account path used to destroy.
        logout({ preserveLocalData: true });
        navigate('/login');
        return;
      }
      setProfile((prev) => (prev ? { ...prev, user: { ...prev.user, ...res.data.data } } : prev));
      // Keep the auth store's name in sync so the canvas header/avatar don't go stale.
      if (data.name) setName(data.name);
      toast.success('Profile updated');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    if (newPassword.length < 12) {
      toast.error('Password must be at least 12 characters');
      return;
    }
    setSavingPassword(true);
    try {
      await authApi.changePassword(currentPassword, newPassword);
      toast.success('Password changed');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to change password');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword || !profile) return;
    setDeleting(true);
    try {
      await authApi.deleteAccount(deletePassword, profile.user.hasPassword !== false, deleteLegacyCanvases);
      toast.success('Account deleted');
      logout();
      navigate('/');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(apiErrorMessage(err, "We couldn't delete your account right now. Try again in a moment."));
    } finally {
      setDeleting(false);
    }
  };

  const handleExportAccount = async () => {
    setExportingAccount(true);
    try {
      const response = await authApi.exportAccount();
      const href = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = href;
      link.download = `qualcanvas-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(href);
      toast.success('Account export downloaded');
    } catch {
      toast.error('Failed to export account data');
    } finally {
      setExportingAccount(false);
    }
  };

  const handleCreateSchedule = async () => {
    setReportSaving(true);
    try {
      const res = await reportApi.createSchedule({ frequency: reportFrequency });
      setReportSchedules((prev) => [res.data.data, ...prev]);
      toast.success('Report schedule created');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      // The server says why, for example when the email is not confirmed yet.
      toast.error(err?.response?.data?.error || 'Failed to create report schedule');
    } finally {
      setReportSaving(false);
    }
  };

  const handleToggleSchedule = async (id: string, enabled: boolean) => {
    try {
      await reportApi.updateSchedule(id, { enabled });
      setReportSchedules((prev) => prev.map((s) => (s.id === id ? { ...s, enabled } : s)));
      toast.success(enabled ? 'Schedule on' : 'Schedule paused');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      // The server says why, for example when the email is not confirmed yet.
      toast.error(err?.response?.data?.error || 'Failed to update schedule');
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      await reportApi.deleteSchedule(id);
      setReportSchedules((prev) => prev.filter((s) => s.id !== id));
      toast.success('Schedule removed');
    } catch {
      toast.error('Failed to delete schedule');
    }
  };

  const handleGenerateReport = async () => {
    setReportGenerating(true);
    try {
      const res = await reportApi.generateReport();
      const { html } = res.data.data;
      // Open report in new window
      const win = window.open('', '_blank');
      if (win) {
        win.document.write(html);
        win.document.close();
        toast.success('Report generated');
      } else {
        // Pop-up blocked (common after an await breaks the user-gesture chain):
        // fall back to a download so the report isn't silently lost.
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'qualcanvas-report.html';
        a.click();
        URL.revokeObjectURL(url);
        toast.success('Report downloaded (allow pop-ups to open it in a tab)');
      }
    } catch {
      toast.error('Failed to generate report');
    } finally {
      setReportGenerating(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const handleLinkEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinking(true);
    try {
      const res = await authApi.linkAccount(linkEmail.trim(), linkPassword, linkName.trim() || undefined);
      const { jwt, user } = res.data.data;
      setEmailAuth({
        jwt,
        email: user.email,
        userId: user.id,
        name: user.name,
        role: user.role,
        plan: user.plan,
        emailVerified: false,
        // Same person, upgraded credential - not a new account signing in on a
        // shared browser. Without this the identity key flips from
        // legacy:<id> to email:<id> and the store wipes their local caches,
        // colours, bookmarks and unsent offline queue mid-upgrade.
        sameIdentity: true,
      });
      const refreshed = await authApi.getMe();
      setProfile(refreshed.data.data);
      setEditName(refreshed.data.data.user.name);
      setEditEmail(refreshed.data.data.user.email || '');
      setLinkEmail('');
      setLinkPassword('');
      setLinkName('');
      setShowLinkForm(false);
      toast.success('Email linked. Check your inbox to verify it.');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to link email');
    } finally {
      setLinking(false);
    }
  };

  const handleEmailPreferenceChange = async (key: keyof Omit<EmailPreferences, 'unsubscribedAt'>, value: boolean) => {
    if (!emailPreferences) return;
    const next = { ...emailPreferences, [key]: value };
    setEmailPreferences(next);
    setEmailSaving(true);
    try {
      const res = await emailApi.updatePreferences({ [key]: value });
      setEmailPreferences(res.data.data);
      toast.success('Email preferences updated');
    } catch {
      setEmailPreferences(emailPreferences);
      toast.error('Failed to update email preferences');
    } finally {
      setEmailSaving(false);
    }
  };

  if (loading && !profileError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <p role="status" className="text-gray-500">
          Loading your account…
        </p>
      </div>
    );
  }

  if (!profile) {
    return (
      <main className="min-h-screen bg-gray-50 px-4 py-12 dark:bg-gray-900">
        <section
          className="mx-auto max-w-2xl rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800"
          aria-busy={loading}
        >
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Account</h1>
          <div role="alert" className="mt-4 text-gray-700 dark:text-gray-200">
            <h2 className="font-semibold">We couldn’t load your account</h2>
            <p className="mt-2">
              Check your connection and try again. You can also return to your canvas or email us for help.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => setProfileAttempt((attempt) => attempt + 1)}
              className="min-h-11 min-w-11 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {loading ? 'Trying again…' : 'Try loading account again'}
            </button>
            <Link
              to="/canvas"
              className="inline-flex min-h-11 items-center px-3 text-brand-700 underline dark:text-brand-300"
            >
              Back to canvas
            </Link>
            <a
              href="mailto:support@qualcanvas.com"
              className="inline-flex min-h-11 items-center px-3 text-brand-700 underline dark:text-brand-300"
            >
              Email for help
            </a>
          </div>
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">
            We reply within two working days. Please don’t email passwords or sensitive research data.
          </p>
        </section>
      </main>
    );
  }

  const planLabel =
    profile.user.plan === 'free'
      ? 'Free'
      : profile.user.plan === 'student'
        ? 'Student'
        : profile.user.plan === 'pro'
          ? 'Pro'
          : 'Team';
  const isEmailAuth = profile.authType === 'email';

  if (profile.accessReview) {
    return <AccessReview review={profile.accessReview} onDone={() => setProfileAttempt((attempt) => attempt + 1)} />;
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t('account.title')}</h1>
          <Link to="/canvas" className="text-sm text-brand-600 dark:text-brand-400 hover:underline">
            Back to canvas
          </Link>
        </div>

        {showWelcome && (
          <div
            className="mb-6 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl flex items-start gap-3 animate-slide-down cursor-pointer"
            onClick={() => setShowWelcome(false)}
            role="status"
          >
            <svg
              className="w-6 h-6 text-green-600 dark:text-green-400 flex-shrink-0 mt-0.5"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.745 3.745 0 011.043 3.296A3.745 3.745 0 0121 12z"
              />
            </svg>
            <div>
              <p className="font-semibold text-green-800 dark:text-green-200">Welcome to Pro!</p>
              <p className="text-sm text-green-700 dark:text-green-300 mt-0.5">
                You now have unlimited canvases, all analysis tools, and more. Click to dismiss.
              </p>
            </div>
          </div>
        )}

        {/* Edit Profile */}
        <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
          <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-4">
            {t('account.profile')}
          </h2>
          {isEmailAuth ? (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="account-name"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  {t('account.name')}
                </label>
                <input
                  id="account-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="account-email"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  Email
                  {profile.user.emailVerified !== undefined && (
                    <>
                      <span
                        className={`ml-2 text-xs font-normal ${profile.user.emailVerified ? 'text-green-600 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}
                      >
                        {profile.user.emailVerified ? 'Verified' : 'Unverified'}
                      </span>
                      {!profile.user.emailVerified && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              // Use the dedicated resend endpoint — updateProfile treats any
                              // email as a change (clears the session, sends no email).
                              await authApi.resendVerification();
                              toast.success('Verification email sent');
                            } catch {
                              toast.error('Failed to send verification email');
                            }
                          }}
                          className="ml-2 text-xs text-brand-600 dark:text-brand-400 hover:underline font-normal"
                        >
                          Resend verification
                        </button>
                      )}
                    </>
                  )}
                </label>
                <input
                  id="account-email"
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:border-transparent text-sm"
                />
              </div>
              <button
                onClick={handleSaveProfile}
                disabled={savingProfile}
                className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
              >
                {savingProfile ? t('common.loading') : t('account.saveChanges')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-sm text-gray-600 dark:text-gray-400">Name</span>
                <span className="text-sm font-medium text-gray-900 dark:text-white">{profile.user.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sm text-gray-600 dark:text-gray-400">Account type</span>
                <span className="text-sm font-medium text-gray-900 dark:text-white">Access Code (Legacy)</span>
              </div>
              <div className="mt-4 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg space-y-3">
                <p className="text-sm text-amber-800 dark:text-amber-200">
                  Add an email to secure your account and access billing features.
                </p>
                {!showLinkForm ? (
                  <button
                    type="button"
                    onClick={() => setShowLinkForm(true)}
                    className="text-sm font-medium text-brand-700 dark:text-brand-300 hover:underline"
                  >
                    Link an email →
                  </button>
                ) : (
                  <form onSubmit={handleLinkEmail} className="space-y-3 pt-1">
                    <div>
                      <label
                        htmlFor="link-email"
                        className="block text-xs font-medium text-amber-900 dark:text-amber-100 mb-1"
                      >
                        Email
                        <span aria-hidden="true" className="ml-0.5 text-red-500">
                          *
                        </span>
                      </label>
                      <input
                        id="link-email"
                        type="email"
                        value={linkEmail}
                        onChange={(e) => setLinkEmail(e.target.value)}
                        placeholder="you@university.edu"
                        autoComplete="email"
                        required
                        className="w-full px-3 py-2 border border-amber-300 dark:border-amber-700 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="link-password"
                        className="block text-xs font-medium text-amber-900 dark:text-amber-100 mb-1"
                      >
                        Password
                        <span aria-hidden="true" className="ml-0.5 text-red-500">
                          *
                        </span>
                        <span className="ml-2 font-normal text-amber-700 dark:text-amber-300">(min 12 characters)</span>
                      </label>
                      <input
                        id="link-password"
                        type="password"
                        value={linkPassword}
                        onChange={(e) => setLinkPassword(e.target.value)}
                        autoComplete="new-password"
                        required
                        minLength={12}
                        className="w-full px-3 py-2 border border-amber-300 dark:border-amber-700 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="link-name"
                        className="block text-xs font-medium text-amber-900 dark:text-amber-100 mb-1"
                      >
                        Name <span className="font-normal text-amber-700 dark:text-amber-300">(optional)</span>
                      </label>
                      <input
                        id="link-name"
                        type="text"
                        value={linkName}
                        onChange={(e) => setLinkName(e.target.value)}
                        placeholder={profile.user.name}
                        autoComplete="name"
                        className="w-full px-3 py-2 border border-amber-300 dark:border-amber-700 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                      />
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={linking}
                        className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
                      >
                        {linking ? 'Linking...' : 'Link Email'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowLinkForm(false);
                          setLinkEmail('');
                          setLinkPassword('');
                          setLinkName('');
                        }}
                        className="px-3 py-2 text-sm text-amber-900 dark:text-amber-100 hover:underline"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Plan & Subscription */}
        <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
          <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-4">
            {t('account.planSection')}
          </h2>
          <div className="flex items-center justify-between mb-4">
            <span
              className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-full ${
                profile.user.plan === 'free'
                  ? 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                  : 'bg-brand-100 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
              }`}
            >
              {planLabel}
            </span>
            {profile.user.plan === 'free' && (
              <Link to="/pricing" className="text-sm text-brand-600 dark:text-brand-400 hover:underline font-medium">
                Upgrade
              </Link>
            )}
          </div>
          {profile.subscription && (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600 dark:text-gray-400">Status</span>
                <span
                  className={`font-medium ${
                    profile.subscription.status === 'active'
                      ? 'text-green-600 dark:text-green-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {profile.subscription.status}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600 dark:text-gray-400">Next billing date</span>
                <span className="text-gray-900 dark:text-white">
                  {new Date(profile.subscription.currentPeriodEnd).toLocaleDateString()}
                </span>
              </div>
              {profile.subscription.cancelAtPeriodEnd && (
                <p className="text-amber-600 dark:text-amber-400 text-xs">Cancels at end of billing period</p>
              )}
              <button
                onClick={handleManageBilling}
                className="mt-2 text-sm text-brand-600 dark:text-brand-400 hover:underline"
              >
                Manage subscription
              </button>
            </div>
          )}
        </div>

        {/* Seats (Pro/Team are billed per coder; viewers are free) */}
        {isEmailAuth && <SeatsPanel />}

        {/* Usage */}
        {profile.usage && (
          <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
            <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-4">
              {t('account.usageSection')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(() => {
                // The usage numbers from /auth/me are ACCOUNT-WIDE totals, but
                // only maxCanvases and maxShares are account-wide caps —
                // transcripts and codes are capped PER CANVAS. Dividing an
                // account total by a per-canvas cap is what used to show a
                // compliant Free user 100% red on everything, on top of the
                // caps themselves being the retired pre-2026 numbers.
                // Meter against the plan the SERVER enforces. resolveRequestPlan
                // uses the trial overlay, so metering a trialing free user
                // against Free caps shows them 2/2 in red while the server
                // still lets them create - the same class of contradiction as
                // the stale limits above.
                const limits = getFrontendPlanLimits(profile.user.effectivePlan ?? profile.user.plan);
                const items: {
                  key: string;
                  label: string;
                  value: number;
                  /** Account-wide cap this value can honestly be metered against. */
                  max: number | null;
                  /** Per-canvas cap, surfaced as a hint rather than a meter. */
                  perCanvas: number | null;
                }[] = [
                  {
                    key: 'canvases',
                    label: 'Canvases',
                    value: profile.usage.canvasCount,
                    max: limits.maxCanvases,
                    perCanvas: null,
                  },
                  {
                    key: 'transcripts',
                    label: 'Transcripts',
                    value: profile.usage.totalTranscripts,
                    max: null,
                    perCanvas: limits.maxTranscriptsPerCanvas,
                  },
                  {
                    key: 'codes',
                    label: 'Codes',
                    value: profile.usage.totalCodes,
                    max: null,
                    perCanvas: limits.maxCodesPerCanvas,
                  },
                  {
                    key: 'shares',
                    label: 'Share codes',
                    value: profile.usage.totalShares,
                    max: limits.maxShares,
                    perCanvas: null,
                  },
                ];
                return items.map((item) => (
                  <div key={item.key} className="text-center p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                    <p
                      className="text-2xl font-bold text-gray-900 dark:text-white"
                      data-testid={`usage-${item.key}-value`}
                    >
                      {item.max !== null ? `${item.value}/${item.max}` : item.value}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{item.label}</p>
                    {item.perCanvas !== null && (
                      <p
                        className="text-[10px] text-gray-500 dark:text-gray-400"
                        data-testid={`usage-${item.key}-hint`}
                      >
                        {item.perCanvas} per canvas
                      </p>
                    )}
                    {item.max !== null && item.max > 0 && (
                      <div className="mt-2 h-1.5 bg-gray-200 dark:bg-gray-600 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            item.value / item.max >= 0.8
                              ? 'bg-red-500'
                              : item.value / item.max >= 0.5
                                ? 'bg-amber-500'
                                : 'bg-green-500'
                          }`}
                          style={{ width: `${Math.min(100, (item.value / item.max) * 100)}%` }}
                        />
                      </div>
                    )}
                  </div>
                ));
              })()}
            </div>
          </div>
        )}

        {/* AI Settings — the researcher's own AI account (never a key we pay for) */}
        {isEmailAuth && <AiAccountSection />}

        {/* Change Password */}
        {isEmailAuth && (
          <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
            <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-4">
              {t('account.changePassword')}
            </h2>
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label
                  htmlFor="account-current-password"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  Current password
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="account-current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                />
              </div>
              <div>
                <label
                  htmlFor="account-new-password"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  New password
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                  <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">(min 12 characters)</span>
                </label>
                <input
                  id="account-new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                  minLength={12}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                />
              </div>
              <div>
                <label
                  htmlFor="account-confirm-password"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  Confirm new password
                  <span aria-hidden="true" className="ml-0.5 text-red-500">
                    *
                  </span>
                </label>
                <input
                  id="account-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                  minLength={12}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                />
              </div>
              <button
                type="submit"
                disabled={savingPassword}
                className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
              >
                {savingPassword ? 'Changing...' : 'Change Password'}
              </button>
            </form>
          </div>
        )}

        {/* Scheduled Reports */}
        {isEmailAuth && (
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white uppercase tracking-wider mb-4">
              Scheduled Reports
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
              Receive periodic email reports summarizing your coding activity, code frequencies, and collaborator
              updates.
            </p>

            {profile.user.emailVerified === false && (
              <p role="status" className="mb-4 text-sm text-amber-700 dark:text-amber-400">
                Confirm your email first.
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await authApi.resendVerification();
                      toast.success('Verification email sent');
                    } catch {
                      toast.error('Failed to send verification email');
                    }
                  }}
                  className="ml-2 text-xs text-brand-600 dark:text-brand-400 hover:underline font-normal"
                >
                  Resend verification
                </button>
              </p>
            )}

            {scheduleStatus === 'loading' ? (
              <p role="status" className="mb-4 text-sm text-gray-600 dark:text-gray-300">
                Loading report schedules…
              </p>
            ) : scheduleStatus === 'error' ? (
              <div className="mb-4">
                <p role="alert" className="text-sm text-gray-700 dark:text-gray-200">
                  We couldn’t load your report schedules. Check your connection and try again before adding another
                  schedule.
                </p>
                <button
                  type="button"
                  onClick={() => setScheduleAttempt((attempt) => attempt + 1)}
                  className="mt-3 min-h-11 min-w-11 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium dark:border-gray-600"
                >
                  Try loading schedules again
                </button>
              </div>
            ) : reportSchedules.length > 0 ? (
              <div className="space-y-3 mb-4">
                {reportSchedules.map((schedule) => (
                  <div
                    key={schedule.id}
                    className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-750 rounded-lg"
                  >
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={schedule.enabled}
                        aria-label={`Send the ${schedule.frequency} report`}
                        onClick={() => handleToggleSchedule(schedule.id, !schedule.enabled)}
                        className={`relative w-10 h-5 rounded-full transition-colors ${schedule.enabled ? 'bg-brand-600' : 'bg-gray-300 dark:bg-gray-600'}`}
                      >
                        <span
                          className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${schedule.enabled ? 'left-5' : 'left-0.5'}`}
                        />
                      </button>
                      <span className="text-sm text-gray-700 dark:text-gray-300 capitalize">
                        {schedule.frequency} report
                        {schedule.lastSent && (
                          <span className="text-xs text-gray-400 ml-2">
                            Last sent: {new Date(schedule.lastSent).toLocaleDateString()}
                          </span>
                        )}
                      </span>
                    </div>
                    <button
                      onClick={() => handleDeleteSchedule(schedule.id)}
                      className="text-gray-400 hover:text-red-500 transition-colors"
                      title="Remove schedule"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                        />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 italic">No report schedules configured.</p>
            )}

            <div className="flex items-center gap-3">
              {/* No visible caption to associate, so name it directly rather
                  than leaving a select that announces only "combo box". */}
              <select
                aria-label="Report frequency"
                value={reportFrequency}
                onChange={(e) => setReportFrequency(e.target.value)}
                className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
              <button
                onClick={handleCreateSchedule}
                disabled={reportSaving || scheduleStatus !== 'ready'}
                className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
              >
                {reportSaving ? 'Creating...' : 'Add Schedule'}
              </button>
              <button
                onClick={handleGenerateReport}
                disabled={reportGenerating}
                className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 text-sm font-medium rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                {reportGenerating ? 'Generating...' : 'Preview report'}
              </button>
            </div>
          </div>
        )}

        {/* Email Preferences */}
        {isEmailAuth && emailPreferences && (
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white uppercase tracking-wider">
                  Email Preferences
                </h2>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">
                  Choose which engagement emails QualCanvas can send. Critical account emails like password resets are
                  not affected.
                </p>
              </div>
              {emailSaving && <span className="text-xs text-gray-400">Saving...</span>}
            </div>

            {profile.user.emailVerified === false && (
              <p role="status" className="mb-4 text-sm text-amber-700 dark:text-amber-400">
                Confirm your email first.
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await authApi.resendVerification();
                      toast.success('Verification email sent');
                    } catch {
                      toast.error('Failed to send verification email');
                    }
                  }}
                  className="ml-2 text-xs text-brand-600 dark:text-brand-400 hover:underline font-normal"
                >
                  Resend verification
                </button>
              </p>
            )}

            <div className="space-y-3">
              {[
                {
                  key: 'lifecycle' as const,
                  title: 'Lifecycle onboarding',
                  description: 'Welcome messages and timed getting-started guidance after signup.',
                },
                {
                  key: 'trainingTips' as const,
                  title: 'Training and course tips',
                  description: 'Help with training documents, coding quality, methods, and practical workflows.',
                },
                {
                  key: 'inactivityNudges' as const,
                  title: 'Inactivity reminders',
                  description: 'Gentle prompts when a project has gone quiet for a while.',
                },
                {
                  key: 'productUpdates' as const,
                  title: 'Product updates',
                  description: 'New features, improvements, and relevant announcements.',
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-4 rounded-lg bg-gray-50 dark:bg-gray-750 px-3 py-3"
                >
                  <div>
                    <p className="text-sm font-medium text-gray-900 dark:text-white">{item.title}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{item.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEmailPreferenceChange(item.key, !emailPreferences[item.key])}
                    disabled={emailSaving}
                    className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-60 ${emailPreferences[item.key] ? 'bg-brand-600' : 'bg-gray-300 dark:bg-gray-600'}`}
                    aria-pressed={emailPreferences[item.key]}
                    aria-label={`Toggle ${item.title}`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${emailPreferences[item.key] ? 'left-5' : 'left-0.5'}`}
                    />
                  </button>
                </div>
              ))}
            </div>

            {emailPreferences.unsubscribedAt && (
              <p className="mt-4 text-xs text-amber-700 dark:text-amber-300">
                You are currently unsubscribed from all engagement emails. Re-enable any category above to subscribe
                again.
              </p>
            )}
          </div>
        )}

        {isEmailAuth && (
          <section className="mb-6 rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-700 dark:text-gray-200">
              Your data
            </h2>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              Download a portable JSON archive of your account, canvases, research content, and audit history.
            </p>
            <button
              type="button"
              onClick={handleExportAccount}
              disabled={exportingAccount}
              className="mt-4 rounded-lg border border-brand-300 px-4 py-2 text-sm font-medium text-brand-700 transition-colors hover:bg-brand-50 disabled:opacity-50 dark:border-brand-700 dark:text-brand-300 dark:hover:bg-brand-900/20"
            >
              {exportingAccount ? 'Preparing export…' : 'Download account export'}
            </button>
          </section>
        )}

        {/* Legacy provider credentials. Retired capability, erasure only —
            mounted here so a user can actually reach and delete anything an
            earlier build stored for them. Not gated on plan. */}
        {isEmailAuth && (
          <section className="mb-6 rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800">
            <IntegrationSettingsPanel />
          </section>
        )}

        <button
          onClick={handleLogout}
          className="w-full py-3 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium text-sm transition-colors mb-6"
        >
          Sign Out
        </button>

        {/* Danger Zone */}
        {isEmailAuth && (
          <div className="bg-white dark:bg-gray-800 rounded-xl ring-2 ring-red-200 dark:ring-red-900/50 p-6">
            <h2 className="text-sm font-semibold text-red-600 dark:text-red-400 uppercase tracking-wider mb-2">
              {t('account.dangerZone')}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
              Permanently delete your account and all associated data. This action cannot be undone.
            </p>
            {!showDeleteConfirm ? (
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="px-4 py-2 border border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-sm font-medium transition-colors"
              >
                Delete Account
              </button>
            ) : (
              <div className="space-y-3 p-4 bg-red-50 dark:bg-red-900/10 rounded-lg">
                <p className="text-sm text-red-700 dark:text-red-300 font-medium">
                  {profile.user.hasPassword === false
                    ? 'Enter your account email to confirm account deletion:'
                    : 'Enter your password to confirm account deletion:'}
                </p>
                <input
                  type={profile.user.hasPassword === false ? 'email' : 'password'}
                  placeholder={profile.user.hasPassword === false ? profile.user.email : 'Your password'}
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className="w-full px-3 py-2 border border-red-300 dark:border-red-700 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-red-500 focus:border-transparent"
                />
                {(profile.usage?.legacyCanvasCount ?? 0) > 0 && (
                  <label className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300">
                    <input
                      type="checkbox"
                      checked={deleteLegacyCanvases}
                      onChange={(e) => setDeleteLegacyCanvases(e.target.checked)}
                      className="mt-0.5"
                      data-testid="delete-legacy-canvases"
                    />
                    <span>
                      Also delete {profile.usage?.legacyCanvasCount} canvas
                      {(profile.usage?.legacyCanvasCount ?? 0) === 1 ? '' : 'es'} created with your access code.
                      <span className="block text-xs opacity-80">
                        These are not removed with your account. Leave this unticked to keep them reachable with the
                        original access code.
                      </span>
                    </span>
                  </label>
                )}
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowDeleteConfirm(false);
                      setDeletePassword('');
                      setDeleteLegacyCanvases(false);
                    }}
                    className="flex-1 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleDeleteAccount}
                    disabled={deleting || !deletePassword}
                    className="flex-1 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
                  >
                    {deleting ? 'Deleting...' : 'Delete Forever'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {pendingProfileUpdate && (
        <ConfirmDialog
          title="Change email address?"
          message="Changing your email signs you out so you can verify the new address and log back in."
          confirmLabel="Change email"
          onConfirm={() => submitProfileUpdate(pendingProfileUpdate, true)}
          onCancel={() => setPendingProfileUpdate(null)}
        />
      )}
    </main>
  );
}
