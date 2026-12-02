import { useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import * as api from '../api';
import { DatePicker, Empty, Header, Loading, StatusBar } from '../components';
import { useRemote } from '../useRemote';
import { C, S } from '../theme';

export default function Bills() {
  const [date, setDate] = useState(api.todayStr());
  const [sel, setSel] = useState<number | null>(null);
  const { data, state, updatedAt, reload } = useRemote(() => api.get(`/invoices?from=${date}&to=${date}&pageSize=100`), [date]);
  return (
    <View style={{ flex: 1 }}>
      <Header title="Bills" />
      <StatusBar state={state} updatedAt={updatedAt} />
      <FlatList
        contentContainerStyle={S.pad}
        data={data?.rows ?? []}
        keyExtractor={(r: any) => String(r.id)}
        onRefresh={reload}
        refreshing={false}
        ListHeaderComponent={<DatePicker date={date} onChange={setDate} />}
        ListEmptyComponent={data ? <Empty text="No bills for this day." /> : <Loading />}
        renderItem={({ item: r }: any) => (
          <Pressable onPress={() => setSel(r.id)} style={[S.card, { padding: 12, marginBottom: 8 }, r.status === 'cancelled' && { backgroundColor: C.redSoft }]}>
            <View style={S.between}>
              <Text style={{ fontWeight: '700', color: C.ink }}>{r.invoiceNumber}</Text>
              <Text style={{ fontWeight: '800', color: r.status === 'cancelled' ? C.red : C.ink, textDecorationLine: r.status === 'cancelled' ? 'line-through' : 'none' }}>{api.inr(r.grandTotal)}</Text>
            </View>
            <Text style={S.muted}>
              {api.timeOf(r.createdAt)} · {r.orderType === 'dine_in' ? `Table ${r.tableName}` : r.orderType} · {r.createdBy} · {(r.paymentMethods || '').toUpperCase()}
              {r.status === 'cancelled' ? ' · CANCELLED' : ''}
            </Text>
          </Pressable>
        )}
      />
      {sel && <BillDetail id={sel} onClose={() => setSel(null)} />}
    </View>
  );
}

function BillDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: inv } = useRemote(() => api.get(`/invoices/${id}`), [id]);
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ScrollView contentContainerStyle={S.pad}>
        <View style={S.between}>
          <Text style={S.h1}>{inv?.invoiceNumber ?? 'Bill'}</Text>
          <Pressable onPress={onClose}><Text style={S.btnGhostText}>Close</Text></Pressable>
        </View>
        {!inv ? <Loading /> : (
          <>
            <Text style={[S.muted, { marginBottom: 12 }]}>{new Date(inv.createdAt).toLocaleString('en-IN')} · {inv.createdBy}</Text>
            {inv.status === 'cancelled' && (
              <View style={{ backgroundColor: C.redSoft, padding: 12, borderRadius: 10, marginBottom: 12 }}>
                <Text style={{ color: C.red, fontWeight: '700' }}>Cancelled by {inv.cancelledBy}</Text>
                <Text style={{ color: C.red }}>“{inv.cancelReason}”</Text>
              </View>
            )}
            <View style={S.card}>
              {inv.items.map((it: any, i: number) => (
                <View key={i} style={[S.between, { paddingVertical: 4 }]}>
                  <Text style={{ color: C.ink, flex: 1 }}>{it.qty} × {it.description}</Text>
                  <Text style={{ color: C.ink }}>{api.inr(it.qty * it.unitPrice)}</Text>
                </View>
              ))}
              {inv.discount > 0 && <Row k={`Discount (${inv.discountReason})`} v={`−${api.inr(inv.discount)}`} />}
              <Row k="GST" v={api.inr(inv.taxTotal)} />
              <Row k="Total" v={api.inr(inv.grandTotal)} bold />
              <Text style={[S.muted, { marginTop: 8 }]}>Paid: {inv.payments.map((p: any) => `${p.method.toUpperCase()} ${api.inr(p.amount)}`).join(', ')}</Text>
              {inv.reprintCount > 0 && <Text style={{ color: C.amber, marginTop: 4 }}>Reprinted {inv.reprintCount}×</Text>}
            </View>
          </>
        )}
      </ScrollView>
    </Modal>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <View style={[S.between, { paddingTop: 6, marginTop: 4, borderTopWidth: bold ? 1 : 0, borderTopColor: C.line }]}>
      <Text style={{ color: C.ink, fontWeight: bold ? '800' : '400' }}>{k}</Text>
      <Text style={{ color: C.ink, fontWeight: bold ? '800' : '400' }}>{v}</Text>
    </View>
  );
}
