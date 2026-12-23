import { useState, useEffect, useCallback, useMemo } from 'react';
import { usePageMeta } from '../hooks/usePageMeta';
import { adminApi } from '../services/api';
import ActivationTab from '../components/admin/ActivationTab';
import ConfirmDialog from '../components/canvas/ConfirmDialog';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';

// ─── Types ───

interface DashboardData {
  totalUsers: number;
  activeUsers: number;
  newSignups7d: number;
  mrr: number;
  // Backend returns plan distribution as a { [plan]: count } map and features
  // with a `count` field — keep these in sync with adminRoutes.ts /dashboard.
  planDistribution: Record<string, number>;
  topFeatures: { name: string; source?: string; count: number }[];
  errorCount24h: number;
}

interface AdminUser {
  id: string;
  email: string;
  name: string;
  plan: string;
  signupDate: string;
  status: string;
}

interface UserDetail extends AdminUser {
  lastLogin?: string;
  canvasCount?: number;
  transcriptCount?: number;
  authType?: string;
}

// Shape of GET /api/admin/billing (apps/backend/src/routes/adminRoutes.ts).
export interface BillingData {
  mrr: number;
  arr: number;
  totalPaying: number;
  /** Active rows with no Stripe subscription (hand-written "comp_..." Team rows). */
  totalComplimentary?: number;
  totalFree: number;
  /** Fraction, e.g. 0.05 = 5%. */
  churnRate30d: number;
  planBreakdown: { plan: string; count: number; revenue: number }[];
  recentTransactions: {
    id: string;
    userEmail: string;
    plan: string;
    status: string;
    complimentary?: boolean;
    updatedAt: string;
  }[];
}

interface HealthData {
  status: 'healthy' | 'degraded' | 'down';
  uptime: string;
  dbResponseTime: number;
  memoryUsage: { used: number; total: number };
  version: string;
}

interface ActivityEntry {
  id: string;
  timestamp: string;
  user: string;
  action: string;
  details: string;
}

interface FeatureEntry {
  name: string;
  totalUses: number;
  uniqueUsers: number;
  lastUsed: string;
}

interface EmailStats {
  campaigns: number;
  accepted: number;
  delivered: number;
  failed: number;
  skipped: number;
  unsubscribed: number;
}

interface EmailCampaign {
  id: string;
  title: string;
  subject: string;
  audience: string;
  status: string;
  createdAt: string;
  sentAt: string | null;
  _count?: { deliveries: number; newsletterDeliveries: number };
}

interface PilotFeedbackEntry {
  id: string;
  participantRole: string;
  sector: string | null;
  productExperience: string;
  taskResults: { taskId: string; outcome: string }[];
  hardestStep: string | null;
  missingFeature: string | null;
  adoptionBlocker: string | null;
  recommendationScore: number;
  contactEmail: string | null;
  consentToContact: boolean;
  createdAt: string;
}

interface PilotFeedbackData {
  entries: PilotFeedbackEntry[];
  total: number;
  averageRecommendationScore: number | null;
  roles: Record<string, number>;
  taskOutcomes: Record<string, Record<string, number>>;
  page: number;
  limit: number;
}

type TabId = 'dashboard' | 'activation' | 'users' | 'billing' | 'health' | 'activity' | 'features' | 'pilot' | 'emails';

const TABS: { id: TabId; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'activation', label: 'Activation' },
  { id: 'users', label: 'Users' },
  { id: 'billing', label: 'Billing' },
  { id: 'health', label: 'Health' },
  { id: 'activity', label: 'Activity' },
  { id: 'features', label: 'Features' },
  { id: 'pilot', label: 'Pilot feedback' },
  { id: 'emails', label: 'Emails' },
];

const PIE_COLORS = ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4'];

const AUTO_REFRESH_MS = 60_000;

// ─── Admin Key Gate ───

