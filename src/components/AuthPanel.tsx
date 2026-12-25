import { useState, type FormEvent } from 'react';
import { Mail, Lock, CheckCircle2, AlertCircle, Eye, EyeOff } from 'lucide-react';
import {
  createAccountWithEmail,
  friendlyAuthError,
  isStandaloneAndroidWebView,
  requestPasswordReset,
  signInWithEmail,
} from '../lib/firebase';

interface AuthPanelProps {
  defaultEmail?: string;
  onGoogleSignIn: () => Promise<void> | void;
  onSuccess?: (message: string) => void;
  compact?: boolean;
}

export function AuthPanel({
  defaultEmail = '',
  onGoogleSignIn,
  onSuccess,
  compact = false,
}: AuthPanelProps) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const inAndroidApk = isStandaloneAndroidWebView();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (mode !== 'reset' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        await requestPasswordReset(email);
        setNotice('Password reset link sent. Check your inbox (and spam folder).');
      } else if (mode === 'signup') {
        await createAccountWithEmail(email, password);
        setNotice('Account created! Check your email inbox and tap the verification link to unlock Owner Studio.');
        onSuccess?.('Account created. Check your email to verify.');
      } else {
        await signInWithEmail(email, password);
        onSuccess?.('Signed in successfully.');
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* Mode Switcher */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl">
        <button
          type="button"
          onClick={() => { setMode('signin'); setError(''); setNotice(''); }}
          className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors ${
            mode === 'signin' ? 'bg-white dark:bg-[#1c212b] shadow-sm text-[#1f1f1f] dark:text-white' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => { setMode('signup'); setError(''); setNotice(''); }}
          className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors ${
            mode === 'signup' ? 'bg-white dark:bg-[#1c212b] shadow-sm text-[#1f1f1f] dark:text-white' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Create Account
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-start gap-2 text-left">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2 text-left">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-left">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Email address
          </label>
          <div className="relative">
            <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="bruicetalentampereza@gmail.com"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14171d] pl-10 pr-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        </div>

        {mode !== 'reset' && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Password
              </label>
              {mode === 'signin' && (
                <button
                  type="button"
                  onClick={() => { setMode('reset'); setError(''); setNotice(''); }}
                  className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#14171d] pl-10 pr-10 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors"
        >
          {busy
            ? 'Please wait...'
            : mode === 'reset'
              ? 'Send Reset Link'
              : mode === 'signup'
                ? 'Create Account'
                : 'Sign In with Email'}
        </button>

        {mode === 'reset' && (
          <button
            type="button"
            onClick={() => { setMode('signin'); setError(''); setNotice(''); }}
            className="w-full text-center text-xs text-slate-500 hover:text-[var(--accent)]"
          >
            Back to Sign In
          </button>
        )}
      </form>

      {!inAndroidApk && (
        <>
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span>or</span>
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>
          <button
            type="button"
            onClick={() => void onGoogleSignIn()}
            className="w-full rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1a1d24] hover:bg-slate-50 dark:hover:bg-slate-800 px-5 py-2.5 text-sm font-medium transition-colors"
          >
            Continue with Google
          </button>
        </>
      )}

      {inAndroidApk && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
          Email & Password works directly inside this Android app with no browser popups.
        </p>
      )}
    </div>
  );
}
