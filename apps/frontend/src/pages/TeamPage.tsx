import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { teamApi } from '../services/api';
import { useSeatCharge } from '../hooks/useSeatCharge';
import toast from 'react-hot-toast';
import { usePageMeta } from '../hooks/usePageMeta';
import NeedHelpLink from '../components/NeedHelpLink';
import ConfirmDialog from '../components/canvas/ConfirmDialog';

interface TeamMember {
  id: string;
  userId: string;
  role: string;
  joinedAt: string;
  user: {
    id: string;
    name: string;
    email: string;
  };
}

interface Team {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  owner: { id: string; name: string; email: string };
  members: TeamMember[];
  myRole?: string;
  memberCount?: number;
}

type TeamSummary = Pick<Team, 'id' | 'name' | 'ownerId' | 'createdAt' | 'myRole' | 'memberCount'>;

function hasTeamIdentity(value: unknown): value is TeamSummary {
  if (!value || typeof value !== 'object') return false;
  const team = value as Partial<Team>;
  return (
    ['id', 'name', 'ownerId', 'createdAt'].every((key) => typeof team[key as keyof Team] === 'string') &&
    (team.myRole === undefined || typeof team.myRole === 'string')
  );
}

function hasTeamDetails(value: unknown): value is Team {
  if (!hasTeamIdentity(value)) return false;
  const team = value as Partial<Team>;
  if (!Array.isArray(team.members) || !team.owner || typeof team.owner.name !== 'string') return false;
  return team.members.every(
    (member) =>
      member &&
      typeof member.id === 'string' &&
      typeof member.userId === 'string' &&
      typeof member.role === 'string' &&
      member.user &&
      typeof member.user.name === 'string' &&
      typeof member.user.email === 'string',
  );
}

function assertActionAcknowledged(response: unknown) {
  if (
    !response ||
    typeof response !== 'object' ||
    (response as { data?: { success?: unknown } }).data?.success !== true
  ) {
    throw new Error('Team action was not acknowledged');
  }
}

