import { useState } from 'react';
import { post } from '../api';
import { Field, attempt } from '../components/ui';

export default function Login({ onLogin }: { onLogin: (s: any) => void }) {
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [username, setUsername] = useState('');
  const [secret, setSecret] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = await attempt(() =>
      mode === 'pin' ? post('/auth/pin-login', { username, pin: secret }) : post('/auth/login', { username, password: secret }),
    );
    setSecret('');
    if (s) onLogin(s);
  };

  return (
    <div className="center-screen">
      <form className="card login" onSubmit={submit}>
        <h2>Sign in</h2>
        <div className="seg">
          <button type="button" className={mode === 'pin' ? 'active' : ''} onClick={() => setMode('pin')}>PIN</button>
          <button type="button" className={mode === 'password' ? 'active' : ''} onClick={() => setMode('password')}>Password</button>
        </div>
        <Field label="Username"><input autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
        <Field label={mode === 'pin' ? 'PIN' : 'Password'}>
          <input required type="password" inputMode={mode === 'pin' ? 'numeric' : undefined} value={secret} onChange={(e) => setSecret(e.target.value)} />
        </Field>
        <button className="btn primary lg block">Sign in</button>
      </form>
    </div>
  );
}
