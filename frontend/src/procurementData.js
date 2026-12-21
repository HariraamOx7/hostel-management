export const sum = rows => rows.reduce((total, value) => total + value, 0);
export const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
export const money = value => '₹' + round(value).toLocaleString('en-IN', {
  minimumFractionDigits: Number.isInteger(round(value)) ? 0 : 2
});
export const total = lines => round(sum(lines.map(line => line.qty * line.rate)));
export const orderTotal = order => round(total(order.lines) + order.freight);
export const billed = order => order.lines.some(line => line.received)
  ? round(sum(order.lines.map(line => line.received * line.rate)) + order.freight) : 0;
export const paid = order => round(sum(order.payments.map(payment => payment.amount)));
export const due = order => round(billed(order) - paid(order));
export const remaining = line => round(line.qty - line.received);
export const status = order => order.lines.every(line => !remaining(line)) ? 'Received'
  : order.lines.some(line => line.received) ? 'Partial' : 'Open';
export const today = '2026-12-19';
export const periodOpen = period => period.enabled && period.start <= today && today <= period.end;
export const invoiceId = order => order.id.replace('PO', 'INV');
export const dateLabel = date => new Date(date + 'T12:00:00').toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' });

export function sampleData() {
  const stores = ['Boys Hostel Inventory', 'Girls Hostel 1 Inventory'].map((name, index) => ({
    id: 'ST-' + (10 + index), name, campus: 'Main campus', contact: index ? 'Revathi' : 'Kumar', active: true
  }));
  const vendors = ['Kaveri Traders', 'Sri Foods', 'Delta Agencies'].map((name, index) => ({
    id: 'SUP-' + (21 + index), name, contact: ['Ravi', 'Mani', 'Selvi'][index],
    email: 'supplier' + (index + 1) + '@example.com', active: true, city: 'Kovilpatti', terms: 'Net 30 days'
  }));
  const items = [
    ['Ponni rice', 'Grains', 'kg', 15, 25, 52],
    ['Toor dal', 'Pulses', 'kg', 8, 10, 100],
    ['Sunflower oil', 'Oils', 'L', 12, 10, 144],
    ['Sugar', 'Groceries', 'kg', 10, 15, 44],
    ['Wheat flour', 'Grains', 'kg', 22, 20, 38]
  ].map(([name, category, unit, stock, minimum, rate], index) => ({
    id: 'IT-' + (101 + index), name, category, unit, stock, minimum, rate, active: true
  }));
  const lines = quantities => items.flatMap((item, index) => quantities[index] ?
    [{ ...item, qty: quantities[index], received: 0 }] : []);
  const period = { name: 'Monthly groceries', month: '2026-12', start: '2026-12-01', end: '2026-12-22',
    enabled: true, allowed: items.map(item => item.id), notes: 'Include quantities for the full month.' };
  const requests = [
    ['ST-10', [100,20,30,25,40], 'Invited'], ['ST-11', [60,12,15], 'Pending'],
    ['ST-10', [0,0,8,10], 'Pending'], ['ST-11', [0,5,0,0,20], 'Approved']
  ].map(([store, quantities, state], index) => ({
    id: 'REQ-' + (248 + index), store, lines: lines(quantities), state, month: period.month,
    date: '2026-12-' + (15 + index), notes: period.name
  }));
  const quotes = [[52,50,54],[100,null,105],[144,142,138],[44,46,45],[38,37,40]];
  const rounds = [{ id: 'BID-81', requests: ['REQ-248'], deadline: period.end,
    bids: vendors.map((vendor, index) => ({ vendor: vendor.id, reference: 'QT-' + (71 + index),
      rates: Object.fromEntries(items.map((item, i) => [item.id, quotes[i][index]])),
      days: index + 2, freight: 0, terms: 'Net 30 days' })) }];
  const orders = [
    ['SUP-21', [0,20,0,25], [0,0,0,0]],
    ['SUP-22', [100,0,0,0,40], [60,0,0,0,40]],
    ['SUP-23', [0,0,30], [0,0,30]],
    ['SUP-21', [0,0,30], [0,0,30]]
  ].map(([vendor, quantities, received], index) => ({
    id: 'PO-' + (101 + index), vendor, store: 'ST-10', request: 'REQ-240', freight: 0,
    terms: 'Net 30 days', date: '2026-12-12', dispatched: index > 0,
    lines: lines(quantities).map(line => ({ ...line, received: received[items.findIndex(item => item.id === line.id)] })),
    payments: index === 3 ? [{ amount: 1500, date: '2026-12-17', mode: 'NEFT', ref: 'TX-240' }] : [],
    receipts: []
  }));
  return { stores, vendors, items, period, requests, rounds, orders, alerts: [], preferences: {}, logs: [] };
}

// Retain the source request on each order so a shared rate never merges destinations.
export function allocate(requests, bids, choices) {
  const orders = [];
  for (const request of requests) {
    for (const bid of bids) {
      const lines = request.lines.filter(line => choices[line.id] === bid.vendor && bid.rates[line.id] > 0)
        .map(line => ({ ...line, rate: bid.rates[line.id], received: 0 }));
      if (lines.length) orders.push({ store: request.store, request: request.id, vendor: bid.vendor,
        freight: bid.freight, terms: bid.terms, days: bid.days, lines, payments: [], receipts: [], date: today });
    }
  }
  return orders;
}

export function consolidate(requests) {
  const products = new Map();
  for (const request of requests) {
    for (const line of request.lines) {
      const entry = products.get(line.id) || { ...line, qty: 0, allocations: [] };
      entry.qty = round(entry.qty + line.qty);
      entry.allocations.push({ store: request.store, qty: line.qty });
      products.set(line.id, entry);
    }
  }
  return [...products.values()];
}
