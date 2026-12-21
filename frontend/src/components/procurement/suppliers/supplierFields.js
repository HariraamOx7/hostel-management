// Field lists shared by the supplier profile page, the admin edit panel.
// Validation rules live on the server; these only describe the form.
export const SECTIONS = [
  { key: 'business', label: 'Business', fields: [
    { name: 'legal_name', label: 'Business name', restricted: true },
    { name: 'owner_name', label: 'Contact person' },
    { name: 'contact_phone', label: 'Mobile number', inputMode: 'tel', hint: '10 digits' },
    { name: 'website', label: 'Website' },
  ] },
  { key: 'address', label: 'Address', fields: [
    { name: 'address_line1', label: 'Street and area' },
    { name: 'address_line2', label: 'Address line 2' },
    { name: 'city', label: 'City' },
    { name: 'state', label: 'State' },
    { name: 'pin', label: 'PIN code', inputMode: 'numeric', hint: '6 digits' },
    { name: 'country', label: 'Country' },
  ] },
  { key: 'tax', label: 'Tax and registration', fields: [
    { name: 'gst', label: 'GST number', restricted: true, hint: '15 characters' },
    { name: 'pan', label: 'PAN', restricted: true, hint: '10 characters' },
    { name: 'registration_no', label: 'Registration number', restricted: true },
    { name: 'license_no', label: 'Trade or FSSAI licence' },
  ] },
  { key: 'banking', label: 'Banking', bank: true, fields: [
    { name: 'bank_name', label: 'Bank name' },
    { name: 'holder', label: 'Account holder' },
    { name: 'account_number', label: 'Account number', inputMode: 'numeric', secret: true },
    { name: 'ifsc', label: 'IFSC', hint: 'For example CNRB0001234' },
    { name: 'upi', label: 'UPI ID' },
  ] },
  { key: 'delivery', label: 'Delivery and terms', fields: [
    { name: 'delivery_area', label: 'Delivery area' },
    { name: 'delivery_time', label: 'Delivery time' },
    { name: 'minimum_order', label: 'Minimum order (₹)', inputMode: 'decimal' },
    { name: 'payment_terms', label: 'Payment terms' },
  ] },
];

export const ADMIN_FIELDS = SECTIONS.filter(section => !section.bank).flatMap(section => section.fields);

export const SUPPLIER_TABS = [
  ['to_verify', 'To verify'], ['active', 'Active'], ['pending_profile', 'Pending details'],
  ['needs_changes', 'Needs changes'], ['inactive', 'Inactive'],
];

export const supplierPath = id => `/procurement/suppliers/${id}`;
export const suppliersPath = '/procurement/suppliers';
