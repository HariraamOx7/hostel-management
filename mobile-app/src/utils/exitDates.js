export const istTime = value => Date.parse(String(value || '').replace(' ', 'T') + '+05:30');
export const wallTime = date => new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 16);
export function dateError(value, departure, now = Date.now()) {
  const time = istTime(value);
  if (!Number.isFinite(time)) return 'Select a date and time.';
  if (departure && time <= istTime(departure)) return 'Return must be after departure.';
  if (time < now) return 'Choose a time in the future.';
  return '';
}

export function checkoutDateError(value, now = Date.now()) {
  if (!Number.isFinite(istTime(value))) return 'Select a departure time.';
  if (wallTime(new Date(now)).slice(0,10) !== value.slice(0,10))
    return 'Checkout requests can only be submitted for today (IST).';
  return dateError(value, '', now);
}
