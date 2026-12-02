import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import * as api from '../api';
import { Empty, Header, Loading, StatusBar } from '../components';
import { useRemote } from '../useRemote';
import { C, S } from '../theme';

export default function Alerts() {
  const [range, setRange] = useState<1 | 7 | 30>(1);
  const to = api.todayStr();
  const from = api.shiftDate(to, -(range - 1));
  const { data, state, updatedAt, reload } = useRemote(() => api.get(`/alerts?from=${from}&to=${to}&limit=200`), [range], range === 1 ? 30_000 : 0);
  return (
    <View style={{ flex: 1 }}>
      <Header title="Alerts" />
      <StatusBar state={state} updatedAt={updatedAt} />
      <FlatList
        contentContainerStyle={S.pad}
        data={data ?? []}
        keyExtractor={(a: any) => String(a.id)}
        onRefresh={reload}
        refreshing={false}
        ListHeaderComponent={
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            {([1, 7, 30] as const).map((r) => (
              <Pressable key={r} onPress={() => setRange(r)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: range === r ? C.dark : '#fff', borderWidth: 1, borderColor: C.line }}>
                <Text style={{ color: range === r ? '#fff' : C.ink, fontWeight: '600' }}>{r === 1 ? 'Today' : `${r} days`}</Text>
              </Pressable>
            ))}
          </View>
        }
        ListEmptyComponent={data ? <Empty text="No alerts. All good." /> : <Loading />}
        renderItem={({ item: a }: any) => {
          const color = a.severity === 'critical' ? C.red : a.severity === 'warning' ? C.amber : C.muted;
          const bg = a.severity === 'critical' ? C.redSoft : a.severity === 'warning' ? C.amberSoft : '#fff';
          return (
            <View style={{ backgroundColor: bg, borderLeftWidth: 4, borderLeftColor: color, borderRadius: 10, padding: 12, marginBottom: 8 }}>
              <Text style={{ color: C.ink, fontWeight: '600' }}>{a.message}</Text>
              <Text style={[S.muted, { marginTop: 4 }]}>{new Date(a.occurredAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
            </View>
          );
        }}
      />
    </View>
  );
}
