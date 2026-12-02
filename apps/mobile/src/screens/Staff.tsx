import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import * as api from '../api';
import { DatePicker, Empty, Header, Loading, StatusBar } from '../components';
import { useRemote } from '../useRemote';
import { C, S } from '../theme';

export default function Staff() {
  const [date, setDate] = useState(api.todayStr());
  const { data, state, updatedAt } = useRemote(async () => {
    const [staff, shifts] = await Promise.all([api.get(`/staff/sales?date=${date}`), api.get(`/shifts?from=${date}&to=${date}`)]);
    return { staff, shifts };
  }, [date]);
  return (
    <View style={{ flex: 1 }}>
      <Header title="Staff" />
      <StatusBar state={state} updatedAt={updatedAt} />
      <ScrollView contentContainerStyle={S.pad}>
        <DatePicker date={date} onChange={setDate} />
        {!data ? <Loading /> : (
          <>
            {data.staff.filter((s: any) => s.invoiceCount || s.cancellations || s.drawerNoSale).map((s: any) => (
              <View key={s.id} style={S.card}>
                <View style={S.between}>
                  <Text style={S.h2}>{s.name}</Text>
                  <Text style={{ fontWeight: '800', color: C.ink }}>{api.inr(s.netSales)}</Text>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Pill label="Bills" value={s.invoiceCount} />
                  <Pill label="Cancelled" value={s.cancellations} bad />
                  <Pill label="Removed after KOT" value={s.voidsAfterKot} bad />
                  <Pill label="Reprints" value={s.reprints} bad />
                  <Pill label="Drawer, no sale" value={s.drawerNoSale} bad />
                  <Pill label="Discounts" value={api.inr(s.discounts)} />
                  <Pill label="Cash ±" value={api.inr(s.cashVariance)} bad={s.cashVariance < 0} />
                </View>
              </View>
            ))}
            {!data.staff.some((s: any) => s.invoiceCount) && <Empty text="No staff activity for this day." />}
            {data.shifts.length > 0 && (
              <View style={S.card}>
                <Text style={S.h2}>Shifts</Text>
                {data.shifts.map((sh: any) => (
                  <View key={sh.id} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line }}>
                    <Text style={{ color: C.ink, fontWeight: '600' }}>{sh.userName} · {api.timeOf(sh.openedAt)}–{sh.closedAt ? api.timeOf(sh.closedAt) : 'open'}</Text>
                    {sh.closedAt && (
                      <Text style={{ color: sh.variance < 0 ? C.red : C.muted }}>
                        Expected {api.inr(sh.expectedCash)} · counted {api.inr(sh.countedCash)}{sh.variance ? ` · ${sh.variance < 0 ? 'short' : 'excess'} ${api.inr(Math.abs(sh.variance))}` : ' · matched'}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Pill({ label, value, bad }: { label: string; value: number | string; bad?: boolean }) {
  const hot = bad && value !== 0 && value !== '₹0';
  return (
    <View style={{ backgroundColor: hot ? C.redSoft : C.bg, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 }}>
      <Text style={{ fontSize: 11.5, color: C.muted }}>{label}</Text>
      <Text style={{ fontWeight: '800', color: hot ? C.red : C.ink }}>{value}</Text>
    </View>
  );
}
