import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { useConfirm } from '../hooks/useConfirm.jsx';
import * as userService from '../services/userService';
import { getMyPlanStatus, invalidatePlanStatusCache } from '../services/planService';
import Input from '../components/ui/Input.jsx';
import Drawer from '../components/common/Drawer.jsx';
import { User, Shield, Key, FileText, CheckCircle2, ShieldAlert, Edit2, Trash2, Plus, Users, Search, Lock, Sparkles, Ban, Unlock } from 'lucide-react';
import { Table, Thead, Tbody, Tr, Th, Td } from '../components/common/Table.jsx';
import { PERMISSION_MODULES, ACTION_LABELS, DEFAULT_TEAM_MEMBER_PERMISSIONS } from '../constants/permissions.js';

const cloneDefaultPermissions = () => JSON.parse(JSON.stringify(DEFAULT_TEAM_MEMBER_PERMISSIONS));

function mergeWithDefaults(memberPermissions) {
  const defaults = cloneDefaultPermissions();
  const merged = {};
  for (const mod of PERMISSION_MODULES) {
    merged[mod.key] = { ...defaults[mod.key], ...(memberPermissions?.[mod.key] || {}) };
  }
  return merged;
}

function PermissionMatrix({ permissions, onToggle }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {PERMISSION_MODULES.map((mod) => (
        <div key={mod.key} className="p-3 rounded-lg border border-slate-100/50 bg-slate-50/20">
          <div className="text-sm font-semibold text-slate-700 mb-2">{mod.label}</div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {mod.actions.map((action) => (
              <label key={action} className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!permissions?.[mod.key]?.[action]}
                  onChange={() => onToggle(mod.key, action)}
                  className="rounded text-brand-600 focus:ring-brand-500/20 border-slate-300 w-3.5 h-3.5"
                />
                {ACTION_LABELS[action] || action}
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const SUPPORT_EMAIL = 'support@ezzysync.com';

export default function Team() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();

  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  
  // Modals forms states
  const [addForm, setAddForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'TEAM_MEMBER',
    permissions: cloneDefaultPermissions()
  });

  const [editForm, setEditForm] = useState({
    userId: '',
    name: '',
    role: 'TEAM_MEMBER',
    password: '',
    permissions: cloneDefaultPermissions()
  });

  const [formErrors, setFormErrors] = useState({});
  const [planInfo, setPlanInfo] = useState(null);

  // Set only when a delete is blocked because the member still has leads or
  // bookings assigned to them (assigned_to/team_member match by name, so
  // deleting outright would silently orphan those records).
  const [reassignPrompt, setReassignPrompt] = useState(null);
  const [reassignTarget, setReassignTarget] = useState('');
  const [reassigning, setReassigning] = useState(false);

  const isSoloPlan =
    planInfo?.plan?.id === 'SOLO' ||
    planInfo?.limits?.maxTeamMembers === 1;

  // -1 means unlimited, so only a positive limit can actually be full.
  const seatsFull =
    !!planInfo &&
    planInfo.limits.maxTeamMembers !== -1 &&
    planInfo.usage.teamMembers >= planInfo.limits.maxTeamMembers;

  useEffect(() => {
    // Non-admins are redirected below, before fetchMembers is ever declared -
    // calling it anyway threw "Cannot access 'fetchMembers' before
    // initialization" and left a blank page instead of the redirect.
    if (user?.role !== 'ADMIN') return;
    fetchMembers();
    // Seats are enforced server-side; reading them here is what lets the page
    // say so up front instead of letting the agent fill in a form and hit a
    // 403 on submit.
    getMyPlanStatus().then(setPlanInfo).catch(() => {});
  }, []);

  // Redirect if not ADMIN - after every hook above, not before. A hook
  // called conditionally (only on renders where this check doesn't return
  // early) breaks React's per-render hook bookkeeping outright; it isn't a
  // style issue, which is why react-hooks/rules-of-hooks treats it as an
  // error rather than a lint opinion.
  if (user?.role !== 'ADMIN') {
    return <Navigate to="/bookings" replace />;
  }

  const fetchMembers = () => {
    setLoading(true);
    getMyPlanStatus().then(setPlanInfo).catch(() => {});
    userService.getUsers()
      .then((users) => {
        setMembers(users);
      })
      .catch(() => {
        toast.error('Could not load team members.');
      })
      .finally(() => setLoading(false));
  };

  const toggleAddPermission = (moduleKey, action) => {
    setAddForm(prev => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [moduleKey]: {
          ...prev.permissions[moduleKey],
          [action]: !prev.permissions[moduleKey]?.[action]
        }
      }
    }));
  };

  const toggleEditPermission = (moduleKey, action) => {
    setEditForm(prev => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [moduleKey]: {
          ...prev.permissions[moduleKey],
          [action]: !prev.permissions[moduleKey]?.[action]
        }
      }
    }));
  };

  const validateAddForm = () => {
    const errors = {};
    if (!addForm.name.trim()) errors.name = 'Name is required.';
    if (!addForm.email.trim()) {
      errors.email = 'Email is required.';
    } else if (!/\S+@\S+\.\S+/.test(addForm.email)) {
      errors.email = 'Invalid email format.';
    }
    if (!addForm.password) {
      errors.password = 'Password is required.';
    } else if (addForm.password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const validateEditForm = () => {
    const errors = {};
    if (!editForm.name.trim()) errors.name = 'Name is required.';
    if (editForm.password && editForm.password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    if (!validateAddForm()) return;

    try {
      await userService.createUser(addForm);
      toast.success('Team member created successfully.');
      setShowAddModal(false);
      // Reset form
      setAddForm({
        name: '',
        email: '',
        password: '',
        role: 'TEAM_MEMBER',
        permissions: cloneDefaultPermissions()
      });
      setFormErrors({});
      invalidatePlanStatusCache();
      fetchMembers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create team member.');
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!validateEditForm()) return;

    try {
      const payload = {
        name: editForm.name,
        role: editForm.role,
        permissions: editForm.permissions
      };
      if (editForm.password) {
        payload.password = editForm.password;
      }
      await userService.updateUser(editForm.userId, payload);
      toast.success('Team member updated successfully.');
      setShowEditModal(false);
      setFormErrors({});
      invalidatePlanStatusCache();
      fetchMembers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update team member.');
    }
  };

  const handleDelete = async (id) => {
    const confirmed = await confirm({
      title: 'Delete team member?',
      message: 'Are you sure you want to delete this team member?',
      confirmText: 'Delete',
    });
    if (!confirmed) return;
    try {
      await userService.deleteUser(id);
      toast.success('Team member deleted.');
      invalidatePlanStatusCache();
      fetchMembers();
    } catch (err) {
      const details = err.response?.data?.details;
      if (details?.needsReassignment) {
        const member = members.find((m) => m.userId === id);
        setReassignPrompt({ id, name: details.memberName || member?.name, leadCount: details.leadCount, bookingCount: details.bookingCount });
        setReassignTarget('');
        return;
      }
      toast.error(err.response?.data?.message || 'Failed to delete team member.');
    }
  };

  const handleReassignAndDelete = async () => {
    if (!reassignTarget) {
      toast.error('Pick who should take over these leads and bookings.');
      return;
    }
    setReassigning(true);
    try {
      await userService.deleteUser(reassignPrompt.id, reassignTarget);
      toast.success('Records reassigned and team member deleted.');
      setReassignPrompt(null);
      invalidatePlanStatusCache();
      fetchMembers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to reassign and delete.');
    } finally {
      setReassigning(false);
    }
  };

  const handleToggleRestriction = async (member) => {
    const nextRestricted = !member.isRestricted;
    if (nextRestricted) {
      const confirmed = await confirm({
        title: `Restrict ${member.name}'s access?`,
        message: `${member.name} will be logged out immediately and won't be able to sign in until you restore access. Their assigned leads and bookings will remain intact.`,
        confirmText: 'Restrict Access',
      });
      if (!confirmed) return;
    }
    try {
      await userService.updateUser(member.userId, { isRestricted: nextRestricted });
      toast.success(nextRestricted ? `${member.name}'s access has been restricted.` : `${member.name}'s access has been restored.`);
      fetchMembers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update access status.');
    }
  };

  const openEditModal = (member) => {
    setEditForm({
      userId: member.userId,
      name: member.name,
      role: member.role || 'TEAM_MEMBER',
      password: '',
      permissions: mergeWithDefaults(member.permissions)
    });
    setFormErrors({});
    setShowEditModal(true);
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-zinc-100">Team Management</h1>
          <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1">
            Add your staff and choose what each person can see and change.
          </p>
          {planInfo && (
            <div className="text-xs mt-2 flex flex-wrap items-center gap-2">
              {isSoloPlan ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900/50 font-semibold">
                  <Lock size={12} className="text-amber-600 dark:text-amber-400" />
                  Your plan has 1 login. Upgrade to add team members.
                </span>
              ) : (
                <p className="text-xs flex items-center gap-1.5">
                  <span className="text-slate-500">
                    {planInfo.plan.name} —{' '}
                    <strong className={seatsFull ? 'text-rose-600' : 'text-slate-700'}>
                      {planInfo.usage.teamMembers}
                      {planInfo.limits.maxTeamMembers === -1 ? '' : ` / ${planInfo.limits.maxTeamMembers}`}
                    </strong>{' '}
                    {planInfo.limits.maxTeamMembers === -1 ? 'logins (unlimited)' : 'logins used'}
                  </span>
                  {seatsFull && (
                    <>
                      <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                        Limit reached
                      </span>
                      <a
                        href={`mailto:${SUPPORT_EMAIL}?subject=Extra%20team%20seats`}
                        className="font-semibold text-slate-600 dark:text-zinc-300 hover:underline"
                      >
                        Need more seats?
                      </a>
                    </>
                  )}
                </p>
              )}
            </div>
          )}
        </div>
        <button
          onClick={() => {
            setFormErrors({});
            setShowAddModal(true);
          }}
          disabled={seatsFull || isSoloPlan}
          title={
            isSoloPlan
              ? 'Your plan has 1 login. Upgrade to add team members.'
              : seatsFull
              ? `${planInfo?.plan?.name} includes ${planInfo?.limits?.maxTeamMembers} login(s). Upgrade, or email ${SUPPORT_EMAIL} for extra seats.`
              : 'Add a team member'
          }
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-semibold shadow-md shadow-brand-500/10 transition text-sm self-start sm:self-auto cursor-pointer"
        >
          <Plus size={16} />
          Add Member
        </button>
      </div>

      {/* Solo Agent Plan Locked Notice */}
      {isSoloPlan && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-900/60 rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Lock size={20} />
              </div>
              <div>
                <h3 className="font-bold text-slate-800 dark:text-zinc-100 text-sm sm:text-base">
                  Team Management is Locked
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300 mt-0.5">
                  Your plan has a single login. Starter includes 3 logins and Growth 10.
                </p>
              </div>
            </div>
            <button
              onClick={() => navigate('/profile?upgrade=1')}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs sm:text-sm font-bold shadow-xs transition shrink-0 cursor-pointer"
            >
              <Sparkles size={15} />
              See plans
            </button>
          </div>
        </div>
      )}

      {/* Team Table Grid */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-100 dark:border-zinc-800 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-brand-500 border-t-transparent mb-4"></div>
            <p className="text-sm">Loading staff directory…</p>
          </div>
        ) : members.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-12 h-12 rounded-full bg-slate-50 flex items-center justify-center mb-3">
              <User size={24} className="text-slate-400" />
            </div>
            <h3 className="text-base font-semibold text-slate-800">No staff members found</h3>
            <p className="text-sm text-slate-500 mt-1 max-w-sm">
              Click the "Add Member" button to configure logins for your team.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden md:block">
              <Table>
                <Thead>
                  <Th>Name & Email</Th>
                  <Th>Role</Th>
                  <Th>Access Rights</Th>
                  <Th className="text-right">Actions</Th>
                </Thead>
                <Tbody>
                    {members.map((member) => {
                      const isSelf = member.userId === user.userId;
                      const perms = mergeWithDefaults(member.permissions);
                      
                      return (
                        <Tr key={member.userId}>
                          <Td>
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 flex items-center justify-center font-bold text-sm">
                                {member.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-semibold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                                  {member.name}
                                  {isSelf && (
                                    <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-zinc-800 text-[10px] font-bold text-slate-600 dark:text-zinc-400 rounded-md">
                                      YOU
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-400 dark:text-zinc-500 mt-0.5">{member.email}</div>
                              </div>
                            </div>
                          </Td>
                          <Td>
                            <div className="flex flex-col gap-1 items-start">
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                                member.role === 'ADMIN'
                                  ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-100 dark:border-amber-900/50'
                                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400'
                              }`}>
                                  {member.role === 'ADMIN' ? <Shield size={12} /> : <User size={12} />}
                                {member.role === 'ADMIN' ? 'Admin' : 'Team member'}
                              </span>
                              {member.isRestricted && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60">
                                  <Ban size={10} /> Restricted
                                </span>
                              )}
                              {isSoloPlan && member.role !== 'ADMIN' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100/90 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60">
                                  <Lock size={10} /> Locked
                                </span>
                              )}
                            </div>
                          </Td>
                          <Td>
                            {member.role === 'ADMIN' ? (
                              <span className="text-xs font-medium text-slate-400">Full Administrative Access</span>
                            ) : (
                              <div className="flex flex-wrap gap-1.5 max-w-md">
                                {PERMISSION_MODULES.map((mod) => {
                                  const modPerms = perms[mod.key] || {};
                                  const enabledActions = mod.actions.filter((a) => modPerms[a]);
                                  if (enabledActions.length === 0) return null;
                                  return (
                                    <span
                                      key={mod.key}
                                      title={enabledActions.map((a) => ACTION_LABELS[a] || a).join(', ')}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-orange-50 text-orange-700 border border-orange-100"
                                    >
                                      {mod.label} ({enabledActions.length}/{mod.actions.length})
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </Td>
                          <Td className="text-right">
                            {!isSelf && (
                              <div className="flex justify-end gap-2">
                                <button
                                  onClick={() => handleToggleRestriction(member)}
                                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                                    member.isRestricted
                                      ? 'text-emerald-600 hover:text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100'
                                      : 'text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                                  }`}
                                  title={member.isRestricted ? 'Restore Login Access' : 'Restrict Login Access'}
                                >
                                  {member.isRestricted ? <Unlock size={16} /> : <Ban size={16} />}
                                </button>
                                <button
                                  onClick={() => openEditModal(member)}
                                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-50 transition"
                                  title="Edit Permissions"
                                >
                                  <Edit2 size={16} />
                                </button>
                                <button
                                  onClick={() => handleDelete(member.userId)}
                                  className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg hover:bg-red-50/50 transition"
                                  title="Delete Member"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            )}
                          </Td>
                        </Tr>
                      );
                    })}
                  </Tbody>
                </Table>
            </div>

            {/* Mobile Cards View */}
            <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800">
              {members.map((member) => {
                const isSelf = member.userId === user.userId;
                const perms = mergeWithDefaults(member.permissions);

                return (
                  <div key={member.userId} className="p-4 space-y-3 hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 flex items-center justify-center font-bold text-sm shrink-0">
                          {member.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 dark:text-zinc-100 text-sm flex items-center gap-1.5 truncate">
                            {member.name}
                            {isSelf && (
                              <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-zinc-800 text-[10px] font-bold text-slate-600 dark:text-zinc-400 rounded-md">
                                YOU
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 dark:text-zinc-500 truncate mt-0.5">{member.email}</p>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          member.role === 'ADMIN'
                            ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-100 dark:border-amber-900/50'
                            : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400'
                        }`}>
                          {member.role === 'ADMIN' ? <Shield size={11} /> : <User size={11} />}
                          {member.role === 'ADMIN' ? 'Admin' : 'Team member'}
                        </span>
                        {member.isRestricted && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60">
                            <Ban size={10} /> Restricted
                          </span>
                        )}
                        {isSoloPlan && member.role !== 'ADMIN' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100/90 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60">
                            <Lock size={10} /> Locked
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Permissions summary */}
                    <div className="pt-1">
                      {member.role === 'ADMIN' ? (
                        <p className="text-xs font-medium text-slate-400">Full Administrative Access</p>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {PERMISSION_MODULES.map((mod) => {
                            const modPerms = perms[mod.key] || {};
                            const enabledActions = mod.actions.filter((a) => modPerms[a]);
                            if (enabledActions.length === 0) return null;
                            return (
                              <span
                                key={mod.key}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-orange-50 text-orange-700 border border-orange-100 dark:bg-orange-950/20 dark:border-orange-900/40 dark:text-orange-400"
                              >
                                {mod.label} ({enabledActions.length}/{mod.actions.length})
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Action buttons */}
                    {!isSelf && (
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100/80 dark:border-zinc-800/80">
                        <button
                          onClick={() => handleToggleRestriction(member)}
                          className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition min-h-[36px] ${
                            member.isRestricted
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                              : 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
                          }`}
                        >
                          {member.isRestricted ? <Unlock size={13} /> : <Ban size={13} />}
                          {member.isRestricted ? 'Restore' : 'Restrict'}
                        </button>
                        <button
                          onClick={() => openEditModal(member)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-xs font-semibold hover:bg-slate-50 transition min-h-[36px]"
                        >
                          <Edit2 size={13} /> Edit Permissions
                        </button>
                        <button
                          onClick={() => handleDelete(member.userId)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-100 transition min-h-[36px]"
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add Drawer */}
      <Drawer open={showAddModal} onClose={() => setShowAddModal(false)} title="Add Team Member">
        <form onSubmit={handleAddSubmit} className="space-y-6" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Input
                    label="Staff Name"
                    placeholder="e.g. Amit Sharma"
                    value={addForm.name}
                    error={formErrors.name}
                    onChange={(e) => {
                      setAddForm({ ...addForm, name: e.target.value });
                      if (formErrors.name) setFormErrors({ ...formErrors, name: '' });
                    }}
                    required
                  />
                  <p className="text-[10px] text-slate-400">Full name of the team member</p>
                </div>

                <div className="space-y-1">
                  <Input
                    label="Email Address"
                    type="email"
                    placeholder="e.g. amit@yourcompany.com"
                    value={addForm.email}
                    error={formErrors.email}
                    onChange={(e) => {
                      setAddForm({ ...addForm, email: e.target.value });
                      if (formErrors.email) setFormErrors({ ...formErrors, email: '' });
                    }}
                    required
                  />
                  <p className="text-[10px] text-slate-400">This will be used for login credentials</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div className="space-y-1">
                  <Input
                    label="Login Password"
                    type="password"
                    placeholder="Min 6 characters, e.g. Abc@1234"
                    value={addForm.password}
                    error={formErrors.password}
                    onChange={(e) => {
                      setAddForm({ ...addForm, password: e.target.value });
                      if (formErrors.password) setFormErrors({ ...formErrors, password: '' });
                    }}
                    required
                  />
                  <p className="text-[10px] text-slate-400">Secure password for dashboard access</p>
                </div>

                {/* Role selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Role</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setAddForm({ ...addForm, role: 'TEAM_MEMBER' })}
                      className={`flex items-center justify-center gap-2 p-2.5 rounded-xl border text-sm font-semibold transition ${
                        addForm.role === 'TEAM_MEMBER'
                          ? 'border-brand-500 bg-brand-50/20 text-brand-700'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <User size={16} />
                      Staff
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddForm({ ...addForm, role: 'ADMIN' })}
                      className={`flex items-center justify-center gap-2 p-2.5 rounded-xl border text-sm font-semibold transition ${
                        addForm.role === 'ADMIN'
                          ? 'border-brand-500 bg-brand-50/20 text-brand-700'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <Shield size={16} />
                      Admin
                    </button>
                  </div>
                </div>
              </div>

              {/* Permissions settings for TEAM_MEMBER */}
              {addForm.role === 'TEAM_MEMBER' && (
                <div className="border-t border-slate-100 pt-4 mt-2">
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">
                    Configurable Access Permissions
                  </label>
                  <PermissionMatrix permissions={addForm.permissions} onToggle={toggleAddPermission} />
                </div>
              )}

              {/* Drawer controls */}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 mt-4">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                >
                  Save Member
                </button>
              </div>
            </form>
      </Drawer>

      {/* Edit Drawer */}
      <Drawer open={showEditModal} onClose={() => setShowEditModal(false)} title="Edit Team Member Permissions">
        <form onSubmit={handleEditSubmit} className="space-y-6" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Input
                    label="Staff Name"
                    placeholder="e.g. Amit Sharma"
                    value={editForm.name}
                    error={formErrors.name}
                    onChange={(e) => {
                      setEditForm({ ...editForm, name: e.target.value });
                      if (formErrors.name) setFormErrors({ ...formErrors, name: '' });
                    }}
                    required
                  />
                  <p className="text-[10px] text-slate-400">Full name of the team member</p>
                </div>

                <div className="space-y-1">
                  <Input
                    label="Reset Login Password"
                    type="password"
                    placeholder="Leave blank to keep existing"
                    value={editForm.password}
                    error={formErrors.password}
                    onChange={(e) => {
                      setEditForm({ ...editForm, password: e.target.value });
                      if (formErrors.password) setFormErrors({ ...formErrors, password: '' });
                    }}
                  />
                  <p className="text-[10px] text-slate-400">Optional — only fill to change password</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                {/* Role selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Role</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setEditForm({ ...editForm, role: 'TEAM_MEMBER' })}
                      className={`flex items-center justify-center gap-2 p-2.5 rounded-xl border text-sm font-semibold transition ${
                        editForm.role === 'TEAM_MEMBER'
                          ? 'border-brand-500 bg-brand-50/20 text-brand-700'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <User size={16} />
                      Staff
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditForm({ ...editForm, role: 'ADMIN' })}
                      className={`flex items-center justify-center gap-2 p-2.5 rounded-xl border text-sm font-semibold transition ${
                        editForm.role === 'ADMIN'
                          ? 'border-brand-500 bg-brand-50/20 text-brand-700'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <Shield size={16} />
                      Admin
                    </button>
                  </div>
                </div>
              </div>

              {/* Permissions settings for TEAM_MEMBER */}
              {editForm.role === 'TEAM_MEMBER' && (
                <div className="border-t border-slate-100 pt-4 mt-2">
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">
                    Configurable Access Permissions
                  </label>
                  <PermissionMatrix permissions={editForm.permissions} onToggle={toggleEditPermission} />
                </div>
              )}

              {/* Drawer controls */}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 mt-4">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                >
                  Update Member
                </button>
              </div>
            </form>
      </Drawer>

      {/* Reassign-before-delete prompt */}
      <Drawer open={!!reassignPrompt} onClose={() => setReassignPrompt(null)} title="Reassign Before Deleting">
        {reassignPrompt && (
          <div className="space-y-5">
            <p className="text-sm text-slate-600">
              <strong>{reassignPrompt.name}</strong> still has{' '}
              <strong>{reassignPrompt.leadCount}</strong> lead{reassignPrompt.leadCount === 1 ? '' : 's'} and{' '}
              <strong>{reassignPrompt.bookingCount}</strong> booking{reassignPrompt.bookingCount === 1 ? '' : 's'} assigned to them.
              Pick who should take these over before the account is removed.
            </p>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Reassign to</label>
              <select
                className="w-full text-sm bg-white border border-slate-200 rounded-xl px-3 py-2.5 outline-none focus:border-brand-500 font-medium text-slate-700"
                value={reassignTarget}
                onChange={(e) => setReassignTarget(e.target.value)}
              >
                <option value="">Select a team member</option>
                {members
                  .filter((m) => m.userId !== reassignPrompt.id)
                  .map((m) => (
                    <option key={m.userId} value={m.userId}>{m.name} ({m.role})</option>
                  ))}
              </select>
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
              <button type="button" onClick={() => setReassignPrompt(null)} className="btn-secondary" disabled={reassigning}>
                Cancel
              </button>
              <button type="button" onClick={handleReassignAndDelete} className="btn-primary" disabled={reassigning}>
                {reassigning ? 'Reassigning...' : 'Reassign & Delete'}
              </button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
