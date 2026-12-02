import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as api from '../api';
import { C, S } from '../theme';

export default function Login({ onLogin, onUnpair }: { onLogin: () => void; onUnpair: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [state, setState] = useState<api.ConnState | null>(null);

  useEffect(() => {
    api.health().then(setState);
  }, []);

  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      await api.login(password);
      setPassword('');
      onLogin();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      api.health().then(setState);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[S.screen, S.pad, { justifyContent: 'center' }]}>
      <Text style={S.h1}>Sign in</Text>
      {state === 'unreachable' && <Banner color={C.amber} bg={C.amberSoft} text="Outlet not reachable. Check the VPN app is on, and the outlet computer and its internet are on." />}
      {state === 'revoked' && <Banner color={C.red} bg={C.redSoft} text="This phone's access was removed at the outlet. Pair again." />}
      <View style={[S.card, { marginTop: 16 }]}>
        <Text style={S.label}>Password</Text>
        <TextInput style={S.input} value={password} onChangeText={setPassword} secureTextEntry autoFocus onSubmitEditing={submit} />
        {!!err && <Text style={S.error}>{err}</Text>}
        <Pressable style={[S.btn, { opacity: busy || !password ? 0.5 : 1 }]} disabled={busy || !password} onPress={submit}>
          <Text style={S.btnText}>{busy ? 'Signing in…' : 'Sign in'}</Text>
        </Pressable>
      </View>
      <Pressable style={S.btnGhost} onPress={onUnpair}><Text style={S.btnGhostText}>Pair with a different outlet</Text></Pressable>
    </SafeAreaView>
  );
}

export function Banner({ text, color, bg }: { text: string; color: string; bg: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 10, padding: 12, marginTop: 12 }}>
      <Text style={{ color, fontWeight: '600' }}>{text}</Text>
    </View>
  );
}
