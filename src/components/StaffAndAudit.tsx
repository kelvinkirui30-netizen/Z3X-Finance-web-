import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  FileText,
  Search,
  Shield,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  removeStaffMember,
  upsertStaffMember,
} from '../services/firestoreService';
import { formatTimestampMs, resolveFirestoreTimeMs } from '../lib/format';
import {
  SUPER_ADMIN_EMAILS,
  type AuditLogRecord,
  type StaffRecord,
  type StaffRole,
} from '../types/z3x';

interface StaffAndAuditProps {
  userId: string | null;
  actorEmail: string;
  actorRole: StaffRole;
  staff: StaffRecord[];
  auditLogs: AuditLogRecord[];
}

export function StaffAndAudit({
  userId,
  actorEmail,
  actorRole,
  staff,
  auditLogs,
}: StaffAndAuditProps) {
  const [newEmail, setNewEmail] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<StaffRole>('ASSISTANT');
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [logSearch, setLogSearch] = useState('');

  const isSuperAdmin =
    SUPER_ADMIN_EMAILS.some(
      (e) => e.toLowerCase() === actorEmail.toLowerCase(),
    ) || actorRole === 'SUPER_ADMIN';

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        log.summary.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.actionType.toLowerCase().includes(q) ||
        log.deviceId.toLowerCase().includes(q),
    );
  }, [auditLogs, logSearch]);

  const handleAddStaff = async (e: FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    setStaffError(null);
    setStaffBusy(true);
    try {
      await upsertStaffMember({
        userId,
        email: newEmail,
        displayName: newDisplayName,
        role: newRole,
        active: true,
        actorEmail,
        actorRole,
      });
      setNewEmail('');
      setNewDisplayName('');
      setNewRole('ASSISTANT');
    } catch (err) {
      setStaffError(
        err instanceof Error ? err.message : 'Failed to save staff member.',
      );
    } finally {
      setStaffBusy(false);
    }
  };

  const handleToggleActive = async (member: StaffRecord) => {
    if (!userId) return;
    setStaffError(null);
    try {
      await upsertStaffMember({
        userId,
        staffId: member.id,
        email: member.email,
        displayName: member.displayName,
        role: member.role,
        active: !member.active,
        actorEmail,
        actorRole,
      });
    } catch (err) {
      setStaffError(
        err instanceof Error ? err.message : 'Failed to update staff status.',
      );
    }
  };

  const handleRemove = async (member: StaffRecord) => {
    if (!userId) return;
    setStaffError(null);
    try {
      await removeStaffMember({
        userId,
        staffId: member.id,
        targetEmail: member.email,
        actorEmail,
        actorRole,
      });
    } catch (err) {
      setStaffError(
        err instanceof Error ? err.message : 'Failed to remove staff member.',
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Staff RBAC Panel */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Staff Access & Role Management (RBAC)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Super Admins ({SUPER_ADMIN_EMAILS.join(', ')}) control role promotions, staff suspension, and terminal device overrides.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-sky-400">
            <Shield className="w-4 h-4" />
            <span>Your Role: {actorRole}</span>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {staffError && (
            <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
              {staffError}
            </div>
          )}

          <form
            onSubmit={(e) => void handleAddStaff(e)}
            className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-4">
              <label className="block text-xs text-slate-400 mb-1">
                Operator Email
              </label>
              <input
                type="email"
                required
                disabled={!userId || !isSuperAdmin}
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="operator@z3xfinance.co.ke"
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 disabled:opacity-50 min-h-[42px]"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs text-slate-400 mb-1">
                Display Name
              </label>
              <input
                type="text"
                required
                disabled={!userId || !isSuperAdmin}
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Grace Njeri"
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 disabled:opacity-50 min-h-[42px]"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs text-slate-400 mb-1">
                RBAC Role
              </label>
              <select
                disabled={!userId || !isSuperAdmin}
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as StaffRole)}
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 disabled:opacity-50 min-h-[42px]"
              >
                <option value="ASSISTANT">ASSISTANT (Notices & Check-ins)</option>
                <option value="ADMIN">ADMIN (Lock, Unlock, Release)</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN (Full Override)</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={!userId || !isSuperAdmin || staffBusy}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 min-h-[42px]"
              >
                <UserPlus className="w-4 h-4" />
                Add Staff
              </button>
            </div>
          </form>

          {staff.length === 0 ? (
            <div className="text-sm text-slate-400 py-4 text-center border border-dashed border-slate-800 rounded-lg">
              No additional staff accounts configured in Firestore yet.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-800/80 rounded-lg">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs text-slate-400 bg-[#0E1420]">
                    <th className="py-3 px-4">Operator</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {staff.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-100">
                          {m.displayName}
                        </div>
                        <div className="text-xs font-mono text-slate-400">
                          {m.email}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-sky-300">
                        {m.role}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono">
                        <span
                          className={
                            m.active ? 'text-emerald-400' : 'text-amber-400'
                          }
                        >
                          {m.active ? 'ACTIVE' : 'SUSPENDED'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        {isSuperAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(m)}
                              className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
                            >
                              {m.active ? 'Suspend' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRemove(m)}
                              aria-label={`Remove ${m.email}`}
                              className="p-1.5 text-red-400 hover:bg-red-950/50 rounded-lg inline-flex items-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Immutable Audit Trail */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Immutable Append-Only Audit Trail ({auditLogs.length})
              </h3>
              <p className="text-xs text-slate-400">
                Protected against updates and deletions in Firestore security rules.
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Filter actor, action, or summary..."
              className="w-full pl-9 pr-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs text-slate-100 min-h-[38px]"
            />
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No audit log entries recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400 bg-[#0E1420]">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Summary</th>
                  <th className="py-3 px-4 text-right">P-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-4 font-mono text-xs text-slate-400 whitespace-nowrap tabular-nums">
                      {formatTimestampMs(resolveFirestoreTimeMs(log.createdAt))}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-200 whitespace-nowrap">
                      {log.actionType}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div className="text-slate-200">{log.actorEmail}</div>
                      <div className="text-slate-500 font-mono">
                        {log.actorRole}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300 max-w-md">
                      {log.summary}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {log.p256Verified ? (
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verified
                        </span>
                      ) : (
                        <span className="text-xs font-mono text-slate-500">
                          Server
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