function AdminKeyGate({ onAuthenticated }: { onAuthenticated: (key: string) => void }) {
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  // Check sessionStorage on mount
  useEffect(() => {
    const stored = sessionStorage.getItem('admin-api-key');
    if (stored) {
      verifyKey(stored);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verifyKey = async (apiKey: string) => {
    setChecking(true);
    setError('');
    try {
      await adminApi.getHealth(apiKey);
      sessionStorage.setItem('admin-api-key', apiKey);
      onAuthenticated(apiKey);
    } catch {
      sessionStorage.removeItem('admin-api-key');
      setError('Access Denied — invalid admin key.');
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (key.trim()) verifyKey(key.trim());
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
      <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-xl shadow-lg p-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Admin Portal</h1>
        <p className="text-gray-500 dark:text-gray-400 mb-6 text-sm">Enter your admin API key to continue.</p>
        <form onSubmit={handleSubmit}>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="Admin API Key"
            className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none mb-3"
            autoFocus
          />
          {error && <p className="text-red-500 text-sm mb-3">{error}</p>}
          <button
            type="submit"
            disabled={checking || !key.trim()}
            className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-medium rounded-lg transition-colors"
          >
            {checking ? 'Verifying...' : 'Access Admin Portal'}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Stat Card ───

function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
      <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
      <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{value}</p>
      {sub && <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">{sub}</p>}
    </div>
  );
}

// ─── Pagination ───

function Pagination({
  page,
  totalPages,
  total,
  onPrev,
  onNext,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex items-center justify-between mt-4">
      <span className="text-sm text-gray-500 dark:text-gray-400">
        Page {page} of {totalPages} ({total} total)
      </span>
      <div className="flex gap-2">
        <button
          onClick={onPrev}
          disabled={page <= 1}
          className="px-3 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded disabled:opacity-40 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300"
        >
          Prev
        </button>
        <button
          onClick={onNext}
          disabled={page >= totalPages}
          className="px-3 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded disabled:opacity-40 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300"
        >
          Next
        </button>
      </div>
    </div>
  );
}

// ─── Dashboard Tab ───

export function DashboardTab({ adminKey }: { adminKey: string }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getDashboard(adminKey);
      setData(res.data.data);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    load();
    const t = setInterval(load, AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  if (loading) return <LoadingSpinner />;
  if (!data) return <ErrorMessage message="Failed to load dashboard data." />;

  // Backend sends planDistribution as a { plan: count } map; recharts needs an array.
  const planChartData = Object.entries(data.planDistribution ?? {}).map(([name, value]) => ({
    name,
    value,
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Users" value={(data.totalUsers ?? 0).toLocaleString()} />
        <StatCard label="Active Users" value={(data.activeUsers ?? 0).toLocaleString()} />
        <StatCard label="New Signups (7d)" value={(data.newSignups7d ?? 0).toLocaleString()} />
        <StatCard
          label="MRR"
          value={`$${(data.mrr ?? 0).toLocaleString()}`}
          sub={
            data.errorCount24h > 0
              ? `${data.errorCount24h} ${data.errorCount24h === 1 ? 'error' : 'errors'}`
              : undefined
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Plan Distribution */}
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Plan Distribution</h3>
          <ResponsiveContainer width="100%" height={250}>
            <PieChart>
              <Pie
                data={planChartData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                outerRadius={90}
                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
              >
                {planChartData.map((_entry, i) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {/* Top Features */}
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Top Features</h3>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={data.topFeatures ?? []}>
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis />
              <Tooltip />
              <Bar dataKey="count" fill="#6366f1" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {data.errorCount24h > 0 && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-6 h-6 bg-red-500 text-white text-xs font-bold rounded-full">
            {data.errorCount24h}
          </span>
          <span className="text-red-700 dark:text-red-300 text-sm">
            Recent errors detected. Check Health tab for details.
          </span>
        </div>
      )}
    </div>
  );
}

// ─── Users Tab ───

export function UsersTab({ adminKey }: { adminKey: string }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [userDetail, setUserDetail] = useState<UserDetail | null>(null);
  const [sortField, setSortField] = useState<'email' | 'name' | 'plan' | 'signupDate' | 'status'>('signupDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const perPage = 20;

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await adminApi.getUsers(adminKey, { page, perPage, search, sortField, sortDir });
      setUsers(res.data.data.users);
      setTotal(res.data.data.total);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [adminKey, page, search, sortField, sortDir]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / perPage));

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const toggleExpand = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      setUserDetail(null);
      return;
    }
    setExpandedId(id);
    try {
      const res = await adminApi.getUserDetail(adminKey, id);
      setUserDetail(res.data.data);
    } catch {
      setUserDetail(null);
    }
  };

  const SortArrow = ({ field }: { field: typeof sortField }) =>
    sortField === field ? <span className="ml-1">{sortDir === 'asc' ? '\u25B2' : '\u25BC'}</span> : null;

  return (
    <div className="space-y-4">
      <input
        type="text"
        placeholder="Search by email or name..."
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(1);
        }}
        className="w-full max-w-md px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
      />

      {loading ? (
        <LoadingSpinner />
      ) : error ? (
        <div className="text-center py-12">
          <ErrorMessage message="Couldn't load users." />
          <button onClick={load} className="text-indigo-600 underline">
            Try again
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400">
                {(['email', 'name', 'plan', 'signupDate', 'status'] as const).map((f) => (
                  <th
                    key={f}
                    onClick={() => handleSort(f)}
                    className="py-2 px-3 font-medium cursor-pointer hover:text-gray-700 dark:hover:text-gray-200 select-none"
                  >
                    {f === 'signupDate' ? 'Signed Up' : f.charAt(0).toUpperCase() + f.slice(1)}
                    <SortArrow field={f} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <UserRow
                  key={u.id}
                  user={u}
                  expanded={expandedId === u.id}
                  detail={expandedId === u.id ? userDetail : null}
                  onClick={() => toggleExpand(u.id)}
                />
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-gray-400">
                    No users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        total={total}
        onPrev={() => setPage((p) => Math.max(1, p - 1))}
        onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
      />
    </div>
  );
}

function UserRow({
  user,
  expanded,
  detail,
  onClick,
}: {
  user: AdminUser;
  expanded: boolean;
  detail: UserDetail | null;
  onClick: () => void;
}) {
  const planBadge = (plan: string) => {
    const colors: Record<string, string> = {
      free: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
      pro: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
      team: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
    };
    return colors[plan.toLowerCase()] || colors.free;
  };

  return (
    <>
      <tr
        onClick={onClick}
        className="border-b border-gray-100 dark:border-gray-700/50 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
      >
        <td className="py-2 px-3 text-gray-900 dark:text-white">{user.email}</td>
        <td className="py-2 px-3 text-gray-700 dark:text-gray-300">{user.name}</td>
        <td className="py-2 px-3">
          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${planBadge(user.plan)}`}>{user.plan}</span>
        </td>
        <td className="py-2 px-3 text-gray-500 dark:text-gray-400">{new Date(user.signupDate).toLocaleDateString()}</td>
        <td className="py-2 px-3">
          <span
            className={`inline-block w-2 h-2 rounded-full mr-1.5 ${user.status === 'active' ? 'bg-green-500' : 'bg-gray-400'}`}
          />
          <span className="text-gray-600 dark:text-gray-400">{user.status}</span>
        </td>
      </tr>
      {expanded && (
        <tr className="bg-gray-50 dark:bg-gray-800/30">
          <td colSpan={5} className="py-3 px-6">
            {detail ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                <div>
                  <span className="text-gray-500 dark:text-gray-400">Auth:</span>{' '}
                  <span className="text-gray-900 dark:text-white">{detail.authType || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-gray-500 dark:text-gray-400">Last Login:</span>{' '}
                  <span className="text-gray-900 dark:text-white">
                    {detail.lastLogin ? new Date(detail.lastLogin).toLocaleString() : 'Never'}
                  </span>
                </div>
                <div>
                  <span className="text-gray-500 dark:text-gray-400">Canvases:</span>{' '}
                  <span className="text-gray-900 dark:text-white">{detail.canvasCount ?? 0}</span>
                </div>
                <div>
                  <span className="text-gray-500 dark:text-gray-400">Transcripts:</span>{' '}
                  <span className="text-gray-900 dark:text-white">{detail.transcriptCount ?? 0}</span>
                </div>
              </div>
            ) : (
              <span className="text-gray-400 text-sm">Loading details...</span>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

// ─── Billing Tab ───

export function BillingTab({ adminKey }: { adminKey: string }) {
  const [data, setData] = useState<BillingData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getBilling(adminKey);
      setData(res.data.data);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    load();
    const t = setInterval(load, AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  if (loading) return <LoadingSpinner />;
  if (!data) return <ErrorMessage message="Failed to load billing data." />;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="MRR" value={`$${(data.mrr ?? 0).toLocaleString()}`} />
        <StatCard label="ARR" value={`$${(data.arr ?? 0).toLocaleString()}`} />
        <StatCard
          label="Paying"
          value={String(data.totalPaying ?? 0)}
          sub={`${data.totalComplimentary ?? 0} complimentary (not billed)`}
        />
        <StatCard
          label="Churn Rate (30d)"
          value={`${((data.churnRate30d ?? 0) * 100).toFixed(1)}%`}
          sub={(data.churnRate30d ?? 0) * 100 > 5 ? 'Above target' : 'On track'}
        />
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Plan Breakdown</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400">
                <th className="py-2 px-3 font-medium">Plan</th>
                <th className="py-2 px-3 font-medium">Users</th>
                <th className="py-2 px-3 font-medium">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {(data.planBreakdown ?? []).map((p) => (
                <tr key={p.plan} className="border-b border-gray-100 dark:border-gray-700/50">
                  <td className="py-2 px-3 text-gray-900 dark:text-white font-medium">{p.plan}</td>
                  <td className="py-2 px-3 text-gray-700 dark:text-gray-300">{p.count}</td>
                  <td className="py-2 px-3 text-gray-700 dark:text-gray-300">${p.revenue.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Recent Subscription Changes</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400">
                <th className="py-2 px-3 font-medium">Updated</th>
                <th className="py-2 px-3 font-medium">Email</th>
                <th className="py-2 px-3 font-medium">Plan</th>
                <th className="py-2 px-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {(data.recentTransactions ?? []).map((tx) => (
                <tr key={tx.id} className="border-b border-gray-100 dark:border-gray-700/50">
                  <td className="py-2 px-3 text-gray-500 dark:text-gray-400">
                    {new Date(tx.updatedAt).toLocaleDateString()}
                  </td>
                  <td className="py-2 px-3 text-gray-900 dark:text-white">{tx.userEmail}</td>
                  <td className="py-2 px-3 text-gray-700 dark:text-gray-300">{tx.plan}</td>
                  <td className="py-2 px-3 text-gray-700 dark:text-gray-300">
                    {tx.complimentary ? 'Complimentary (not billed)' : tx.status}
                  </td>
                </tr>
              ))}
              {(data.recentTransactions ?? []).length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-gray-400">
                    No recent subscription changes.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Health Tab ───

function HealthTab({ adminKey }: { adminKey: string }) {
  const [data, setData] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getHealth(adminKey);
      setData(res.data.data);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    load();
    const t = setInterval(load, AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  if (loading) return <LoadingSpinner />;
  if (!data) return <ErrorMessage message="Failed to load health data." />;

  const statusColor = { healthy: 'bg-green-500', degraded: 'bg-yellow-500', down: 'bg-red-500' }[data.status];
  const statusLabel = { healthy: 'Healthy', degraded: 'Degraded', down: 'Down' }[data.status];
  const memPct = data.memoryUsage.total > 0 ? ((data.memoryUsage.used / data.memoryUsage.total) * 100).toFixed(1) : '0';

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-6 flex items-center gap-4">
        <span className={`w-4 h-4 rounded-full ${statusColor}`} />
        <div>
          <p className="text-lg font-bold text-gray-900 dark:text-white">{statusLabel}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">System status</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Uptime" value={data.uptime} />
        <StatCard
          label="DB Response Time"
          value={`${data.dbResponseTime}ms`}
          sub={data.dbResponseTime > 200 ? 'Elevated' : 'Normal'}
        />
        <StatCard
          label="Memory Usage"
          value={`${memPct}%`}
          sub={`${(data.memoryUsage.used / 1024 / 1024).toFixed(0)} / ${(data.memoryUsage.total / 1024 / 1024).toFixed(0)} MB`}
        />
        <StatCard label="Version" value={data.version} />
      </div>
    </div>
  );
}

// ─── Activity Tab ───

function ActivityTab({ adminKey }: { adminKey: string }) {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [actionFilter, setActionFilter] = useState('');
  const perPage = 25;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getActivity(adminKey, { page, perPage, action: actionFilter || undefined });
      setEntries(res.data.data.entries);
      setTotal(res.data.data.total);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [adminKey, page, actionFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / perPage));

  // Derive unique action types from the first load
  const actionTypes = useMemo(() => {
    const set = new Set(entries.map((e) => e.action));
    return Array.from(set).sort();
  }, [entries]);

  return (
    <div className="space-y-4">
      <div className="flex gap-3 items-center">
        <select
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
        >
          <option value="">All actions</option>
          {actionTypes.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400">
                <th className="py-2 px-3 font-medium">Timestamp</th>
                <th className="py-2 px-3 font-medium">User</th>
                <th className="py-2 px-3 font-medium">Action</th>
                <th className="py-2 px-3 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-b border-gray-100 dark:border-gray-700/50">
                  <td className="py-2 px-3 text-gray-500 dark:text-gray-400 whitespace-nowrap">
                    {new Date(e.timestamp).toLocaleString()}
                  </td>
                  <td className="py-2 px-3 text-gray-900 dark:text-white">{e.user}</td>
                  <td className="py-2 px-3">
                    <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-medium">
                      {e.action}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-gray-600 dark:text-gray-400 max-w-xs truncate">{e.details}</td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-gray-400">
                    No activity logged.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        total={total}
        onPrev={() => setPage((p) => Math.max(1, p - 1))}
        onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
      />
    </div>
  );
}

// ─── Features Tab ───

function FeaturesTab({ adminKey }: { adminKey: string }) {
  const [features, setFeatures] = useState<FeatureEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getFeatures(adminKey);
      setFeatures(res.data.data);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    load();
    const t = setInterval(load, AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  if (loading) return <LoadingSpinner />;
  if (features.length === 0) return <ErrorMessage message="No feature usage data available." />;

  const chartData = [...features].sort((a, b) => b.totalUses - a.totalUses).slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Top Features</h3>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={chartData} layout="vertical">
            <XAxis type="number" />
            <YAxis dataKey="name" type="category" width={120} tick={{ fontSize: 11 }} />
            <Tooltip />
            <Bar dataKey="totalUses" fill="#6366f1" radius={[0, 4, 4, 0]} name="Total Uses" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl shadow p-5">
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Feature Usage</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400">
                <th className="py-2 px-3 font-medium">Feature</th>
                <th className="py-2 px-3 font-medium">Total Uses</th>
                <th className="py-2 px-3 font-medium">Unique Users</th>
                <th className="py-2 px-3 font-medium">Last Used</th>
              </tr>
            </thead>
            <tbody>
              {features.map((f) => (
                <tr key={f.name} className="border-b border-gray-100 dark:border-gray-700/50">
                  <td className="py-2 px-3 text-gray-900 dark:text-white font-medium">{f.name}</td>
                  <td className="py-2 px-3 text-gray-700 dark:text-gray-300">{f.totalUses.toLocaleString()}</td>
                  <td className="py-2 px-3 text-gray-700 dark:text-gray-300">{f.uniqueUsers.toLocaleString()}</td>
                  <td className="py-2 px-3 text-gray-500 dark:text-gray-400">
                    {new Date(f.lastUsed).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const PILOT_TASK_LABELS: Record<string, string> = {
  'create-project': 'Create project',
  'add-transcript': 'Add transcript',
  'code-passages': 'Code passages',
  'memo-analysis': 'Memo + analysis',
  export: 'Export',
};

function PilotFeedbackTab({ adminKey }: { adminKey: string }) {
  const [data, setData] = useState<PilotFeedbackData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const perPage = 25;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await adminApi.getPilotFeedback(adminKey, { page, limit: perPage });
      setData(response.data.data);
    } catch {
      setError('Failed to load pilot feedback');
    } finally {
      setLoading(false);
    }
  }, [adminKey, page]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingSpinner />;
  if (error || !data) return <ErrorMessage message={error || 'No pilot feedback data available.'} />;

  const totalPages = Math.max(1, Math.ceil(data.total / perPage));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Pilot responses" value={data.total} />
        <StatCard
          label="Average recommendation"
          value={data.averageRecommendationScore === null ? '—' : `${data.averageRecommendationScore.toFixed(1)} / 10`}
        />
        <StatCard label="Participant roles" value={Object.keys(data.roles).length} />
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl p-5 ring-1 ring-gray-200 dark:ring-gray-700">
        <h2 className="font-semibold text-gray-900 dark:text-white mb-4">Task outcomes</h2>
        {Object.keys(data.taskOutcomes).length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">No task outcomes yet.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            {Object.entries(PILOT_TASK_LABELS).map(([taskId, label]) => {
              const outcomes = data.taskOutcomes[taskId] || {};
              return (
                <div key={taskId} className="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
                  <p className="text-sm font-medium text-gray-900 dark:text-white">{label}</p>
                  <dl className="mt-3 space-y-1 text-xs text-gray-600 dark:text-gray-300">
                    <div className="flex justify-between">
                      <dt>Easy</dt>
                      <dd>{outcomes.easy || 0}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Difficult</dt>
                      <dd>{outcomes.difficult || 0}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Could not complete</dt>
                      <dd>{outcomes['not-completed'] || 0}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Not attempted</dt>
                      <dd>{outcomes['not-attempted'] || 0}</dd>
                    </div>
                  </dl>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-4">
        {data.entries.length === 0 ? (
          <div className="rounded-xl bg-white p-8 text-center text-gray-500 ring-1 ring-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:ring-gray-700">
            No pilot responses yet. Share <span className="font-mono">https://qualcanvas.com/pilot</span> with invited
            participants.
          </div>
        ) : (
          data.entries.map((entry) => (
            <article
              key={entry.id}
              className="rounded-xl bg-white p-5 ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-gray-900 dark:text-white">
                    {entry.participantRole.replaceAll('-', ' ')}
                    {entry.sector ? ` · ${entry.sector}` : ''}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {entry.productExperience.replaceAll('-', ' ')} · {new Date(entry.createdAt).toLocaleString()}
                  </p>
                </div>
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                  {entry.recommendationScore} / 10
                </span>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {entry.taskResults.map((result) => (
                  <span
                    key={result.taskId}
                    className="rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-700 dark:bg-gray-700 dark:text-gray-200"
                  >
                    {PILOT_TASK_LABELS[result.taskId] || result.taskId}: {result.outcome.replaceAll('-', ' ')}
                  </span>
                ))}
              </div>

              <dl className="mt-4 grid gap-3 text-sm md:grid-cols-3">
                <FeedbackAnswer label="Hardest step" value={entry.hardestStep} />
                <FeedbackAnswer label="Missing" value={entry.missingFeature} />
                <FeedbackAnswer label="Adoption blocker" value={entry.adoptionBlocker} />
              </dl>

              {entry.contactEmail && entry.consentToContact && (
                <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
                  Follow-up consent:{' '}
                  <a className="underline" href={`mailto:${entry.contactEmail}`}>
                    {entry.contactEmail}
                  </a>
                </p>
              )}
            </article>
          ))
        )}
      </div>

      <Pagination
        page={page}
        totalPages={totalPages}
        total={data.total}
        onPrev={() => setPage((current) => Math.max(1, current - 1))}
        onNext={() => setPage((current) => Math.min(totalPages, current + 1))}
      />
    </div>
  );
}

function FeedbackAnswer({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="font-medium text-gray-700 dark:text-gray-200">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap text-gray-600 dark:text-gray-400">{value || 'No answer'}</dd>
    </div>
  );
}

function EmailsTab({ adminKey }: { adminKey: string }) {
  const [stats, setStats] = useState<EmailStats | null>(null);
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [pendingSendId, setPendingSendId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [sendMessage, setSendMessage] = useState('');
  const [form, setForm] = useState({
    title: '',
    subject: '',
    previewText: '',
    bodyHtml: '',
    ctaLabel: '',
    ctaUrl: '',
    audience: 'all',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [statsRes, campaignsRes] = await Promise.all([
        adminApi.getEmailStats(adminKey),
        adminApi.getEmailCampaigns(adminKey),
      ]);
      setStats(statsRes.data.data);
      setCampaigns(campaignsRes.data.data);
    } catch {
      setError('Failed to load email system data');
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    load();
  }, [load]);

  const createCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await adminApi.createEmailCampaign(adminKey, {
        ...form,
        ctaLabel: form.ctaLabel || undefined,
        ctaUrl: form.ctaUrl || undefined,
        previewText: form.previewText || undefined,
      });
      setForm({ title: '', subject: '', previewText: '', bodyHtml: '', ctaLabel: '', ctaUrl: '', audience: 'all' });
      await load();
    } catch {
      setError('Failed to create campaign');
    }
  };

  const sendNow = (id: string) => {
    setPendingSendId(id);
  };

  const confirmSendNow = async () => {
    if (!pendingSendId) return;
    const id = pendingSendId;
    setPendingSendId(null);
    setSendingId(id);
    setError('');
    setSendMessage('');
    try {
      const response = await adminApi.sendEmailCampaign(adminKey, id);
      const result = response.data.data as { accepted: number; skipped: number; failed: number; remaining: number };
      setSendMessage(
        result.remaining > 0
          ? `Batch complete: ${result.accepted} provider-accepted, ${result.failed} failed, ${result.remaining} remaining. Send again to continue.`
          : `Campaign complete: ${result.accepted} provider-accepted, ${result.skipped} skipped, ${result.failed} failed.`,
      );
      await load();
    } catch {
      setError('Failed to send campaign');
    } finally {
      setSendingId(null);
    }
  };

  if (loading) return <LoadingSpinner />;
  if (error) return <ErrorMessage message={error} />;

  return (
    <div className="space-y-6">
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
          {[
            ['Campaigns', stats.campaigns],
            ['Accepted', stats.accepted],
            ['Delivered', stats.delivered],
            ['Failed', stats.failed],
            ['Skipped', stats.skipped],
            ['Unsubscribed', stats.unsubscribed],
          ].map(([label, value]) => (
            <div
              key={label}
              className="bg-white dark:bg-gray-800 rounded-xl p-4 ring-1 ring-gray-200 dark:ring-gray-700"
            >
              <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide">{label}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{value}</p>
            </div>
          ))}
        </div>
      )}

      <form
        onSubmit={createCampaign}
        className="bg-white dark:bg-gray-800 rounded-xl p-5 ring-1 ring-gray-200 dark:ring-gray-700 space-y-4"
      >
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Create Product Update</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Draft a one-off announcement. It sends only when you click Send and respects the selected audience&apos;s
            opt-outs.
          </p>
        </div>
        <div className="grid md:grid-cols-2 gap-3">
          <input
            className="px-3 py-2 rounded-lg border dark:bg-gray-900 dark:border-gray-700"
            placeholder="Campaign title"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            required
          />
          <input
            className="px-3 py-2 rounded-lg border dark:bg-gray-900 dark:border-gray-700"
            placeholder="Email subject"
            value={form.subject}
            onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
            required
          />
          <input
            className="px-3 py-2 rounded-lg border dark:bg-gray-900 dark:border-gray-700"
            placeholder="Preview text"
            value={form.previewText}
            onChange={(e) => setForm((f) => ({ ...f, previewText: e.target.value }))}
          />
          <select
            className="px-3 py-2 rounded-lg border dark:bg-gray-900 dark:border-gray-700"
            value={form.audience}
            onChange={(e) => setForm((f) => ({ ...f, audience: e.target.value }))}
          >
            <option value="all">All verified users and newsletter subscribers</option>
            <option value="newsletter">Newsletter subscribers only</option>
            <option value="free">Free users</option>
            <option value="pro">Pro users</option>
            <option value="team">Team users</option>
            <option value="inactive_14d">Inactive 14 days</option>
            <option value="inactive_30d">Inactive 30 days</option>
          </select>
          <input
            className="px-3 py-2 rounded-lg border dark:bg-gray-900 dark:border-gray-700"
            placeholder="CTA label"
            value={form.ctaLabel}
            onChange={(e) => setForm((f) => ({ ...f, ctaLabel: e.target.value }))}
          />
          <input
            className="px-3 py-2 rounded-lg border dark:bg-gray-900 dark:border-gray-700"
            placeholder="CTA URL"
            value={form.ctaUrl}
            onChange={(e) => setForm((f) => ({ ...f, ctaUrl: e.target.value }))}
          />
        </div>
        <textarea
          className="w-full min-h-36 px-3 py-2 rounded-lg border dark:bg-gray-900 dark:border-gray-700"
          placeholder="<p>Write the email body in simple HTML...</p>"
          value={form.bodyHtml}
          onChange={(e) => setForm((f) => ({ ...f, bodyHtml: e.target.value }))}
          required
        />
        <button className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700">
          Save Draft
        </button>
      </form>

      {sendMessage && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-200"
        >
          {sendMessage}
        </p>
      )}

      <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="font-semibold text-gray-900 dark:text-white">Campaigns</h2>
        </div>
        {campaigns.length === 0 ? (
          <p className="p-5 text-sm text-gray-500 dark:text-gray-400">No campaigns yet.</p>
        ) : (
          <div className="divide-y divide-gray-200 dark:divide-gray-700">
            {campaigns.map((campaign) => (
              <div key={campaign.id} className="p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <p className="font-medium text-gray-900 dark:text-white">{campaign.title}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{campaign.subject}</p>
                  <p className="text-xs text-gray-400 mt-1">
                    Audience: {campaign.audience} · Status: {campaign.status} · Deliveries:{' '}
                    {(campaign._count?.deliveries ?? 0) + (campaign._count?.newsletterDeliveries ?? 0)}
                  </p>
                </div>
                <button
                  onClick={() => sendNow(campaign.id)}
                  disabled={campaign.status === 'sent' || sendingId === campaign.id}
                  className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
                >
                  {sendingId === campaign.id ? 'Sending...' : campaign.status === 'sent' ? 'Complete' : 'Send'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      {pendingSendId && (
        <ConfirmDialog
          title="Send email campaign?"
          message="Send this campaign now? This cannot be undone."
          confirmLabel="Send campaign"
          onConfirm={confirmSendNow}
          onCancel={() => setPendingSendId(null)}
        />
      )}
    </div>
  );
}

// ─── Shared Components ───

function LoadingSpinner() {
  return (
    <div className="flex justify-center py-12">
      <div className="w-8 h-8 border-4 border-indigo-200 dark:border-indigo-800 border-t-indigo-600 rounded-full animate-spin" />
    </div>
  );
}

function ErrorMessage({ message }: { message: string }) {
  return <div className="text-center py-12 text-gray-500 dark:text-gray-400">{message}</div>;
}

// ─── Main Admin Page ───

export default function AdminPage() {
  const [adminKey, setAdminKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');

  usePageMeta('Admin Portal — QualCanvas', 'QualCanvas administration dashboard.');

  if (!adminKey) {
    return <AdminKeyGate onAuthenticated={setAdminKey} />;
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-4 sm:px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">QualCanvas Admin</h1>
          <button
            onClick={() => {
              sessionStorage.removeItem('admin-api-key');
              setAdminKey(null);
            }}
            className="text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Tabs */}
      <nav className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-4 sm:px-6 overflow-x-auto">
        <div className="max-w-7xl mx-auto flex gap-0">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:border-gray-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      {/* Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'dashboard' && <DashboardTab adminKey={adminKey} />}
        {activeTab === 'activation' && <ActivationTab adminKey={adminKey} />}
        {activeTab === 'users' && <UsersTab adminKey={adminKey} />}
        {activeTab === 'billing' && <BillingTab adminKey={adminKey} />}
        {activeTab === 'health' && <HealthTab adminKey={adminKey} />}
        {activeTab === 'activity' && <ActivityTab adminKey={adminKey} />}
        {activeTab === 'features' && <FeaturesTab adminKey={adminKey} />}
        {activeTab === 'pilot' && <PilotFeedbackTab adminKey={adminKey} />}
        {activeTab === 'emails' && <EmailsTab adminKey={adminKey} />}
      </main>
    </div>
  );
}
