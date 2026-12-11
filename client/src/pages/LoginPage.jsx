import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, ShieldAlert, Smartphone } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch } from '../lib/api.js';

export default function LoginPage() {
  const { user, applyLogin, toast } = useApp();
  const navigate = useNavigate();
  const [tab, setTab] = useState('otp');
  const [otpMode, setOtpMode] = useState('demo');
  const [mobile, setMobile] = useState('');
  const [step, setStep] = useState('phone');
  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [demoOtp, setDemoOtp] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const otpRefs = useRef([]);

  useEffect(() => {
    if (user) navigate('/app', { replace: true });
  }, [user, navigate]);

  useEffect(() => {
    apiFetch('/api/auth/mode')
      .then((d) => setOtpMode(d.otpMode || 'disabled'))
      .catch(() => {});
  }, []);

  const cleanMobile = mobile.replace(/\D/g, '').slice(0, 10);

  const handleRequestOtp = async (e) => {
    e?.preventDefault();
    setError('');
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      setError('Enter a valid 10-digit Indian mobile number starting with 6–9.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({ mobile: cleanMobile }),
      });
      setOtpMode(data.mode || otpMode);
      setDemoOtp(data.demoOtp || '');
      setDigits(['', '', '', '', '', '']);
      setStep('otp');
      window.setTimeout(() => otpRefs.current[0]?.focus(), 60);
      toast(
        data.mode === 'demo'
          ? 'Demo OTP generated on screen (no real SMS was sent).'
          : 'OTP sent via SMS to +91 ' + cleanMobile
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e?.preventDefault();
    setError('');
    const code = digits.join('');
    if (code.length !== 6) {
      setError('Enter all 6 OTP digits.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ mobile: cleanMobile, code }),
      });
      await applyLogin(data);
      toast('Signed in successfully.');
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordLogin = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      setError('Enter a valid 10-digit Indian mobile number starting with 6–9.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiFetch('/api/auth/password/login', {
        method: 'POST',
        body: JSON.stringify({ mobile: cleanMobile, password }),
      });
      await applyLogin(data);
      toast('Signed in with password.');
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const onDigitChange = (idx, val) => {
    const d = val.replace(/\D/g, '').slice(-1);
    const next = [...digits];
    next[idx] = d;
    setDigits(next);
    setError('');
    if (d && otpRefs.current[idx + 1]) otpRefs.current[idx + 1].focus();
  };

  const onDigitKeyDown = (idx, e) => {
    if (e.key === 'Backspace' && !digits[idx] && otpRefs.current[idx - 1]) {
      otpRefs.current[idx - 1].focus();
    }
  };

  const onDigitPaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    setDigits(Array.from({ length: 6 }, (_, i) => pasted[i] || ''));
    if (pasted.length === 6) otpRefs.current[5]?.focus();
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#09090b] px-4 py-16">
      <Link
        to="/"
        className="absolute left-5 top-5 inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold text-[#f5f1e8] hover:bg-white/10"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back
      </Link>

      <div className="w-full max-w-md">
        <div className="mb-7 flex justify-center">
          <div className="font-display flex items-center gap-2.5 text-2xl font-bold">
            <span className="font-devanagari grid h-10 w-10 place-items-center rounded-xl border border-[#ff8a1e]/40 bg-[#ff8a1e]/10 text-[#ff8a1e]">
              स
            </span>
            Sahayak AI
          </div>
        </div>

        <div className="rounded-3xl border border-white/15 bg-[#111115] p-7 shadow-2xl">
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#18181e] p-1">
            <button
              type="button"
              onClick={() => {
                setTab('otp');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
                tab === 'otp' ? 'bg-[#ff8a1e] text-[#1b0e02]' : 'text-[#99959f] hover:text-[#f5f1e8]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              Mobile OTP
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('password');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
                tab === 'password' ? 'bg-[#ff8a1e] text-[#1b0e02]' : 'text-[#99959f] hover:text-[#f5f1e8]'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Password
            </button>
          </div>

          {tab === 'otp' && step === 'phone' && (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Sign in with mobile</h1>
                <p className="mt-1 text-xs text-[#99959f]">
                  Enter your 10-digit Indian mobile number (+91).
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#99959f]">
                  Mobile Number
                </label>
                <div className="grid grid-cols-[68px_1fr] gap-2">
                  <div className="grid h-12 place-items-center rounded-xl border border-white/15 bg-[#18181e] text-sm font-bold">
                    +91
                  </div>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={cleanMobile}
                    onChange={(e) => {
                      setMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                      setError('');
                    }}
                    placeholder="9876543210"
                    className="h-12 w-full rounded-xl border border-white/15 bg-[#18181e] px-4 text-sm text-[#f5f1e8] outline-none focus:border-[#ff8a1e]"
                  />
                </div>
              </div>

              {otpMode === 'demo' && (
                <div className="rounded-xl border border-[#5794ff]/25 bg-[#5794ff]/10 p-3 text-xs text-[#a5c5ff]">
                  <strong className="mb-0.5 flex items-center gap-1.5 text-[#f5f1e8]">
                    <ShieldAlert className="h-3.5 w-3.5 text-[#5794ff]" />
                    Demo OTP Mode (Testing Only — No Real SMS Sent)
                  </strong>
                  Use <button type="button" onClick={() => setMobile('9999999999')} className="font-bold underline">9999999999</button> or any valid 10-digit number starting with 6–9. The test OTP will appear on the next step.
                </div>
              )}

              {error && <p className="text-xs font-medium text-[#ff5f57]">{error}</p>}

              <button
                type="submit"
                disabled={busy}
                className="h-12 w-full rounded-xl bg-[#ff8a1e] text-sm font-bold text-[#1b0e02] transition hover:bg-[#ff9c3c] disabled:opacity-50"
              >
                {busy ? 'Sending OTP…' : 'Send OTP'}
              </button>
            </form>
          )}

          {tab === 'otp' && step === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Verify OTP</h1>
                <p className="mt-1 text-xs text-[#99959f]">
                  Enter the 6-digit code for +91 {cleanMobile}.
                </p>
              </div>

              <div className="grid grid-cols-6 gap-2" onPaste={onDigitPaste}>
                {digits.map((d, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    aria-label={`OTP digit ${idx + 1}`}
                    value={d}
                    onChange={(e) => onDigitChange(idx, e.target.value)}
                    onKeyDown={(e) => onDigitKeyDown(idx, e)}
                    className="h-13 w-full rounded-xl border border-white/15 bg-[#18181e] text-center text-xl font-extrabold text-[#f5f1e8] outline-none focus:border-[#ff8a1e]"
                  />
                ))}
              </div>

              {demoOtp && (
                <div className="flex items-center justify-between rounded-xl border border-[#ffc044]/30 bg-[#ffc044]/10 p-3 text-xs text-[#ffd77a]">
                  <div>
                    <strong className="block">Demo OTP: {demoOtp}</strong>
                    <span className="text-[11px] opacity-85">Testing mode only — not a real SMS</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDigits(demoOtp.split(''))}
                    className="rounded-lg bg-[#ffc044] px-3 py-1.5 text-[11px] font-bold text-[#1b0e02]"
                  >
                    Fill OTP
                  </button>
                </div>
              )}

              {error && <p className="text-xs font-medium text-[#ff5f57]">{error}</p>}

              <div className="flex justify-between text-xs font-semibold text-[#99959f]">
                <button type="button" onClick={() => setStep('phone')} className="hover:text-[#f5f1e8]">
                  ← Change number
                </button>
                <button type="button" onClick={handleRequestOtp} disabled={busy} className="hover:text-[#f5f1e8]">
                  Resend OTP
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="h-12 w-full rounded-xl bg-[#ff8a1e] text-sm font-bold text-[#1b0e02] transition hover:bg-[#ff9c3c] disabled:opacity-50"
              >
                {busy ? 'Signing in…' : 'Verify & Sign In'}
              </button>
            </form>
          )}

          {tab === 'password' && (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Password Sign In</h1>
                <p className="mt-1 text-xs text-[#99959f]">
                  For accounts that set a password in Settings → Account.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#99959f]">
                  Mobile Number
                </label>
                <div className="grid grid-cols-[68px_1fr] gap-2">
                  <div className="grid h-12 place-items-center rounded-xl border border-white/15 bg-[#18181e] text-sm font-bold">
                    +91
                  </div>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={cleanMobile}
                    onChange={(e) => {
                      setMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                      setError('');
                    }}
                    placeholder="9876543210"
                    className="h-12 w-full rounded-xl border border-white/15 bg-[#18181e] px-4 text-sm text-[#f5f1e8] outline-none focus:border-[#ff8a1e]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#99959f]">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError('');
                  }}
                  placeholder="••••••••"
                  className="h-12 w-full rounded-xl border border-white/15 bg-[#18181e] px-4 text-sm text-[#f5f1e8] outline-none focus:border-[#ff8a1e]"
                />
              </div>

              {error && <p className="text-xs font-medium text-[#ff5f57]">{error}</p>}

              <button
                type="submit"
                disabled={busy}
                className="h-12 w-full rounded-xl bg-[#ff8a1e] text-sm font-bold text-[#1b0e02] transition hover:bg-[#ff9c3c] disabled:opacity-50"
              >
                {busy ? 'Signing in…' : 'Sign In with Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
