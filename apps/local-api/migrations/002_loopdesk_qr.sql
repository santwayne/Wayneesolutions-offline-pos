-- Loopdesk table QR ordering (Dec 2026): orders and requests diners send from the QR
-- on their table arrive here (pulled from Loopdesk), wait for the cashier to accept,
-- then become a normal dine-in order with a KOT. See src/services/loopdesk.ts.
CREATE TABLE qr_inbox (
  id INTEGER PRIMARY KEY,
  cloud_id TEXT NOT NULL UNIQUE,
  cloud_no INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ORDER','WAITER','BILL')),
  table_id INTEGER REFERENCES dining_tables(id),
  table_name TEXT NOT NULL,
  -- items [{productId, name, qty, unitPrice, note}], note, customer name / phone
  payload_json TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  -- pending: waiting at the counter · accepted: on the table with a KOT · rejected · seen (request shown)
  -- closed: cancelled / done in Loopdesk before the counter acted
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','rejected','seen','closed')),
  order_id INTEGER REFERENCES orders(id),
  kot_id INTEGER REFERENCES kots(id),
  reason TEXT,
  handled_by INTEGER REFERENCES users(id),
  -- Loopdesk has been told the outcome (retried until it has)
  acked INTEGER NOT NULL DEFAULT 0,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  handled_at TEXT
);
CREATE INDEX idx_qr_inbox_state ON qr_inbox(state, received_at);
