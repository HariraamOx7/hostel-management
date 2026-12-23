import React from 'react';
import { App } from 'antd';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import SupplierDirectory from './SupplierDirectory';
import SupplierProfilePage from './SupplierProfilePage';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('../../../context/PermissionContext', async importOriginal => ({ ...await importOriginal(),  usePermissions: () => ({ can: () => true, refresh: vi.fn() }) }));
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const row = (id, name, status, extra = {}) => ({ id, code: `SUP-000${id}`, name, owner: 'Owner', phone: '9876543210', gst: null, status,
  legacy: false, inventories: 0, ...extra });

it('opens the directory on To verify and filters by group', async () => {
  api.get.mockResolvedValue({ data: { data: { counts: { to_verify: 1, active: 1 },
    suppliers: [row(1, 'Sri Lakshmi Traders', 'to_verify', { gst: '33ABCDE1234F1Z5' }), row(2, 'Green Farms', 'active', { inventories: 2 })] } } });
  render(<MemoryRouter><SupplierDirectory/></MemoryRouter>);
  expect(await screen.findByText('Sri Lakshmi Traders')).toBeInTheDocument();
  expect(screen.queryByText('Green Farms')).not.toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'To verify (1)' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Review details')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Active (1)' }));
  expect(await screen.findByText('Green Farms')).toBeInTheDocument();
});

it('keeps a failed directory load visible with a retry', async () => {
  api.get.mockRejectedValueOnce({ response: { data: { message: 'Unable to complete the request.' } } });
  api.get.mockResolvedValue({ data: { data: { counts: {}, suppliers: [] } } });
  render(<MemoryRouter><SupplierDirectory/></MemoryRouter>);
  expect(await screen.findByText('Unable to complete the request.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('No suppliers in this group')).toBeInTheDocument();
});

const profile = (status = 'pending_profile', complete = false) => ({ code: 'SUP-0021', status, review_note: null, restricted: ['gst'],
  fields: { legal_name: 'Sri Lakshmi Traders', gst: null }, bank: {}, complete,
  sections: [{ key: 'business', label: 'Business', complete: true, missing: [] }, { key: 'tax', label: 'Tax and registration', complete: false, missing: ['GST number'] }] });

it('blocks submission until every section is complete and says what is missing', async () => {
  api.get.mockResolvedValue({ data: { data: profile() } });
  render(<MemoryRouter><SupplierProfilePage/></MemoryRouter>);
  expect(await screen.findByText('1 of 2 sections complete')).toBeInTheDocument();
  expect(screen.getByText('Tax and registration: GST number')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Submit for verification' })).toBeDisabled();
});

it('shows server field errors beside the field and keeps what was typed', async () => {
  api.get.mockResolvedValue({ data: { data: profile() } });
  api.patch.mockRejectedValue({ response: { data: { message: 'Enter a valid 15-character GST number.', errors: { gst: 'Enter a valid 15-character GST number.' } } } });
  render(<MemoryRouter><SupplierProfilePage/></MemoryRouter>);
  const input = await screen.findByLabelText('GST number');
  fireEvent.change(input, { target: { value: 'BAD' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save tax and registration' }));
  await waitFor(() => expect(screen.getAllByText('Enter a valid 15-character GST number.').length).toBeGreaterThan(0));
  expect(screen.getByLabelText('GST number')).toHaveValue('BAD');
  expect(api.patch.mock.calls[0][1].fields.gst).toBe('BAD');
});

it('locks college-controlled fields once the supplier is active', async () => {
  api.get.mockResolvedValue({ data: { data: profile('active', true) } });
  render(<MemoryRouter><SupplierProfilePage/></MemoryRouter>);
  expect(await screen.findByLabelText('GST number')).toBeDisabled();
  expect(screen.getByText('Only the college can change this.')).toBeInTheDocument();
});

const openAdd = async (precheck, { inventories = [{ id: 4, name: 'Boys Mess' }] } = {}) => {
  api.get.mockResolvedValue({ data: { data: { counts: {}, suppliers: [] } } });
  api.post.mockImplementation(url => url.endsWith('/precheck') ? Promise.resolve({ data: { data: { errors: {}, username: null, sellers: [], ...precheck } } })
    : Promise.resolve({ data: { data: { id: 9, account: { username: 'krstores2', email: 'kr@example.invalid', emailed: true } } } }));
  render(<MemoryRouter><App><SupplierDirectory inventories={inventories}/></App></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Add supplier' }));
  const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type('Business name', 'K R Stores'); type('Contact person', 'Ravi'); type('Mobile number', '9876543210'); type('Email', 'kr@example.invalid');
};
const saves = () => api.post.mock.calls.filter(([url]) => url.endsWith('/onboard'));
const submit = () => fireEvent.click(screen.getAllByRole('button', { name: 'Add supplier' }).at(-1));

it('adds a supplier in one save with a free username, then shows the sign-in details', async () => {
  await openAdd({ username: 'krstores2' });
  expect(screen.getByLabelText('Username')).toHaveValue('krstores');
  await waitFor(() => expect(screen.getByLabelText('Username')).toHaveValue('krstores2'));
  const password = screen.getByLabelText('Temporary password').value;
  expect(password.length).toBeGreaterThanOrEqual(8);
  submit();
  expect(await screen.findByText('Copy sign-in details')).toBeInTheDocument();
  expect(saves()).toHaveLength(1);
  expect(saves()[0][1]).toMatchObject({ legal_name: 'K R Stores', inventory_ids: [4], seller: null, account: { username: 'krstores2', email: 'kr@example.invalid', password } });
  expect(screen.getByText(password)).toBeInTheDocument();
}, 30000);

it('asks about a possible match before saving, and never picks one itself', async () => {
  await openAdd({ sellers: [{ id: 7, name: 'KR Stores', purchases: 12, same_phone: true }] });
  expect(await screen.findByText('Do you already buy from this supplier?')).toBeInTheDocument();
  submit();
  expect(await screen.findByText(/Choose one, so past purchases/)).toBeInTheDocument();
  expect(saves()).toHaveLength(0);
  fireEvent.click(screen.getByRole('radio', { name: /Yes, it is KR Stores/ }));
  await waitFor(() => { if (!saves().length) submit(); expect(saves()).toHaveLength(1); }, { timeout: 5000 });
  expect(saves()[0][1].seller).toEqual({ store_id: 7, confirmed: true });
}, 30000);

it('offers the free username when the chosen one is taken, and can skip the sign-in', async () => {
  await openAdd({ username: 'krstores2', errors: { username: 'This username is taken.' } });
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ravi' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Use krstores2' }, { timeout: 5000 }));
  expect(screen.getByLabelText('Username')).toHaveValue('krstores2');
  fireEvent.click(screen.getByRole('checkbox', { name: /Create the supplier's sign-in now/ }));
  submit();
  await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 5000 });
  expect(saves()[0][1].account).toBeNull();
}, 30000);
