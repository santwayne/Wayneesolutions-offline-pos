import { useEffect, useState } from 'react';
import { get, onSessionExpired, post, setSession, type SessionUser } from './api';
import { Toaster } from './components/ui';
import Setup from './screens/Setup';
import Login from './screens/Login';
import Billing from './screens/Billing';
import Bills from './screens/Bills';
import Shift from './screens/Shift';
import Admin from './screens/Admin';
import QrInbox from './components/QrInbox';

type Tab = 'billing' | 'bills' | 'shift' | 'admin';

export default function App() {
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [offline, setOffline] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [refresh, setRefresh] = useState<string | null>(null);
  const [business, setBusiness] = useState('');
  const [tab, setTab] = useState<Tab>('billing');
  const [shiftOpen, setShiftOpen] = useState<boolean | null>(null);
  const [printer, setPrinter] = useState<string | undefined>(undefined);

  const checkSetup = () =>
    get<{ needsSetup: boolean }>('/setup/status')
      .then((s) => {
        setOffline(false);
        setNeedsSetup(s.needsSetup);
      })
      .catch(() => setOffline(true));

  useEffect(() => {
    checkSetup();
    onSessionExpired(() => setUser(null));
  }, []);

  useEffect(() => {
    if (!user) return;
    get('/auth/me').then((m) => { setBusiness(m.business); setPrinter(m.printerName || undefined); }).catch(() => undefined);
    get('/pos/shift').then((s) => setShiftOpen(!!s)).catch(() => setShiftOpen(false));
  }, [user, tab]);

  const logout = async () => {
    if (refresh) await post('/auth/logout', { refreshToken: refresh }).catch(() => undefined);
    setSession(null, null);
    setUser(null);
    setTab('billing');
  };

  if (offline)
    return (
      <div className="center-screen">
        <h2>Starting the billing service…</h2>
        <p>If this does not go away, restart the computer or contact support.</p>
        <button className="btn primary" onClick={checkSetup}>Try again</button>
      </div>
    );
  if (needsSetup === null) return <div className="center-screen">Loading…</div>;
  if (needsSetup) return (<><Setup onDone={() => setNeedsSetup(false)} /><Toaster /></>);
  if (!user)
    return (
      <>
        <Login
          onLogin={(s) => {
            setSession(s.accessToken, s.refreshToken);
            setRefresh(s.refreshToken);
            setUser(s.user);
          }}
        />
        <Toaster />
      </>
    );

  const tabs: [Tab, string][] = [['billing', 'Billing'], ['bills', 'Bills'], ['shift', 'Shift & Cash']];
  if (user.role === 'admin') tabs.push(['admin', 'Admin']);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">{business || 'Offline POS'}</div>
        <nav>
          {tabs.map(([k, l]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
          ))}
        </nav>
        <QrInbox printerName={printer} />
        <div className="who">
          <span className={`dot ${shiftOpen ? 'on' : 'off'}`} title={shiftOpen ? 'Shift open' : 'No open shift'} />
          {user.displayName} · {user.role}
          <button className="btn ghost sm" onClick={logout}>Log out</button>
        </div>
      </header>
      <main className="content">
        {tab === 'billing' && (shiftOpen === false ? <NoShift onGo={() => setTab('shift')} /> : <Billing user={user} />)}
        {tab === 'bills' && <Bills user={user} />}
        {tab === 'shift' && <Shift onChange={() => get('/pos/shift').then((s) => setShiftOpen(!!s))} />}
        {tab === 'admin' && user.role === 'admin' && <Admin user={user} />}
      </main>
      <Toaster />
    </div>
  );
}

function NoShift({ onGo }: { onGo: () => void }) {
  return (
    <div className="center-screen">
      <h2>Open your shift to start billing</h2>
      <p>Count the cash in the drawer and enter it as opening cash.</p>
      <button className="btn primary lg" onClick={onGo}>Open shift</button>
    </div>
  );
}
