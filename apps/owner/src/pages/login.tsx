import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Button } from '@multtae/ui';
import { api } from '../lib/api';
import { errMsg } from '../lib/errors';
import { formatPhone } from '../lib/format';
import { useAuth } from '../context/auth';
import { Field } from '../components/ui';

export default function LoginPage() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { setSession } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();

  const request = async (e?: FormEvent) => {
    e?.preventDefault(); setBusy(true); setError(null);
    try {
      const r = await api.post<{ challengeId: string; resendAfterSec: number }>('/auth/phone/request', { phone, purpose: 'SIGNUP' });
      setChallengeId(r.challengeId); setResendAt(Date.now() + r.resendAfterSec * 1000);
    } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  };
  const verify = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const r = await api.post<{ kind: string; accessToken: string }>('/auth/phone/verify', { challengeId, code }, { credentials: 'include' });
      await setSession(r.accessToken);
      nav(sp.get('returnTo') || '/select-business', { replace: true });
    } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <div><div className="text-3xl font-extrabold text-brand-primary">물때예약</div><p className="text-neutral-600">사장님·직원 로그인</p></div>
      {!challengeId ? (
        <form onSubmit={request} className="space-y-4">
          <Field label="휴대폰 번호"><input type="tel" inputMode="numeric" autoComplete="tel" placeholder="010-0000-0000" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} required className="text-xl" /></Field>
          {error && <p role="alert" className="text-status-closing">{error}</p>}
          <Button type="submit" loading={busy} disabled={phone.replace(/\D/g, '').length < 10}>인증번호 받기</Button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4">
          <p className="text-base">{phone}로 보낸 6자리 인증번호를 입력해 주세요.</p>
          <Field label="인증번호"><input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus className="text-center text-2xl tracking-widest" /></Field>
          {error && <p role="alert" className="text-status-closing">{error}</p>}
          <Button type="submit" loading={busy} disabled={code.length !== 6}>로그인</Button>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" size="md" onClick={() => { setChallengeId(null); setCode(''); }}>번호 변경</Button>
            <Button type="button" variant="secondary" size="md" disabled={Date.now() < resendAt} onClick={() => request()}>다시 받기</Button>
          </div>
        </form>
      )}
      {import.meta.env.DEV && <p className="text-xs text-neutral-400">로컬 인증번호: 000000 · 시드 사장님 010-1111-0010 / 0020 / 0030</p>}
    </main>
  );
}