export default function TeamPage() {
  usePageMeta('Team — QualCanvas', 'Manage your QualCanvas team members, invitations, and collaborative workspace.');
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [activeTeam, setActiveTeam] = useState<Team | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const { withSeat, seatDialog } = useSeatCharge();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [pendingRemoveMember, setPendingRemoveMember] = useState<{ userId: string; userName: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const { plan, userId } = useAuthStore();
  const plainFirstRunUx = import.meta.env.VITE_TEAM_FIRST_RUN_PLAIN_UX === 'true';
  const actionLock = useRef(false);
  const mounted = useRef(true);
  const readVersion = useRef(0);
  const busy = creating || inviting || deleting || removing;

  const loadTeams = useCallback(async () => {
    const version = ++readVersion.current;
    const current = () => mounted.current && readVersion.current === version;
    setLoading(true);
    try {
      const res = await teamApi.list();
      const teamList = res.data.data;
      if (!Array.isArray(teamList) || !teamList.every(hasTeamIdentity)) throw new Error('Invalid team list');
      let loadedTeam: Team | null = null;
      if (teamList.length > 0) {
        // Load full details of first team
        const detailRes = await teamApi.get(teamList[0].id);
        const detail = detailRes.data.data;
        if (!hasTeamDetails(detail) || detail.id !== teamList[0].id) throw new Error('Invalid team details');
        loadedTeam = detail;
      }
      // Publish only a fully validated read, not a partial or invented empty team.
      if (!current()) return;
      setTeams(teamList);
      setActiveTeam(loadedTeam);
      setLoadError(false);
      setActionNotice('');
    } catch {
      // An unavailable list is not evidence that this account has no team.
      if (current()) setLoadError(true);
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void loadTeams();
    return () => {
      mounted.current = false;
    };
  }, [loadTeams]);

  const handleCreateTeam = async () => {
    if (!teamName.trim() || actionLock.current) return;
    actionLock.current = true;
    setCreating(true);
    try {
      const created = await teamApi.create(teamName.trim());
      assertActionAcknowledged(created);
      if (!mounted.current) return;
      toast.success('Team created');
      setActionNotice('Your team was created. Retry below only reloads its details; it will not create another team.');
      setTeamName('');
      // The create response has membership IDs, not the full member/user view.
      // Reload the authoritative read model before rendering it.
      await loadTeams();
    } catch (err: unknown) {
      if (!mounted.current) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      toast.error((err as any)?.response?.data?.error || 'We could not confirm creation. Reload your saved teams.');
      setActionNotice(
        'We could not confirm creation. Reload your saved teams below before trying to create this team again.',
      );
      setLoadError(true);
    } finally {
      actionLock.current = false;
      if (mounted.current) setCreating(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam || !inviteEmail.trim() || actionLock.current) return;
    actionLock.current = true;
    setInviting(true);
    try {
      // Team is billed per seat: a new member may need a confirmed seat charge.
      const email = inviteEmail.trim();
      const added = await withSeat(
        // Team members always code, so there is no "add as viewer" choice here.
        (c) => (c && !('role' in c) ? teamApi.invite(activeTeam.id, email, c) : teamApi.invite(activeTeam.id, email)),
        {
          reason: `Adding ${email} to the team`,
          confirmLabel: 'Add seat and member',
        },
      );
      if (added === null || !mounted.current) return;
      assertActionAcknowledged(added);
      // The API acknowledges membership, not delivery of its best-effort email.
      toast.success(`Member added: ${email}`);
      setActionNotice(
        'The member was added. Retry below only reloads your team; it will not add or charge for another seat.',
      );
      setInviteEmail('');
      await loadTeams();
    } catch (err: unknown) {
      if (!mounted.current) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      toast.error((err as any)?.response?.data?.error || 'We could not confirm the addition. Reload your saved team.');
      if (mounted.current) {
        setActionNotice(
          'We could not confirm the addition. Reload your saved team below before trying to add this person again.',
        );
        setLoadError(true);
      }
    } finally {
      actionLock.current = false;
      if (mounted.current) setInviting(false);
    }
  };

  const handleRemoveMember = (userId: string, userName: string) => {
    if (!activeTeam || actionLock.current) return;
    setPendingRemoveMember({ userId, userName });
  };

  const confirmRemoveMember = async () => {
    if (!activeTeam || !pendingRemoveMember || actionLock.current) return;
    const { userId, userName } = pendingRemoveMember;
    setPendingRemoveMember(null);
    actionLock.current = true;
    setRemoving(true);
    try {
      const removed = await teamApi.removeMember(activeTeam.id, userId);
      assertActionAcknowledged(removed);
      if (!mounted.current) return;
      toast.success(`${userName} removed from team`);
      setActionNotice(
        'The member was removed. Retry below only reloads your saved team; it will not repeat the removal.',
      );
      await loadTeams();
    } catch (err: unknown) {
      if (!mounted.current) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      toast.error((err as any)?.response?.data?.error || 'We could not confirm the removal. Reload your saved team.');
      if (mounted.current) {
        setActionNotice('We could not confirm the removal. Reload your saved team below before trying again.');
        setLoadError(true);
      }
    } finally {
      actionLock.current = false;
      if (mounted.current) setRemoving(false);
    }
  };

  const handleDeleteTeam = async () => {
    if (!activeTeam || actionLock.current) return;
    actionLock.current = true;
    setDeleting(true);
    try {
      const deleted = await teamApi.deleteTeam(activeTeam.id);
      assertActionAcknowledged(deleted);
      if (!mounted.current) return;
      toast.success('Team deleted');
      setActionNotice(
        'The team was deleted. Retry below only reloads your remaining teams; it will not delete another team.',
      );
      setShowDeleteConfirm(false);
      await loadTeams();
    } catch (err: unknown) {
      if (!mounted.current) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      toast.error((err as any)?.response?.data?.error || 'We could not confirm the deletion. Reload your saved teams.');
      if (mounted.current) {
        setActionNotice('We could not confirm the deletion. Reload your saved teams below before trying again.');
        setLoadError(true);
        setShowDeleteConfirm(false);
      }
    } finally {
      actionLock.current = false;
      if (mounted.current) setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <p role="status" className="text-gray-500">
          Loading...
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <main className="min-h-screen bg-gray-50 px-4 py-12 dark:bg-gray-900">
        <div
          role="alert"
          className="mx-auto max-w-lg rounded-xl bg-white p-6 ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700"
        >
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">We couldn't load your team</h1>
          {actionNotice && <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">{actionNotice}</p>}
          <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
            We couldn't read your saved team details. Check your connection and try again. If this keeps happening,
            email{' '}
            <a className="text-brand-700 underline dark:text-brand-300" href="mailto:support@qualcanvas.com">
              support@qualcanvas.com
            </a>
            .
          </p>
          <button
            type="button"
            onClick={loadTeams}
            className="mt-5 min-h-[44px] min-w-[44px] rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  // Find the current user's role in the active team
  const myMembership = activeTeam?.members.find((member) => member.userId === userId);
  const myRole = teams.find((team) => team.id === activeTeam?.id)?.myRole || myMembership?.role || 'member';
  const canManage = ['owner', 'admin'].includes(myRole);

  const roleBadge = (role: string) => {
    const colors: Record<string, string> = {
      owner: 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300',
      admin: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300',
      member: 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300',
    };
    return (
      <span
        className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wider ${colors[role] || colors.member}`}
      >
        {role}
      </span>
    );
  };

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Team</h1>
            {plainFirstRunUx && (
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                Add colleagues to share projects and code interviews together.
              </p>
            )}
          </div>
          <div className="flex items-center gap-4">
            <NeedHelpLink />
            <Link to="/canvas" className="text-sm text-brand-600 dark:text-brand-400 hover:underline">
              Back to canvas
            </Link>
          </div>
        </div>
        {busy && (
          <p role="status" className="mb-4 text-sm text-gray-700 dark:text-gray-300">
            Saving team changes. Please wait before making another change.
          </p>
        )}

        {!activeTeam ? (
          /* No team — guided 3-step setup */
          plan !== 'team' ? (
            <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6">
              <div className="text-center py-8">
                <svg
                  className="mx-auto h-12 w-12 text-gray-300 dark:text-gray-600 mb-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={1}
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z"
                  />
                </svg>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                  {plainFirstRunUx ? 'Work on the same project together' : 'Team features require a Team plan'}
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6 max-w-sm mx-auto">
                  {plainFirstRunUx
                    ? 'Switch to the Team plan to invite colleagues, code the same interviews, and compare where you agree.'
                    : 'Team plans unlock multi-coder canvases, intercoder reliability, and real-time collaboration.'}
                </p>
                <Link
                  to="/pricing"
                  className="inline-block px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors text-sm"
                >
                  {plainFirstRunUx ? 'See Team plan options' : 'Upgrade to Team'}
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6">
                <h2 className="text-base font-semibold text-gray-900 dark:text-white mb-1">
                  {plainFirstRunUx ? 'Create your team' : 'Set up your team in 3 steps'}
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                  {plainFirstRunUx
                    ? 'Start by giving your team a name. Next, add colleagues by email and share a project.'
                    : "You'll do this once. Members can then collaborate on any canvas you share."}
                </p>
                <ol className="space-y-4">
                  <li className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                      1
                    </span>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-gray-900 dark:text-white">Name your team</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 mb-2">
                        Usually your lab, department, or project name.
                      </p>
                      <label
                        htmlFor="new-team-name"
                        className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-200"
                      >
                        Team name
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="new-team-name"
                          type="text"
                          placeholder="e.g. Health Comms Lab"
                          value={teamName}
                          disabled={busy}
                          onChange={(e) => setTeamName(e.target.value)}
                          className="min-w-0 flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                        />
                        <button
                          onClick={handleCreateTeam}
                          disabled={busy || !teamName.trim()}
                          className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white font-medium rounded-lg transition-colors text-sm disabled:opacity-50"
                        >
                          {creating ? 'Creating...' : plainFirstRunUx ? 'Create team' : 'Create Team'}
                        </button>
                      </div>
                    </div>
                  </li>
                  <li className="flex gap-3 opacity-50">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-300 dark:bg-gray-600 text-xs font-bold text-white">
                      2
                    </span>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Invite members by email</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        Add colleagues who already have an account. They can then sign in and find the team here.
                      </p>
                    </div>
                  </li>
                  <li className="flex gap-3 opacity-50">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-300 dark:bg-gray-600 text-xs font-bold text-white">
                      3
                    </span>
                    <div className="flex-1">
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Share a canvas</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        Open any canvas → Share → add your team for real-time coding.
                      </p>
                    </div>
                  </li>
                </ol>
              </div>
            </div>
          )
        ) : (
          /* Has team — show details */
          <>
            {/* Team Info */}
            <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
              <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-4">
                Team Info
              </h2>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-lg font-bold text-gray-900 dark:text-white">{activeTeam.name}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Created {new Date(activeTeam.createdAt).toLocaleDateString()} by{' '}
                    {activeTeam.owner?.name || 'Unknown'}
                  </p>
                </div>
                {roleBadge(myRole)}
              </div>
            </div>

            {/* Members */}
            <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
              <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-4">
                Members ({activeTeam.members?.length || 0})
              </h2>
              <div className="space-y-3">
                {activeTeam.members?.length === 0 && (
                  <p className="text-sm text-gray-700 dark:text-gray-300">
                    Team members will appear here when they join.{' '}
                    {canManage ? (
                      <a
                        href="#invite-member-email"
                        className="font-medium text-brand-700 underline dark:text-brand-300"
                      >
                        Invite your first member below
                      </a>
                    ) : (
                      'Ask your team owner to invite a colleague.'
                    )}
                  </p>
                )}
                {activeTeam.members?.map((member: TeamMember) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-700/50 last:border-0"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-8 w-8 rounded-full bg-gray-200 dark:bg-gray-600 flex items-center justify-center text-xs font-semibold text-gray-600 dark:text-gray-300">
                        {member.user.name?.charAt(0)?.toUpperCase() || '?'}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{member.user.name}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{member.user.email}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 ml-3">
                      {roleBadge(member.role)}
                      {canManage && member.role !== 'owner' && (
                        <button
                          onClick={() => handleRemoveMember(member.userId, member.user.name)}
                          disabled={busy}
                          aria-label={`Remove ${member.user.name} from team`}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded text-gray-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-50"
                          title="Remove member"
                        >
                          <svg
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            strokeWidth={1.5}
                            stroke="currentColor"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Invite Form */}
            {canManage && (
              <div className="bg-white dark:bg-gray-800 rounded-xl ring-1 ring-gray-200 dark:ring-gray-700 p-6 mb-6">
                <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-4">
                  Add Member
                </h2>
                <label
                  htmlFor="invite-member-email"
                  className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-200"
                >
                  Colleague's email address
                </label>
                <form onSubmit={handleInvite} className="flex gap-3">
                  <input
                    id="invite-member-email"
                    type="email"
                    placeholder="Email address"
                    value={inviteEmail}
                    disabled={busy}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                    className="min-w-0 flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                  />
                  <button
                    type="submit"
                    disabled={busy || !inviteEmail.trim()}
                    className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
                  >
                    {inviting ? 'Adding...' : 'Add member'}
                  </button>
                </form>
              </div>
            )}

            {/* Danger Zone */}
            {myRole === 'owner' && (
              <div className="bg-white dark:bg-gray-800 rounded-xl ring-2 ring-red-200 dark:ring-red-900/50 p-6">
                <h2 className="text-sm font-semibold text-red-600 dark:text-red-400 uppercase tracking-wider mb-2">
                  Danger Zone
                </h2>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                  Permanently delete this team and remove all members. This action cannot be undone.
                </p>
                {!showDeleteConfirm ? (
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={busy}
                    className="px-4 py-2 border border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-sm font-medium transition-colors"
                  >
                    Delete Team
                  </button>
                ) : (
                  <div className="flex gap-3">
                    <button
                      onClick={() => setShowDeleteConfirm(false)}
                      disabled={busy}
                      className="flex-1 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleDeleteTeam}
                      disabled={busy}
                      className="flex-1 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
                    >
                      {deleting ? 'Deleting...' : 'Delete Forever'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
        <aside
          aria-label="Team setup help"
          className="mt-6 rounded-xl bg-white p-6 ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700"
        >
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Need a hand setting up?</h2>
          <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
            We can help get your team ready, bring in your existing research, and adjust how you work in the app. Email{' '}
            <a href="mailto:support@qualcanvas.com" className="text-brand-700 underline dark:text-brand-300">
              support@qualcanvas.com
            </a>
            . We reply within two working days. No call needed.
          </p>
          <Link
            to="/guide"
            className="mt-3 inline-flex min-h-[44px] items-center text-sm font-medium text-brand-700 underline dark:text-brand-300"
          >
            Read the step-by-step guide
          </Link>
        </aside>
      </div>
      {pendingRemoveMember && (
        <ConfirmDialog
          title="Remove team member?"
          message={`Remove ${pendingRemoveMember.userName} from the team?`}
          confirmLabel="Remove member"
          onConfirm={confirmRemoveMember}
          onCancel={() => setPendingRemoveMember(null)}
        />
      )}
      {seatDialog}
    </main>
  );
}
