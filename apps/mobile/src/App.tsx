import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as api from './api';
import { C, S } from './theme';
import Pair from './screens/Pair';
import Login from './screens/Login';
import Dashboard from './screens/Dashboard';
import Bills from './screens/Bills';
import Staff from './screens/Staff';
import Alerts from './screens/Alerts';
import Stock from './screens/Stock';

type Phase = 'loading' | 'pair' | 'login' | 'app';
type Tab = 'today' | 'bills' | 'staff' | 'alerts' | 'stock';
const TABS: [Tab, string][] = [['today', 'Today'], ['bills', 'Bills'], ['staff', 'Staff'], ['alerts', 'Alerts'], ['stock', 'Stock']];

export default function App() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [tab, setTab] = useState<Tab>('today');
  // Bumping the session key unmounts every screen, which drops all business data held in memory.
  const [sessionKey, setSessionKey] = useState(0);
  const appState = useRef(AppState.currentState);

  const start = useCallback(async () => {
    const s = await api.loadSaved();
    if (!s.paired) return setPhase('pair');
    try {
      setPhase((await api.resume()) ? 'app' : 'login');
    } catch {
      setPhase('login'); // outlet unreachable or session expired — login screen shows the reason
    }
  }, []);

  useEffect(() => {
    start();
    const sub = AppState.addEventListener('change', (next) => {
      if (appState.current === 'active' && next.match(/inactive|background/)) {
        api.clearSession();
        setSessionKey((k) => k + 1);
        setPhase((p) => (p === 'app' ? 'loading' : p));
      }
      if (appState.current.match(/inactive|background/) && next === 'active') start();
      appState.current = next;
    });
    return () => sub.remove();
  }, [start]);

  const signOut = async () => {
    await api.logout();
    setSessionKey((k) => k + 1);
    setPhase('login');
  };
  const unpair = async () => {
    await api.forgetOutlet();
    setSessionKey((k) => k + 1);
    setPhase('pair');
  };

  return (
    <SafeAreaProvider>
      <StatusBar style={phase === 'app' ? 'light' : 'dark'} />
      {phase === 'loading' && (
        <View style={[S.screen, { justifyContent: 'center', alignItems: 'center' }]}>
          <ActivityIndicator color={C.brand} size="large" />
        </View>
      )}
      {phase === 'pair' && <Pair onPaired={() => setPhase('app')} />}
      {phase === 'login' && <Login onLogin={() => setPhase('app')} onUnpair={unpair} />}
      {phase === 'app' && (
        <SafeAreaView style={[S.screen, { backgroundColor: C.dark }]} edges={['top']}>
          <View key={sessionKey} style={{ flex: 1, backgroundColor: C.bg }}>
            {tab === 'today' && <Dashboard onSignOut={signOut} onRevoked={unpair} />}
            {tab === 'bills' && <Bills />}
            {tab === 'staff' && <Staff />}
            {tab === 'alerts' && <Alerts />}
            {tab === 'stock' && <Stock />}
          </View>
          <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line }}>
            <View style={{ flexDirection: 'row' }}>
              {TABS.map(([k, l]) => (
                <Pressable key={k} onPress={() => setTab(k)} style={{ flex: 1, paddingVertical: 12, alignItems: 'center' }}>
                  <Text style={{ fontWeight: '700', color: tab === k ? C.brand : C.muted }}>{l}</Text>
                </Pressable>
              ))}
            </View>
          </SafeAreaView>
        </SafeAreaView>
      )}
    </SafeAreaProvider>
  );
}
