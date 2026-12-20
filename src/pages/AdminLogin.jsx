import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';

export default function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

    async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data: admin, error: qErr } = await supabase
        .from('portal_admins')
        .select('*')
        .eq('email', email.trim().toLowerCase())
        .eq('password', password.trim())
        .maybeSingle();

      if (qErr || !admin) {
        setError(qErr ? qErr.message : 'Invalid Admin ID or Password');
        return;
      }
      localStorage.setItem('portal_admin_session', JSON.stringify(admin));
      navigate(admin.role === 'super_admin' ? '/super-admin' : '/admin-portal/dashboard');
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-md rounded-2xl shadow-md border border-slate-200 p-8">
        <h2 className="text-xl font-bold text-slate-900 text-center">Admin Sign In</h2>
        <p className="text-sm text-slate-500 text-center mt-1 mb-6">Practical Exam Portal Management</p>
        <form onSubmit={handleLogin} className="space-y-4">
          <input
            type="email"
            placeholder="Admin Email / ID"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full px-4 py-2.5 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="relative">
            <input
              type={showPass ? 'text' : 'password'}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full px-4 py-2.5 pr-16 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={() => setShowPass(!showPass)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              {showPass ? 'Hide' : 'Show'}
            </button>
          </div>
          {error && <p className="text-red-600 text-sm break-words">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Login'}
          </button>
        </form>
      </div>
    </div>
  );
}