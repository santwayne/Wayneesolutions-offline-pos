import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Device from 'expo-device';
import * as api from '../api';
import { C, S } from '../theme';

export default function Pair({ onPaired }: { onPaired: () => void }) {
  const [host, setHost] = useState('');
  const [port, setPort] = useState('4310');
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('owner');
  const [password, setPassword] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [perm, requestPerm] = useCameraPermissions();

  const onScan = (data: string) => {
    try {
      const q = JSON.parse(data);
      if (q.v !== 1 || !/^\d{6}$/.test(q.code)) throw new Error();
      if (q.host) setHost(q.host);
      if (q.port) setPort(String(q.port));
      setCode(q.code);
      setScanning(false);
    } catch {
      setErr('That QR code is not an outlet pairing code.');
      setScanning(false);
    }
  };

  const submit = async () => {
    setErr('');
    setBusy(true);
    try {
      await api.pair({ host: host.trim(), port: Number(port) || 4310 }, code.trim(), username.trim(), password, Device.deviceName || Device.modelName || 'Phone');
      setPassword('');
      onPaired();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(m === 'Cannot reach the outlet' ? 'Cannot reach the outlet. Is the VPN app connected, and is the outlet computer on?' : m);
    } finally {
      setBusy(false);
    }
  };

  if (scanning)
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => onScan(data)} />
        <Pressable style={[S.btn, { margin: 20 }]} onPress={() => setScanning(false)}><Text style={S.btnText}>Cancel</Text></Pressable>
      </View>
    );

  return (
    <SafeAreaView style={S.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={S.pad} keyboardShouldPersistTaps="handled">
          <Text style={S.h1}>Connect to your outlet</Text>
          <Text style={[S.muted, { marginTop: 6 }]}>1. Turn on the VPN app (Tailscale / WireGuard).{'\n'}2. On the outlet computer open Admin → Owner phones → Show pairing code.{'\n'}3. Scan it here.</Text>
          <Pressable
            style={S.btn}
            onPress={async () => {
              if (!perm?.granted && !(await requestPerm()).granted) return setErr('Camera permission is needed to scan. You can type the details instead.');
              setScanning(true);
            }}
          >
            <Text style={S.btnText}>Scan pairing QR</Text>
          </Pressable>
          <View style={[S.card, { marginTop: 16 }]}>
            <Text style={S.label}>Outlet VPN address</Text>
            <TextInput style={S.input} value={host} onChangeText={setHost} placeholder="100.x.y.z" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
            <Text style={S.label}>Port</Text>
            <TextInput style={S.input} value={port} onChangeText={setPort} keyboardType="number-pad" />
            <Text style={S.label}>6-digit pairing code</Text>
            <TextInput style={S.input} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
            <Text style={S.label}>Owner username</Text>
            <TextInput style={S.input} value={username} onChangeText={setUsername} autoCapitalize="none" />
            <Text style={S.label}>Password</Text>
            <TextInput style={S.input} value={password} onChangeText={setPassword} secureTextEntry />
            {!!err && <Text style={S.error}>{err}</Text>}
            <Pressable style={[S.btn, { opacity: busy || !host || code.length !== 6 || !password ? 0.5 : 1 }]} disabled={busy || !host || code.length !== 6 || !password} onPress={submit}>
              <Text style={S.btnText}>{busy ? 'Connecting…' : 'Pair this phone'}</Text>
            </Pressable>
          </View>
          <Text style={[S.muted, { textAlign: 'center', color: C.muted }]}>Sales data is never stored on this phone or any cloud.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
