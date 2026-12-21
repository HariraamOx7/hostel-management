import { expect, it } from 'vitest';
import { refreshDelay, statusOf, timeLeft, windowState } from './procurementStatus';
import { isProcurementView, procurementPage, procurementRoute } from './procurementRoutes';

const now = Date.parse('2026-12-20T10:00:00Z');
const at = ms => new Date(now + ms).toISOString();

it('names states once and falls back to neutral text', () => {
  expect(statusOf('request', 'returned')).toEqual({ label: 'Returned', tone: 'warning' });
  expect(statusOf('request', 'mystery')).toEqual({ label: 'mystery', tone: 'neutral' });
});

it('words the time left in the largest sensible unit', () => {
  expect(timeLeft(at(6 * 86400000 + 5), now)).toBe('Closes in 6 days');
  expect(timeLeft(at(3 * 3600000), now)).toBe('Closes in 3 hours');
  expect(timeLeft(at(90000), now)).toBe('Closes in 2 minutes');
  expect(timeLeft(at(-1), now)).toBe('Closed');
});

it('classifies windows and refreshes quickly only near the end', () => {
  const period = { enabled: true, opens_at: at(-1000), closes_at: at(3600000) };
  expect(windowState(period, now)).toBe('closing');
  expect(windowState({ ...period, closes_at: at(2 * 86400000) }, now)).toBe('open');
  expect(windowState({ ...period, enabled: false }, now)).toBe('paused');
  expect(windowState({ ...period, opens_at: at(1000) }, now)).toBe('scheduled');
  expect(refreshDelay(at(5 * 60000), now)).toBe(1000);
  expect(refreshDelay(at(3600000), now)).toBe(60000);
});

it('resolves nested procurement views per role', () => {
  expect(isProcurementView('procurement/requirements')).toBe(true);
  expect(isProcurementView('procurements')).toBe(false);
  expect(procurementPage('procurement', 'supplier')).toBe('');
  expect(procurementPage('procurement/requirements', 'mess')).toBe('requirements');
  expect(procurementPage('procurement/requirements', 'supplier')).toBeNull();
  expect(procurementPage('procurement/orders/12', 'admin')).toBe('orders/detail');
});

it('opens the editor pages only for Mess', () => {
  expect(procurementRoute('procurement/requirements/new', 'mess')).toEqual({ page: 'requirements/new', id: null });
  expect(procurementRoute('procurement/requirements/12/revise', 'mess')).toEqual({ page: 'requirements/revise', id: 12 });
  expect(procurementRoute('procurement/requirements/new', 'admin')).toBeNull();
  expect(procurementRoute('procurement/requirements/x/revise', 'mess')).toBeNull();
});

it('opens supplier pages by role', () => {
  expect(procurementRoute('procurement/suppliers', 'admin')).toEqual({ page: 'suppliers', id: null });
  expect(procurementRoute('procurement/suppliers/21', 'admin')).toEqual({ page: 'suppliers/detail', id: 21 });
  expect(procurementRoute('procurement/suppliers/x', 'admin')).toBeNull();
  expect(procurementRoute('procurement/suppliers', 'mess')).toBeNull();
  expect(procurementRoute('procurement/profile', 'supplier')).toEqual({ page: 'profile', id: null });
  expect(procurementRoute('procurement/profile', 'admin')).toBeNull();
});

it('routes the bidding builder, round record and supplier opportunity by role', () => {
  expect(procurementRoute('procurement/rounds/new', 'admin')).toEqual({ page: 'rounds/new', id: null });
  expect(procurementRoute('procurement/rounds/21', 'admin')).toEqual({ page: 'rounds/detail', id: 21 });
  expect(procurementRoute('procurement/opportunities/21', 'supplier')).toEqual({ page: 'opportunities/detail', id: 21 });
  expect(procurementRoute('procurement/quotes', 'supplier')).toEqual({ page: 'quotes', id: null });
  expect(procurementRoute('procurement/rounds/21', 'supplier')).toBeNull();
  expect(procurementRoute('procurement/opportunities/21', 'mess')).toBeNull();
});

it('opens comparison for Admin and purchase orders for each procurement role',()=>{
  expect(procurementRoute('procurement/rounds/21/compare','admin')).toEqual({page:'rounds/compare',id:21});
  expect(procurementRoute('procurement/rounds/21/compare','supplier')).toBeNull();
  for(const role of ['admin','mess','supplier'])expect(procurementRoute('procurement/orders/7',role)).toEqual({page:'orders/detail',id:7});
});
