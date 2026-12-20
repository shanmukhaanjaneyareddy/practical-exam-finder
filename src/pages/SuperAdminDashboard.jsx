import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';

export default function SuperAdminDashboard() {
  const navigate = useNavigate();
  const [session, setSession] = useState(null);
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState({ type: '', text: '' });

  // Add Admin form
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newCampus, setNewCampus] = useState('');

  // Edit Admin modal/state
  const [editing, setEditing] = useState(null);

  // Super Admin self-credentials form
  const [selfEmail, setSelfEmail] = useState('');
  const [selfPassword, setSelfPassword] = useState('');

  useEffect(() => {
    const raw = localStorage.getItem('portal_admin_session');
    if (!raw) {
      navigate('/admin-portal');
      return;
    }
    const parsed = JSON.parse(raw);
    if (parsed.role !== 'super_admin') {
      navigate('/admin-portal/dashboard');
      return;
    }
    setSession(parsed);
    setSelfEmail(parsed.email);
    setSelfPassword(parsed.password || '');
    fetchAdmins();
  }, [navigate]);

  async function fetchAdmins() {
    setLoading(true);
    const { data, error } = await supabase
      .from('portal_admins')
      .select('*')
      .eq('role', 'admin')
      .order('created_at', { ascending: true });
    if (!error) setAdmins(data || []);
    setLoading(false);
  }

  function handleLogout() {
    localStorage.removeItem('portal_admin_session');
    navigate('/admin-portal');
  }

  async function handleAddAdmin(e) {
    e.preventDefault();
    setMsg({ type: '', text: '' });
    if (!newEmail.trim() || !newPassword.trim() || !newCampus.trim()) return;

    const { error } = await supabase.from('portal_admins').insert({
      email: newEmail.trim().toLowerCase(),
      password: newPassword.trim(),
      campus: newCampus.trim().toUpperCase(),
      role: 'admin'
    });

    if (error) {
      setMsg({ type: 'error', text: error.message });
      return;
    }
    setNewEmail('');
    setNewPassword('');
    setNewCampus('');
    setMsg({ type: 'success', text: 'Campus admin added successfully.' });
    fetchAdmins();
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editing) return;
    setMsg({ type: '', text: '' });

    const { error } = await supabase
      .from('portal_admins')
      .update({
        email: editing.email.trim().toLowerCase(),
        password: editing.password.trim(),
        campus: editing.campus.trim().toUpperCase(),
        updated_at: new Date().toISOString()
      })
      .eq('id', editing.id);

    if (error) {
      setMsg({ type: 'error', text: error.message });
      return;
    }
    setEditing(null);
    setMsg({ type: 'success', text: 'Admin details updated.' });
    fetchAdmins();
  }

  async function handleDeleteAdmin(admin) {
    if (!window.confirm(`Delete admin ${admin.email} (${admin.campus})?`)) return;
    const { error } = await supabase.from('portal_admins').delete().eq('id', admin.id);
    if (error) {
      setMsg({ type: 'error', text: error.message });
      return;
    }
    setMsg({ type: 'success', text: 'Admin deleted.' });
    fetchAdmins();
  }

  async function handleUpdateSelf(e) {
    e.preventDefault();
    if (!session) return;
    setMsg({ type: '', text: '' });

    const updatedEmail = selfEmail.trim().toLowerCase();
    const updatedPass = selfPassword.trim();
    if (!updatedEmail || !updatedPass) return;

    const { error } = await supabase
      .from('portal_admins')
      .update({
        email: updatedEmail,
        password: updatedPass,
        updated_at: new Date().toISOString()
      })
      .eq('id', session.id);

    if (error) {
      setMsg({ type: 'error', text: error.message });
      return;
    }
    const nextSession = { ...session, email: updatedEmail, password: updatedPass };
    localStorage.setItem('portal_admin_session', JSON.stringify(nextSession));
    setSession(nextSession);
    setMsg({ type: 'success', text: 'Super Admin ID & password updated.' });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-indigo-950 text-white px-6 py-4 flex items-center justify-between shadow">
        <div>
          <h1 className="text-xl font-bold">Super Admin Portal</h1>
          <p className="text-xs text-indigo-200">{session?.email}</p>
        </div>
        <button
          onClick={handleLogout}
          className="px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg text-sm font-semibold cursor-pointer"
        >
          Logout
        </button>
      </header>

      <main className="max-w-5xl mx-auto p-6 space-y-6">
        {msg.text && (
          <div className={`p-3 rounded-lg text-sm font-medium ${msg.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
            {msg.text}
          </div>
        )}

        {/* Add Admin Card */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
          <h2 className="text-lg font-bold text-slate-800 mb-4">Add New Campus Admin</h2>
          <form onSubmit={handleAddAdmin} className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="email"
              required
              placeholder="Admin ID (email)"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              placeholder="Password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              placeholder="Campus (e.g., ADCRJY)"
              value={newCampus}
              onChange={(e) => setNewCampus(e.target.value)}
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
            />
            <button
              type="submit"
              className="bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer"
            >
              Add Admin
            </button>
          </form>
        </section>

        {/* Existing Admins List */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
          <h2 className="text-lg font-bold text-slate-800 mb-4">Existing Campus Admins</h2>
          {loading ? (
            <p className="text-sm text-slate-500">Loading admins...</p>
          ) : admins.length === 0 ? (
            <p className="text-sm text-slate-500">No campus admins added yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3">Admin ID</th>
                    <th className="py-2.5 px-3">Current Password</th>
                    <th className="py-2.5 px-3">Campus</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {admins.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-medium text-slate-800">{a.email}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-700">{a.password}</td>
                      <td className="py-2.5 px-3">
                        <span className="inline-block bg-indigo-100 text-indigo-800 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                          {a.campus}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-2">
                        <button
                          onClick={() => setEditing({ ...a })}
                          className="text-blue-600 hover:underline font-semibold text-xs cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeleteAdmin(a)}
                          className="text-red-600 hover:underline font-semibold text-xs cursor-pointer"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Edit Admin Modal */}
        {editing && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <form onSubmit={handleSaveEdit} className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md space-y-4">
              <h3 className="text-lg font-bold text-slate-800">Edit Admin Details</h3>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Admin ID</label>
                <input
                  type="email"
                  required
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
                <input
                  type="text"
                  required
                  value={editing.password}
                  onChange={(e) => setEditing({ ...editing, password: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Campus</label>
                <input
                  type="text"
                  required
                  value={editing.campus}
                  onChange={(e) => setEditing({ ...editing, campus: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-700 text-white rounded-lg text-sm font-semibold cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Super Admin Self Credentials */}
        <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
          <h2 className="text-lg font-bold text-slate-800 mb-4">Change Super Admin ID & Password</h2>
          <form onSubmit={handleUpdateSelf} className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="email"
              required
              value={selfEmail}
              onChange={(e) => setSelfEmail(e.target.value)}
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              placeholder="Super Admin ID"
            />
            <input
              type="text"
              required
              value={selfPassword}
              onChange={(e) => setSelfPassword(e.target.value)}
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              placeholder="New Password"
            />
            <button
              type="submit"
              className="bg-slate-800 hover:bg-slate-900 text-white rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer"
            >
              Update My Credentials
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}