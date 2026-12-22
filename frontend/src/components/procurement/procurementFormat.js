export const currency = value => Number(value).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
const IST = 'Asia/Kolkata';
// One date style for every procurement page: "22 Dec 2026" and "22 Dec 2026, 5:07 pm" (India time).
export const istDate = value => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST }) : '—';
export const istDateTime = value => value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: IST }) : '—';
export const istMonth = value => value ? new Date(String(value).slice(0, 7) + '-01T12:00:00+05:30').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: IST }) : '';
export const errorText = error => error.response?.data?.message || error.message || 'Unable to complete the action.';
