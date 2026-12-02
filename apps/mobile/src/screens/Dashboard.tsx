import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import * as api from '../api';
import { DatePicker, Header, Loading, StatusBar } from '../components';
import { useRemote } from '../useRemote';
import { C, S } from '../theme';

export default function Dashboard({ onSignOut, onRevoked }: { onSignOut: () => void; onRevoked: () => void }) {
  const [date, setDate] = useState(api.todayStr());
  const live = date === api.todayStr();
  const { data, state, updatedAt, reload } = useRemote(
    async () => {
      const [summary, hourly, open] = await Promise.all([
        api.get(`/dashboard/summary?date=${date}`),
        api.get(`/reports/hourly?from=${date}`),
        live ? api.get('/open-orders') : Promise.resolve([]),
      ]);
      return { summary, hourly, open };
    },
    [date],
    live ? 20_000 : 0,
  );

  const s = data?.summary;
  const payTotal = s ? s.payments.cash + s.payments.upi + s.payments.card + s.payments.other : 0;
  const peak = data ? Math.max(1, ...data.hourly.map((h: any) => h.netSales)) : 1;
  const hours = data?.hourly.filter((h: any) => h.hour >= 8) ?? [];

  useEffect(() => {
    if (state === 'auth') api.health().then((h) => h === 'revoked' && onRevoked());
  }, [state, onRevoked]);

  return (
    <View style={{ flex: 1 }}>
      <Header title="Outlet" right={<Pressable onPress={onSignOut}><Text style={{ color: '#c9cbe0', fontWeight: '600' }}>Sign out</Text></Pressable>} />
      <StatusBar state={state} updatedAt={updatedAt} />
      <ScrollView contentContainerStyle={S.pad} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
        <DatePicker date={date} onChange={setDate} />
        {!s ? (
          <Loading />
        ) : (
          <>
            <View style={[S.card, { backgroundColor: C.dark, borderColor: C.dark }]}>
              <Text style={{ color: '#c9cbe0', fontWeight: '600' }}>Net sales</Text>
              <Text style={{ color: '#fff', fontSize: 34, fontWeight: '800', marginTop: 2 }}>{api.inr(s.netSales)}</Text>
              <Text style={{ color: '#c9cbe0', marginTop: 4 }}>{s.invoiceCount} bills · avg {api.inr(s.averageBill)} · GST {api.inr(s.taxTotal)}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Tile label="Cancelled" value={`${s.cancelledCount}`} sub={api.inr(s.cancelledValue)} alert={s.cancelledCount > 0} />
              <Tile label="Discounts" value={api.inr(s.discounts)} />
              <Tile label="Alerts" value={`${s.alertsToday}`} alert={s.alertsToday > 0} />
            </View>
            <View style={S.card}>
              <Text style={S.h2}>Payments</Text>
              {(['cash', 'upi', 'card', 'other'] as const).filter((m) => s.payments[m] > 0 || m !== 'other').map((m) => (
                <View key={m} style={{ marginBottom: 8 }}>
                  <View style={S.between}><Text style={{ fontWeight: '600', color: C.ink }}>{m.toUpperCase()}</Text><Text style={{ color: C.ink }}>{api.inr(s.payments[m])}</Text></View>
                  <View style={{ height: 7, backgroundColor: C.line, borderRadius: 4, marginTop: 4 }}>
                    <View style={{ height: 7, borderRadius: 4, backgroundColor: C.brand, width: `${payTotal ? (s.payments[m] * 100) / payTotal : 0}%` }} />
                  </View>
                </View>
              ))}
            </View>
            <View style={S.card}>
              <Text style={S.h2}>Sales by hour</Text>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 90, gap: 3 }}>
                {hours.map((h: any) => (
                  <View key={h.hour} style={{ flex: 1, alignItems: 'center' }}>
                    <View style={{ width: '100%', height: Math.max(2, (h.netSales / peak) * 80), backgroundColor: h.netSales ? C.brand : C.line, borderRadius: 3 }} />
                  </View>
                ))}
              </View>
              <View style={S.between}><Text style={S.muted}>8 am</Text><Text style={S.muted}>4 pm</Text><Text style={S.muted}>11 pm</Text></View>
            </View>
            <View style={S.card}>
              <Text style={S.h2}>By order type</Text>
              {[['dine_in', 'Dine-in'], ['takeaway', 'Takeaway'], ['delivery', 'Delivery']].map(([k, l]) => (
                <View key={k} style={[S.between, { paddingVertical: 4 }]}>
                  <Text style={{ color: C.ink }}>{l}</Text>
                  <Text style={{ color: C.ink }}>{s.byOrderType[k].count} · {api.inr(s.byOrderType[k].total)}</Text>
                </View>
              ))}
            </View>
            {live && (
              <View style={S.card}>
                <Text style={S.h2}>Running now ({data!.open.length})</Text>
                {data!.open.map((o: any) => (
                  <View key={o.id} style={[S.between, { paddingVertical: 4 }]}>
                    <Text style={{ color: C.ink }}>{o.orderType === 'dine_in' ? `Table ${o.tableName}` : o.orderType} · since {api.timeOf(o.createdAt)}</Text>
                    <Text style={{ color: C.ink, fontWeight: '600' }}>{api.inr(o.runningTotal)}</Text>
                  </View>
                ))}
                {!data!.open.length && <Text style={S.muted}>No open tables or orders.</Text>}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Tile({ label, value, sub, alert }: { label: string; value: string; sub?: string; alert?: boolean }) {
  return (
    <View style={[S.card, { flex: 1, padding: 12 }, alert && { backgroundColor: C.redSoft, borderColor: '#f5c2c2' }]}>
      <Text style={[S.muted, { fontWeight: '600' }]}>{label}</Text>
      <Text style={{ fontSize: 20, fontWeight: '800', color: alert ? C.red : C.ink, marginTop: 2 }}>{value}</Text>
      {sub && <Text style={S.muted}>{sub}</Text>}
    </View>
  );
}
