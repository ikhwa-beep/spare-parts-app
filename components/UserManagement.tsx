'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, ShieldAlert, UserCheck, UserX, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  Profile,
  ROLE_BADGE_CLASSES,
  ROLE_LABELS,
  UserRole,
} from '@/lib/types';

interface UserManagementProps {
  currentUserRole: UserRole;
  onUsersChanged: () => void;
}

export default function UserManagement({
  currentUserRole,
  onUsersChanged,
}: UserManagementProps) {
  const isAdmin = currentUserRole === 'admin';
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [jobTitle, setJobTitle] = useState('Maintenance Technician');
  const [role, setRole] = useState<UserRole>('technician');
  const [submitting, setSubmitting] = useState(false);

  const getToken = async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  };

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/users', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load users.');
      setUsers(json.users || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getToken();
        const res = await fetch('/api/users', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Failed to load users.');
        if (active) setUsers(json.users || []);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load accounts.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          email,
          password,
          full_name: fullName,
          job_title: jobTitle,
          role: isAdmin ? role : 'technician',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create account.');

      setNotice(`Account created for ${fullName || email} (${ROLE_LABELS[isAdmin ? role : 'technician']}).`);
      setEmail('');
      setPassword('');
      setFullName('');
      setJobTitle('Maintenance Technician');
      setRole('technician');
      fetchUsers();
      onUsersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (user: Profile) => {
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: user.id,
          is_active: !user.is_active,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update account.');
      setNotice(`${user.full_name || user.email} is now ${!user.is_active ? 'Active' : 'Disabled'}.`);
      fetchUsers();
      onUsersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const changeRole = async (user: Profile, nextRole: UserRole) => {
    if (!isAdmin) return;
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: user.id, role: nextRole }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update role.');
      setNotice(`Updated ${user.full_name || user.email} to ${ROLE_LABELS[nextRole]}.`);
      fetchUsers();
      onUsersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Create Account Card */}
      <form onSubmit={handleCreateUser} className="bg-white rounded-2xl border p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4" />
              {isAdmin ? 'Add User Account' : 'Add Maintenance Technician Account'}
            </h3>
            <p className="text-xs text-slate-500">
              {isAdmin
                ? 'Administrators can create Admin, Engineer, Technician, or Requestor accounts.'
                : 'Engineers can create and manage Maintenance Technician accounts.'}
            </p>
          </div>
          <button
            type="button"
            onClick={fetchUsers}
            className="p-2 border rounded-lg hover:bg-slate-50"
            title="Refresh users"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl p-3 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl p-3">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full Name *"
            className="px-3 py-2 border rounded-lg"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email Address *"
            className="px-3 py-2 border rounded-lg"
          />
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Temp Password (min 6) *"
            className="px-3 py-2 border rounded-lg"
          />
          <input
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            placeholder="Job Title"
            className="px-3 py-2 border rounded-lg"
          />
          {isAdmin ? (
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="px-3 py-2 border rounded-lg bg-white font-medium"
            >
              <option value="technician">Maintenance Technician</option>
              <option value="engineer">Engineer</option>
              <option value="admin">Administrator</option>
              <option value="requestor">Requestor</option>
            </select>
          ) : (
            <div className="px-3 py-2 border rounded-lg bg-slate-50 text-slate-700 font-medium flex items-center">
              Role: Maintenance Technician
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            {submitting ? 'Creating...' : 'Create Account'}
          </button>
        </div>
      </form>

      {/* Accounts Table */}
      <div className="bg-white rounded-2xl border overflow-hidden">
        <div className="p-4 border-b">
          <h3 className="font-bold text-sm text-slate-900">Registered Accounts ({users.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b text-[11px] uppercase text-slate-500">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Email</th>
                <th className="p-3">Job Title</th>
                <th className="p-3">Role</th>
                <th className="p-3 text-center">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">
                    Loading users...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">
                    No user accounts found.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const canToggle = isAdmin || u.role === 'technician';
                  return (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="p-3 font-medium text-slate-900">{u.full_name || '—'}</td>
                      <td className="p-3 font-mono text-slate-600">{u.email}</td>
                      <td className="p-3 text-slate-600">{u.job_title || '—'}</td>
                      <td className="p-3">
                        {isAdmin ? (
                          <select
                            value={u.role}
                            onChange={(e) => changeRole(u, e.target.value as UserRole)}
                            className={`px-2 py-1 border rounded-full text-[11px] font-semibold ${ROLE_BADGE_CLASSES[u.role]}`}
                          >
                            <option value="admin">Administrator</option>
                            <option value="engineer">Engineer</option>
                            <option value="technician">Maintenance Technician</option>
                            <option value="requestor">Requestor</option>
                          </select>
                        ) : (
                          <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${ROLE_BADGE_CLASSES[u.role]}`}>
                            {ROLE_LABELS[u.role]}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            u.is_active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {u.is_active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        {canToggle ? (
                          <button
                            type="button"
                            onClick={() => toggleActive(u)}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                              u.is_active
                                ? 'border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100'
                                : 'border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                            }`}
                          >
                            {u.is_active ? (
                              <><UserX className="w-3.5 h-3.5" /> Disable</>
                            ) : (
                              <><UserCheck className="w-3.5 h-3.5" /> Enable</>
                            )}
                          </button>
                        ) : (
                          <span className="text-slate-400 text-[11px]">Protected</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
