import { useState } from 'react';
import { post } from '../api';
import { Field, attempt } from '../components/ui';

export default function Setup({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ businessName: '', adminUser: 'admin', adminName: 'Manager', adminPass: '', adminPin: '', ownerUser: 'owner', ownerName: '', ownerPass: '' });
  const [key, setKey] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await attempt(() =>
      post<{ recoveryKey: string }>('/setup', {
        businessName: f.businessName,
        admin: { username: f.adminUser, displayName: f.adminName, password: f.adminPass, pin: f.adminPin || undefined },
        owner: f.ownerName ? { username: f.ownerUser, displayName: f.ownerName, password: f.ownerPass } : undefined,
      }),
    );
    if (r) setKey(r.recoveryKey);
  };

  if (key)
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>Setup complete</h2>
          <p><b>Write down this backup recovery key</b> and keep it somewhere safe (not on this computer). You need it to restore backups on a new PC.</p>
          <pre className="key">{key}</pre>
          <button className="btn primary lg" onClick={onDone}>I have written it down</button>
        </div>
      </div>
    );

  return (
    <div className="center-screen">
      <form className="card narrow" onSubmit={submit}>
        <h2>Welcome — set up this outlet</h2>
        <p className="muted">All data stays on this computer.</p>
        <Field label="Restaurant / outlet name"><input required value={f.businessName} onChange={set('businessName')} /></Field>
        <h4>Manager (admin) account</h4>
        <div className="row">
          <Field label="Username"><input required value={f.adminUser} onChange={set('adminUser')} /></Field>
          <Field label="Name"><input required value={f.adminName} onChange={set('adminName')} /></Field>
        </div>
        <div className="row">
          <Field label="Password (min 8)"><input required type="password" value={f.adminPass} onChange={set('adminPass')} /></Field>
          <Field label="Quick PIN (4–6 digits)"><input inputMode="numeric" value={f.adminPin} onChange={set('adminPin')} /></Field>
        </div>
        <h4>Owner account (for the phone app)</h4>
        <div className="row">
          <Field label="Username"><input value={f.ownerUser} onChange={set('ownerUser')} /></Field>
          <Field label="Owner name"><input value={f.ownerName} onChange={set('ownerName')} placeholder="Leave empty to add later" /></Field>
        </div>
        {f.ownerName && <Field label="Owner password (min 8)"><input required type="password" value={f.ownerPass} onChange={set('ownerPass')} /></Field>}
        <button className="btn primary lg block">Finish setup</button>
      </form>
    </div>
  );
}
