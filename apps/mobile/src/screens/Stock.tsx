import { ScrollView, Text, View } from 'react-native';
import * as api from '../api';
import { Empty, Header, Loading, StatusBar } from '../components';
import { useRemote } from '../useRemote';
import { C, S } from '../theme';

export default function Stock() {
  const { data, state, updatedAt } = useRemote(async () => {
    const t = api.todayStr();
    const [inv, items] = await Promise.all([api.get('/inventory/summary'), api.get(`/reports/items?from=${t}&to=${t}`)]);
    return { inv, items };
  }, []);
  return (
    <View style={{ flex: 1 }}>
      <Header title="Stock & items" />
      <StatusBar state={state} updatedAt={updatedAt} />
      <ScrollView contentContainerStyle={S.pad}>
        {!data ? <Loading /> : (
          <>
            {data.inv.lowStock.length > 0 && (
              <View style={[S.card, { backgroundColor: C.redSoft, borderColor: '#f5c2c2' }]}>
                <Text style={[S.h2, { color: C.red }]}>Running low</Text>
                {data.inv.lowStock.map((i: any) => (
                  <View key={i.id} style={S.between}><Text style={{ color: C.ink }}>{i.name}</Text><Text style={{ color: C.red, fontWeight: '700' }}>{i.stock} {i.unit}</Text></View>
                ))}
              </View>
            )}
            <View style={S.card}>
              <Text style={S.h2}>Top sellers today</Text>
              {data.items.slice(0, 10).map((i: any) => (
                <View key={i.name} style={[S.between, { paddingVertical: 4 }]}>
                  <Text style={{ color: C.ink, flex: 1 }}>{i.name}</Text>
                  <Text style={{ color: C.muted, width: 50, textAlign: 'right' }}>{i.qty}</Text>
                  <Text style={{ color: C.ink, width: 80, textAlign: 'right' }}>{api.inr(i.amount)}</Text>
                </View>
              ))}
              {!data.items.length && <Empty text="No sales yet today." />}
            </View>
            <View style={S.card}>
              <Text style={S.h2}>Stock</Text>
              {data.inv.items.map((i: any) => (
                <View key={i.id} style={[S.between, { paddingVertical: 4 }]}>
                  <Text style={{ color: C.ink }}>{i.name}</Text>
                  <Text style={{ color: i.stock <= i.lowStockLevel ? C.red : C.ink, fontWeight: '600' }}>{i.stock} {i.unit}</Text>
                </View>
              ))}
              {!data.inv.items.length && <Empty text="No items have stock tracking turned on." />}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
