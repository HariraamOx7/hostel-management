export const currency = value => Number(value).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
export const errorText = error => error.response?.data?.message || error.message || 'Unable to complete the action.';
