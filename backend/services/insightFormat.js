// Shared shapes for the insight pages. The web app renders these without knowing the page.
const IST = { timeZone: 'Asia/Kolkata' };

export const day = value => value ? new Intl.DateTimeFormat('en-CA', { ...IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value)) : null;
export const today = () => day(new Date());
export const addDays = (date, count) => new Date(Date.parse(`${date}T00:00:00Z`) + count * 86400000).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
// The last `count` months, oldest first, as { key: 'YYYY-MM', month, year, label }.
export function lastMonths(count) {
  const [year, month] = today().split('-').map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - count + index, 1));
    return { key: date.toISOString().slice(0, 7), month: date.getUTCMonth() + 1, year: date.getUTCFullYear(),
      label: date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) };
  });
}

export const money = value => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
export const showDate = value => value ? new Date(value.length === 10 ? `${value}T00:00:00+05:30` : value)
  .toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const showDateTime = value => value ? new Date(value)
  .toLocaleString('en-IN', { ...IST, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

// Cell values. `sort` keeps numeric and date columns ordering correctly.
export const amount = value => ({ text: money(value), sort: Number(value) || 0 });
export const dateCell = value => ({ text: showDate(value), sort: value ? new Date(value).getTime() : 0 });
export const dateTimeCell = value => ({ text: showDateTime(value), sort: value ? new Date(value).getTime() : 0 });
export const person = (name, sub) => ({ text: name || '—', sub: sub || null });
export const status = (text, tone = 'neutral') => ({ text, tone });
export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export const metric = (title, value, context, tone = 'neutral') => ({ title, value, context, tone });
export const column = (key, label, numeric = false) => ({ key, label, numeric });
export const table = (title, columns, rows, empty, extra = {}) => ({ kind: 'table', title, columns, rows, empty, ...extra });
export const bars = (title, items, empty, extra = {}) => ({ kind: 'bars', title, items, empty, ...extra });
export const bar = (label, value, display = String(value)) => ({ label, value: Number(value) || 0, display });

export const sum = (rows, pick) => rows.reduce((total, row) => total + (Number(pick(row)) || 0), 0);
export function countBy(rows, pick) {
  const map = new Map();
  for (const row of rows) map.set(pick(row), (map.get(pick(row)) || 0) + 1);
  return map;
}
export function sumBy(rows, pick, value) {
  const map = new Map();
  for (const row of rows) map.set(pick(row), (map.get(pick(row)) || 0) + (Number(value(row)) || 0));
  return map;
}
export const fail = (message, code = 400) => Object.assign(new Error(message), { status: code });
