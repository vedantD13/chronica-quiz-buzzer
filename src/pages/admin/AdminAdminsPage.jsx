import React, { useEffect, useState, useCallback } from 'react';
import { UserPlus, Trash, ShieldCheck } from '@phosphor-icons/react';
import { useAuth } from '../../contexts/AuthContext';
import { fetchAdmins, addCoAdmin, removeCoAdmin } from '../../services/competitionService';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ConfirmModal } from '../../components/ui/ConfirmModal';

export function AdminAdminsPage() {
  const { adminProfile } = useAuth();
  const [admins, setAdmins] = useState([]);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('quizmaster');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmAdmin, setConfirmAdmin] = useState(null);

  const loadAdmins = useCallback(async () => {
    try {
      const rows = await fetchAdmins();
      setAdmins(rows);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  const isSuperAdmin = adminProfile?.role === 'super_admin';

  const handleAdd = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await addCoAdmin({ email, fullName, role });
      setSuccess(`Granted ${role} access to ${email}.`);
      setEmail('');
      setFullName('');
      await loadAdmins();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveConfirmed = async () => {
    if (!confirmAdmin) return;
    setError('');
    try {
      await removeCoAdmin(confirmAdmin.id);
      await loadAdmins();
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirmAdmin(null);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-sm">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-success/10 border border-success/30 text-success text-sm">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-1">
          <CardHeader
            title="Grant Admin Access"
            subtitle={isSuperAdmin ? 'Assign role by registered email' : 'Super Admin required'}
          />
          <CardBody>
            <form onSubmit={handleAdd} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate mb-1">
                  Supabase Auth Email *
                </label>
                <input
                  type="email"
                  required
                  disabled={!isSuperAdmin}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="coquizmaster@school.edu"
                  className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate mb-1">
                  Display Name *
                </label>
                <input
                  type="text"
                  required
                  disabled={!isSuperAdmin}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Eleanor Vance"
                  className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate mb-1">
                  Role
                </label>
                <select
                  disabled={!isSuperAdmin}
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-parchment/40 border border-navy/20 text-sm disabled:opacity-60"
                >
                  <option value="quizmaster">Quizmaster</option>
                  <option value="scorer">Scorer</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={!isSuperAdmin || busy}
              >
                <UserPlus size={16} /> Add / Update Admin
              </Button>
            </form>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title={`Authorized Staff (${admins.length})`}
            subtitle="Users must exist in Supabase Authentication first"
          />
          <CardBody className="p-0 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-parchment/70 text-xs uppercase text-slate border-b border-parchment-dark">
                <tr>
                  <th className="px-5 py-3">Name</th>
                  <th className="px-5 py-3">Email</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-parchment-dark">
                {admins.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-3.5 font-semibold text-navy flex items-center gap-2">
                      <ShieldCheck size={16} className="text-gold-dark" />
                      {a.full_name}
                    </td>
                    <td className="px-5 py-3.5 text-slate">{a.email}</td>
                    <td className="px-5 py-3.5">
                      <Badge tone={a.role === 'super_admin' ? 'gold' : 'navy'}>{a.role}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {isSuperAdmin && a.id !== adminProfile?.id && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmAdmin(a)}
                          aria-label="Remove admin"
                        >
                          <Trash size={15} className="text-danger" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>
      </div>

      <ConfirmModal
        open={Boolean(confirmAdmin)}
        onClose={() => setConfirmAdmin(null)}
        title="Revoke Administrator Access"
        message={
          confirmAdmin
            ? `Remove administrator access for ${confirmAdmin.email}? They will no longer be able to access the Control Panel or Admin Console.`
            : ''
        }
        confirmLabel="Remove Access"
        onConfirm={handleRemoveConfirmed}
      />
    </div>
  );
}
