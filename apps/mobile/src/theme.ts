import { StyleSheet } from 'react-native';

export const C = {
  bg: '#f4f6fb', card: '#ffffff', ink: '#18223a', muted: '#6b778f', line: '#e3e8f2',
  brand: '#c2410c', brandSoft: '#fff1e8', dark: '#1e1b2e',
  green: '#15803d', greenSoft: '#e8f7ee', red: '#c62828', redSoft: '#fdecec', amber: '#b45309', amberSoft: '#fff6e0',
};

export const S = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  pad: { padding: 16 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  h1: { fontSize: 24, fontWeight: '800', color: C.ink },
  h2: { fontSize: 17, fontWeight: '700', color: C.ink, marginBottom: 10 },
  muted: { color: C.muted, fontSize: 13 },
  label: { color: C.muted, fontSize: 12, fontWeight: '600', marginBottom: 4, marginTop: 10 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, color: C.ink },
  btn: { backgroundColor: C.brand, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  btnGhost: { paddingVertical: 12, alignItems: 'center' },
  btnGhostText: { color: C.brand, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  error: { color: C.red, marginTop: 10 },
});
