'use client';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CommandCenter } from '@/components/layout/command-center';
import { API_URL, fetchCreatorAccount, getAccessToken, refreshCreatorSession, setAccessToken } from '@/lib/auth-client';

type AccountState = {
  creator: { id: string; email: string; displayName: string };
  permissions: string[];
  emergencyStopped: boolean;
  emergencyStopReason: string | null;
};

export default function HomePage() {
  const [account, setAccount] = useState<AccountState | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resumePassword, setResumePassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadAccount = async () => setAccount(await fetchCreatorAccount());

  useEffect(() => {
    let active = true;
    refreshCreatorSession().then(async () => {
      const state = await fetchCreatorAccount();
      if (active) setAccount(state);
    }).catch(() => {
      setAccessToken(null);
      if (active) setAccount(null);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!account) return;
    const timer = window.setInterval(async () => {
      try { await refreshCreatorSession(); }
      catch { setAccessToken(null); setAccount(null); }
    }, 8 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [account?.creator.id]);

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/auth/${mode === 'register' ? 'register' : 'login'}`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, ...(mode === 'register' ? { displayName } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Authentication failed');
      setAccessToken(result.accessToken);
      await loadAccount();
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally { setSubmitting(false); }
  };

  const logout = async () => {
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST', credentials: 'include',
        headers: { Authorization: `Bearer ${getAccessToken()}` },
      });
    } finally { setAccessToken(null); setAccount(null); }
  };

  const emergencyStop = async () => {
    const response = await fetch(`${API_URL}/security/emergency-stop`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Creator activated Emergency Stop' }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Emergency Stop failed');
    await loadAccount();
  };

  const resume = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch(`${API_URL}/security/resume`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: resumePassword }),
    });
    const result = await response.json();
    if (!response.ok) { setError(result.error ?? 'Unable to resume'); return; }
    setResumePassword('');
    await loadAccount();
  };

  if (loading) return <main className="min-h-screen grid place-items-center bg-aicomp-bg text-aicomp-text">Memulihkan sesi kreator…</main>;

  if (!account) return (
    <main className="min-h-screen grid place-items-center bg-aicomp-bg px-4 py-10 text-aicomp-text">
      <form onSubmit={submitAuth} className="w-full max-w-md space-y-5 rounded-2xl border border-white/10 bg-white/5 p-6 shadow-2xl">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-cyan-400">AIComp · Creator Security</p>
          <h1 className="mt-2 text-3xl font-bold">{mode === 'register' ? 'Buat akun kreator' : 'Masuk ke AIComp'}</h1>
          <p className="mt-2 text-sm text-white/60">Akun kreator adalah identitas dan pusat kendali pribadi JARVIS.</p>
        </div>
        {mode === 'register' && <label className="block space-y-2 text-sm">Nama kreator
          <input required minLength={2} maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
        </label>}
        <label className="block space-y-2 text-sm">Email
          <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
        </label>
        <label className="block space-y-2 text-sm">Password
          <input required type="password" minLength={12} maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
          {mode === 'register' && <span className="text-xs text-white/50">Minimal 12 karakter.</span>}
        </label>
        {error && <p role="alert" className="rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        <button disabled={submitting} className="w-full rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">
          {submitting ? 'Memproses…' : mode === 'register' ? 'Buat akun kreator' : 'Masuk'}
        </button>
        <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }} className="w-full text-sm text-cyan-300">
          {mode === 'login' ? 'Belum punya akun? Daftar kreator' : 'Sudah punya akun? Masuk'}
        </button>
      </form>
    </main>
  );

  return <div className="min-h-screen bg-aicomp-bg text-aicomp-text">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
      <div><p className="text-xs uppercase tracking-widest text-cyan-400">Creator Account</p>
        <p className="font-semibold">{account.creator.displayName}</p>
        <p className="text-xs text-white/50">{account.creator.email}</p></div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void emergencyStop().catch((err) => setError(err instanceof Error ? err.message : 'Emergency Stop failed'))} className="rounded-lg border border-red-400/50 px-3 py-2 text-sm font-semibold text-red-300">Emergency Stop</button>
        <button onClick={() => void logout()} className="rounded-lg border border-white/15 px-3 py-2 text-sm">Keluar</button>
      </div>
    </header>
    {account.emergencyStopped ? <main className="mx-auto max-w-xl space-y-4 px-4 py-16">
      <h1 className="text-2xl font-bold text-red-300">JARVIS dihentikan sementara</h1>
      <p className="text-white/70">Sesi aktif milik akun ini dihentikan. Masukkan password untuk mengaktifkannya kembali.</p>
      <form onSubmit={(event) => void resume(event)} className="space-y-3">
        <input type="password" required value={resumePassword} onChange={(e) => setResumePassword(e.target.value)} placeholder="Password akun kreator" className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-3" />
        <button className="rounded-lg bg-cyan-500 px-4 py-3 font-semibold text-slate-950">Aktifkan kembali JARVIS</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </main> : <CommandCenter />}
  </div>;
}
