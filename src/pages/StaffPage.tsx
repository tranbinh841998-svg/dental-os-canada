import React, { useEffect, useState } from 'react';
import { ClipboardList, Copy, Edit3, Mail, Shield, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import {
  ACTION_LABELS,
  ALL_ACTIONS,
  ALL_MODULES,
  MODULE_LABELS,
  ROLE_LABELS,
} from '../shared/rbac';
import { formatDateTimeVN } from '../shared/scheduling';
import type {
  AuditLog,
  ClinicInvitation,
  ModuleKey,
  PermissionAction,
  RoleDefinition,
  RoleKey,
  RolePermissionRecord,
  StaffMemberView,
} from '../shared/types';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  PermissionDenied,
  StatusIndicator,
  TableSkeleton,
  UserAvatar,
  inputClassName,
} from '../components/ui/Primitives';

interface StaffResponse {
  members: StaffMemberView[];
  invitations: ClinicInvitation[];
  roles: RoleDefinition[];
  rolePermissions: RolePermissionRecord[];
  auditLogs: AuditLog[];
}

export default function StaffPage() {
  const { can, pushToast, refreshSession } = useAuth();
  const [tab, setTab] = useState<'members' | 'rbac' | 'audit'>('members');
  const [data, setData] = useState<StaffResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Selected role in RBAC tab
  const [selectedRole, setSelectedRole] = useState<RoleKey>('dentist');

  // Invite Modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invFullName, setInvFullName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'dentist' | 'receptionist' | 'dental_assistant'>('dentist');
  const [invTitle, setInvTitle] = useState('');
  const [inviting, setInviting] = useState(false);

  // Edit Member Modal
  const [editMember, setEditMember] = useState<StaffMemberView | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editRole, setEditRole] = useState<RoleKey>('dentist');
  const [editSchedule, setEditSchedule] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'disabled'>('active');

  const loadStaff = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<StaffResponse>('/api/staff');
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load staff directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (can('staff', 'view')) loadStaff();
    else setLoading(false);
  }, []);

  if (!can('staff', 'view')) {
    return <PermissionDenied moduleName="Staff & Permissions" />;
  }
  if (error) return <ErrorState message={error} onRetry={loadStaff} />;

  const canCreate = can('staff', 'create');
  const canEdit = can('staff', 'edit');
  const canManage = can('staff', 'manage');

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invFullName.trim() || !invEmail.trim()) {
      pushToast('error', 'Please enter the staff member name and email');
      return;
    }
    setInviting(true);
    try {
      const result = await apiRequest<{ delivered: boolean; emailConfigured: boolean }>('/api/staff/invitations', {
        method: 'POST',
        body: {
          fullName: invFullName.trim(),
          email: invEmail.trim(),
          roleKey: invRole,
          title: invTitle.trim() || ROLE_LABELS[invRole],
        },
      });
      pushToast('success', result.delivered ? 'Staff invitation emailed' : 'Staff invitation created',
        result.delivered ? undefined : result.emailConfigured ? 'Email delivery failed. Copy the invitation link from the list.' : 'Share the invitation link from the list.');
      setInviteOpen(false);
      setInvFullName('');
      setInvEmail('');
      setInvTitle('');
      loadStaff();
    } catch (err) {
      pushToast('error', 'Failed to create invitation', err instanceof ApiError ? err.message : undefined);
    } finally {
      setInviting(false);
    }
  };

  const openEditModal = (m: StaffMemberView) => {
    setEditMember(m);
    setEditTitle(m.title);
    setEditRole(m.roleKey);
    setEditSchedule(m.workScheduleSummary);
    setEditStatus(m.status);
  };

  const handleUpdateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editMember) return;
    try {
      await apiRequest(`/api/staff/members/${editMember.id}`, {
        method: 'PUT',
        body: {
          title: editTitle,
          roleKey: editRole,
          workScheduleSummary: editSchedule,
          status: editStatus,
        },
      });
      pushToast('success', 'Staff profile updated');
      setEditMember(null);
      loadStaff();
    } catch (err) {
      pushToast('error', 'Update failed', err instanceof ApiError ? err.message : undefined);
    }
  };

  const togglePermission = async (module: ModuleKey, action: PermissionAction) => {
    if (!canManage || selectedRole === 'clinic_owner' || !data) return;
    const currentRec = data.rolePermissions.find(
      (rp) => rp.roleKey === selectedRole && rp.module === module
    );
    const currentActions = currentRec?.actions || [];
    const nextActions = currentActions.includes(action)
      ? currentActions.filter((a) => a !== action)
      : [...currentActions, action];

    try {
      await apiRequest('/api/staff/permissions', {
        method: 'PUT',
        body: { roleKey: selectedRole, module, actions: nextActions },
      });
      pushToast(
        'success',
        'RBAC permissions updated',
        `${ROLE_LABELS[selectedRole]} · ${MODULE_LABELS[module]}`
      );
      await loadStaff();
      await refreshSession();
    } catch (err) {
      pushToast('error', 'Failed to update permissions', err instanceof ApiError ? err.message : undefined);
    }
  };

  const copyInviteUrl = (token: string) => {
    const url = `${window.location.origin}/accept-invitation?token=${token}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    pushToast('info', 'Invitation link copied', url);
  };

  const activeMembers = data?.members.filter((member) => member.status === 'active').length ?? 0;
  const pendingInvitations = data?.invitations.filter((invitation) => invitation.status === 'pending').length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff & Permissions (RBAC)"
        description="Manage dentists, receptionists, and dental assistants, configure module permissions, and review clinic audit logs."
        actions={
          canCreate ? (
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus className="w-4 h-4" />
              Invite Staff
            </Button>
          ) : undefined
        }
      />

      <div role="group" aria-label="Staff sections" className="ui-segmented w-fit">
        {(
          [
            { id: 'members', label: 'Staff Directory', icon: Users },
            { id: 'rbac', label: 'Roles & Permissions (RBAC)', icon: Shield },
            { id: 'audit', label: 'Audit Logs', icon: ClipboardList },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className="ui-tab"
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <Card>
          <TableSkeleton rows={5} />
        </Card>
      ) : (
        <>
          {tab === 'members' && data && (
            <div className="ui-panel-enter space-y-6">
              <Card className="overflow-hidden">
                <div className="ui-detail-hero flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-4 py-4 sm:px-5 dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-brand-border bg-panel text-brand-ink">
                      <Users aria-hidden="true" className="size-5" />
                    </span>
                    <h2 className="text-base font-bold">Clinic Team</h2>
                  </div>
                  <dl className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-300">
                    <div>
                      <dt className="inline">Active members </dt>
                      <dd className="ml-1 inline font-heading text-base font-bold tabular-nums text-brand-ink">{activeMembers}</dd>
                    </div>
                    <div>
                      <dt className="inline">Pending invitations </dt>
                      <dd className="ml-1 inline font-heading text-base font-bold tabular-nums text-brand-ink">{pendingInvitations}</dd>
                    </div>
                  </dl>
                </div>
                {data.members.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title="No staff members yet"
                    description="Invite dentists, receptionists, or dental assistants to join your clinic."
                    action={canCreate ? <Button onClick={() => setInviteOpen(true)}>Invite Staff</Button> : undefined}
                  />
                ) : (
                  <div role="region" aria-label="Staff directory" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 bg-slate-50/70 dark:bg-slate-800/40">
                          <th className="py-3 px-4 whitespace-nowrap">Team Member</th>
                          <th className="py-3 px-4 whitespace-nowrap">Role</th>
                          <th className="py-3 px-4 whitespace-nowrap">Contact</th>
                          <th className="py-3 px-4 whitespace-nowrap">Work Schedule</th>
                          <th className="py-3 px-4 whitespace-nowrap">Status</th>
                          {canEdit && <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.members.map((m) => (
                          <tr key={m.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <UserAvatar src={m.avatarUrl} name={m.fullName} />
                                <div>
                                  <p className="font-medium text-slate-900 dark:text-slate-100">
                                    {m.fullName}
                                  </p>
                                  <p className="text-xs text-slate-500">{m.title}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {ROLE_LABELS[m.roleKey]}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              <p>{m.email}</p>
                              <p className="tabular-nums text-slate-400">{m.phone}</p>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-500">
                              {m.workScheduleSummary}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <StatusIndicator
                                colorClass={m.status === 'active' ? 'bg-green-600' : 'bg-red-600'}
                                textClass={
                                  m.status === 'active'
                                    ? 'text-green-700 dark:text-green-300'
                                    : 'text-red-700 dark:text-red-300'
                                }
                                label={m.status === 'active' ? 'Active' : 'Disabled'}
                              />
                            </td>
                            {canEdit && (
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <Button size="sm" variant="secondary" onClick={() => openEditModal(m)}>
                                  <Edit3 className="w-3.5 h-3.5" />
                                  Edit
                                </Button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              {/* Pending Invitations */}
              {data.invitations.length > 0 && (
                <Card className="ui-accent-card p-5 space-y-3">
                  <div className="flex items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand-ink">
                      <Mail aria-hidden="true" className="size-4" />
                    </span>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Sent Invitations</h2>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.invitations.map((inv) => (
                      <div key={inv.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {inv.fullName} · {inv.email}
                          </p>
                          <p className="text-slate-500">
                            Role: {ROLE_LABELS[inv.roleKey]} · Status:{' '}
                            {inv.status === 'pending'
                              ? 'Pending Activation'
                              : inv.status === 'accepted'
                                ? 'Accepted'
                                : 'Expired'}
                          </p>
                        </div>
                        {inv.status === 'pending' && (
                          <Button size="sm" variant="secondary" onClick={() => copyInviteUrl(inv.token)}>
                            <Copy className="w-3.5 h-3.5" />
                            Copy Invite Link
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          )}

          {tab === 'rbac' && data && (
            <div className="ui-panel-enter space-y-4">
              <div role="group" aria-label="Select staff role" className="ui-segmented w-fit">
                {(['clinic_owner', 'dentist', 'receptionist', 'dental_assistant'] as RoleKey[]).map(
                  (rk) => (
                    <button
                      key={rk}
                      type="button"
                      onClick={() => setSelectedRole(rk)}
                      aria-pressed={selectedRole === rk}
                      className="ui-tab"
                    >
                      {ROLE_LABELS[rk]}
                    </button>
                  )
                )}
              </div>

              <Card className="overflow-hidden">
                <div className="ui-detail-hero px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-brand-border bg-panel text-brand-ink">
                    <Shield aria-hidden="true" className="size-5" />
                  </span>
                  <div>
                    <h2 id="role-permission-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Permission Matrix · {ROLE_LABELS[selectedRole]}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      All permissions are enforced server-side on every API request.
                    </p>
                  </div>
                </div>
                <div role="region" aria-labelledby="role-permission-heading" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 bg-slate-50/70 dark:bg-slate-800/40">
                        <th className="py-3 px-4 whitespace-nowrap">Module</th>
                        {ALL_ACTIONS.map((act) => (
                          <th key={act} className="py-3 px-3 text-center whitespace-nowrap">
                            {ACTION_LABELS[act]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {ALL_MODULES.map((mod) => {
                        const rec = data.rolePermissions.find(
                          (rp) => rp.roleKey === selectedRole && rp.module === mod
                        );
                        const acts = rec?.actions || [];
                        return (
                          <tr key={mod} className="transition-colors hover:bg-brand-tint/50 focus-within:bg-brand-tint/50">
                            <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {MODULE_LABELS[mod]}
                            </td>
                            {ALL_ACTIONS.map((act) => {
                              const checked = acts.includes(act);
                              return (
                                <td key={act} className="py-3 px-3 text-center">
                                  <input
                                    type="checkbox"
                                    aria-label={`${ROLE_LABELS[selectedRole]} - ${MODULE_LABELS[mod]} - ${ACTION_LABELS[act]}`}
                                    disabled={!canManage || selectedRole === 'clinic_owner'}
                                    checked={checked}
                                    onChange={() => togglePermission(mod, act)}
                                    className="size-4 cursor-pointer accent-brand focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-not-allowed"
                                  />
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}

          {tab === 'audit' && data && (
            <Card className="ui-panel-enter overflow-hidden">
              <div className="ui-detail-hero flex items-start gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-brand-border bg-panel text-brand-ink">
                  <ClipboardList aria-hidden="true" className="size-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold">Clinic Access & Activity Audit Log</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Automatically records key clinical, billing, and administrative actions within your clinic.
                  </p>
                </div>
              </div>
              {data.auditLogs.length === 0 ? (
                <EmptyState icon={ClipboardList} title="No audit entries yet" description="Clinic activity will appear here as actions are recorded." />
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.auditLogs.map((log) => (
                    <li key={log.id} className="flex flex-col justify-between gap-2 px-5 py-3 pl-8 text-xs sm:flex-row sm:items-center">
                      <div className="relative min-w-0">
                        <span aria-hidden="true" className="absolute -left-3.5 top-1.5 size-1.5 rounded-full bg-brand" />
                        <p className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{log.summary}</p>
                        <p className="mt-0.5 break-words text-slate-600 dark:text-slate-400">
                          {log.actorName} ({ROLE_LABELS[log.actorRole]}) · {log.module === 'auth' ? 'Authentication' : MODULE_LABELS[log.module]}
                        </p>
                      </div>
                      <time dateTime={log.createdAt} className="whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400">
                        {formatDateTimeVN(log.createdAt)}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}

      {/* Invite Staff Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Staff Member"
        description="The team member will activate their account via a secure invitation link."
      >
        <form onSubmit={handleInvite} className="space-y-4">
          <Field label="Full Name" htmlFor="st-inv-name" required>
            <input
              id="st-inv-name"
              placeholder="e.g. Dr. Marcus Reid"
              value={invFullName}
              onChange={(e) => setInvFullName(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <Field label="Email Address" htmlFor="st-inv-email" required>
            <input
              id="st-inv-email"
              type="email"
              placeholder="dr.reid@apexdental.ca"
              value={invEmail}
              onChange={(e) => setInvEmail(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Role" htmlFor="st-inv-role" required>
              <select
                id="st-inv-role"
                value={invRole}
                onChange={(e) => setInvRole(e.target.value as any)}
                className={inputClassName}
              >
                <option value="dentist">Dentist</option>
                <option value="receptionist">Receptionist</option>
                <option value="dental_assistant">Dental Assistant</option>
              </select>
            </Field>
            <Field label="Display Title" htmlFor="st-inv-title">
              <input
                id="st-inv-title"
                placeholder="e.g. Endodontist"
                value={invTitle}
                onChange={(e) => setInvTitle(e.target.value)}
                className={inputClassName}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={inviting}>
              {inviting ? 'Creating...' : 'Create Invitation'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Staff Modal */}
      <Modal
        open={Boolean(editMember)}
        onClose={() => setEditMember(null)}
        title={`Edit Staff Member — ${editMember?.fullName || ''}`}
      >
        <form onSubmit={handleUpdateMember} className="space-y-4">
          <Field label="Job Title" htmlFor="ed-title">
            <input
              id="ed-title"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Role" htmlFor="ed-role">
              <select
                id="ed-role"
                disabled={editMember?.roleKey === 'clinic_owner'}
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as RoleKey)}
                className={inputClassName}
              >
                {editMember?.roleKey === 'clinic_owner' ? (
                  <option value="clinic_owner">Clinic Owner</option>
                ) : (
                  <>
                    <option value="dentist">Dentist</option>
                    <option value="receptionist">Receptionist</option>
                    <option value="dental_assistant">Dental Assistant</option>
                  </>
                )}
              </select>
            </Field>
            <Field label="Account Status" htmlFor="ed-status">
              <select
                id="ed-status"
                disabled={editMember?.roleKey === 'clinic_owner'}
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as any)}
                className={inputClassName}
              >
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
            </Field>
          </div>
          <Field label="Work Schedule" htmlFor="ed-sched">
            <input
              id="ed-sched"
              value={editSchedule}
              onChange={(e) => setEditSchedule(e.target.value)}
              className={inputClassName}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditMember(null)}>
              Cancel
            </Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
