import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { shiftDate, todayStr } from './api';
import { C, S } from './theme';
import type { RemoteState } from './useRemote';

export function Header({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={{ backgroundColor: C.dark, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text style={{ color: '#fff', fontSize: 20, fontWeight: '800' }}>{title}</Text>
      {right}
    </View>
  );
}

/** Never shows stale data as live: when the outlet can't be reached the bar says so with the last good time. */
export function StatusBar({ state, updatedAt }: { state: RemoteState; updatedAt: Date | null }) {
  const map: Record<RemoteState, [string, string, string]> = {
    loading: ['Connecting to outlet…', C.muted, C.line],
    connected: ['Live from outlet', C.green, C.greenSoft],
    unreachable: ['Outlet offline — showing nothing new', C.amber, C.amberSoft],
    auth: ['Please sign in again', C.red, C.redSoft],
  };
  const [text, color, bg] = map[state];
  return (
    <View style={{ backgroundColor: bg, paddingVertical: 7, paddingHorizontal: 16, flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={{ color, fontWeight: '700', fontSize: 12.5 }}>● {text}</Text>
      {updatedAt && <Text style={{ color: C.muted, fontSize: 12 }}>updated {updatedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</Text>}
    </View>
  );
}

export function DatePicker({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const isToday = date === todayStr();
  const label = isToday ? 'Today' : date === shiftDate(todayStr(), -1) ? 'Yesterday' : new Date(date + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', weekday: 'short' });
  return (
    <View style={[S.between, { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.line, marginBottom: 12 }]}>
      <Pressable onPress={() => onChange(shiftDate(date, -1))} style={{ padding: 12 }}><Text style={{ fontSize: 18, color: C.brand }}>‹</Text></Pressable>
      <Text style={{ fontWeight: '700', color: C.ink }}>{label}</Text>
      <Pressable disabled={isToday} onPress={() => onChange(shiftDate(date, 1))} style={{ padding: 12, opacity: isToday ? 0.3 : 1 }}><Text style={{ fontSize: 18, color: C.brand }}>›</Text></Pressable>
    </View>
  );
}

export function Loading() {
  return <View style={{ padding: 40 }}><ActivityIndicator color={C.brand} /></View>;
}
export function Empty({ text }: { text: string }) {
  return <Text style={[S.muted, { textAlign: 'center', padding: 30 }]}>{text}</Text>;
}
