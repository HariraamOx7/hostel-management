import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import RequestEditorPage, { suggestedQuantity } from './RequestEditorPage';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const permissions = vi.hoisted(() => ({ can: () => true }));
vi.mock('../../context/PermissionContext', async importOriginal => ({ ...await importOriginal(),  usePermissions: () => permissions }));
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.clearAllMocks(); permissions.can = () => true; });

const Where = () => { const place = useLocation(); return <output data-testid="where">{place.pathname + place.search}</output>; };
const open = { id: 1, name: 'Monthly groceries', target_month: '2026-12-01', enabled: true, instructions: 'Order for January.',
  opens_at: new Date(Date.now() - 60000).toISOString(), closes_at: new Date(Date.now() + 3600000).toISOString(), item_ids: [7] };
const catalogue = [{ id: 7, name: 'Rice', unit_id: 2, unit: 'kg', category: 'Grains', stock: 15, unit_price: 50 }];
const returned = { id: 12, code: 'REQ-001', revision: 1, period_id: 1, status: 'returned', remarks: 'Need more',
  lines: [{ item_id: 7, unit_id: 2, quantity: '25', remarks: 'Basmati' }, { item_id: 99, unit_id: 2, quantity: '3', remarks: '' }] };

function mount({ period = open, requests = [], path = '/procurement/requirements/new?period=1&workspace=mess', requestId } = {}) {
  api.get.mockImplementation(url => Promise.resolve({ data: { data: url.endsWith('/periods') ? { periods: [period], catalogue } : requests } }));
  const onSaved = vi.fn();
  render(<MemoryRouter initialEntries={[path]}><RequestEditorPage inventoryId={10} requestId={requestId} onSaved={onSaved}/><Where/></MemoryRouter>);
  return onSaved;
}

it('suggests expected usage less stock and inbound, never below zero, and needs both inputs', () => {
  const item = { stock: 100 };
  expect(suggestedQuantity(item, { expected: 500, inbound: 50 })).toBe(350);
  expect(suggestedQuantity(item, { expected: 40, inbound: 0 })).toBe(0);
  expect(suggestedQuantity(item, { expected: 500 })).toBeNull();
});

it('blocks review until every item has a quantity, then reviews and submits once with a stable key', async () => {
  const onSaved = mount();
  expect(await screen.findByText(/Monthly groceries\. Closes in/)).toBeInTheDocument();
  expect(screen.getByText('Add at least one item.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Review request' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Add all' }));
  expect(await screen.findByText('Enter a quantity for every item.')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('spinbutton', { name: /Rice required/ }), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
  expect(await screen.findByText('Review before submitting')).toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
  api.post.mockRejectedValueOnce({ response: { data: { message: 'Window closed.' } } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit requirement' }));
  expect(await screen.findByText('Window closed.')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Review request' }));
  api.post.mockResolvedValueOnce({ data: { success: true } });
  fireEvent.click(await screen.findByRole('button', { name: 'Submit requirement' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  const [first, second] = api.post.mock.calls;
  expect(second[0]).toBe('/procurement/inventories/10/requests');
  expect(second[1]).toMatchObject({ period_id: 1, lines: [{ item_id: 7, unit_id: 2, quantity: 25, remarks: '' }] });
  expect(second[1].submission_key).toBe(first[1].submission_key);
  await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/procurement/requirements?workspace=mess'));
  expect(localStorage.length).toBe(0);
});

it('keeps an unsent draft on this device and restores or discards it', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Add all' }));
  fireEvent.change(await screen.findByRole('spinbutton', { name: /Rice required/ }), { target: { value: '8' } });
  await waitFor(() => expect(localStorage.getItem('procurement-request-draft:10:1')).toContain('"quantity":8'));
  cleanup();
  mount();
  expect(await screen.findByText('Restored your unsent draft from this device.')).toBeInTheDocument();
  expect(screen.getByRole('spinbutton', { name: /Rice required/ })).toHaveValue('8.00');
  fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
  expect(await screen.findByText('No items added yet')).toBeInTheDocument();
  await waitFor(() => expect(localStorage.length).toBe(0));
});

it('starts a revision from the returned lines and drops items no longer authorised', async () => {
  mount({ requests: [returned], path: '/procurement/requirements/12/revise', requestId: 12 });
  expect(await screen.findByText(/items or units changed and were removed/)).toBeInTheDocument();
  expect(screen.getByRole('spinbutton', { name: /Rice required/ })).toHaveValue('25.00');
  api.post.mockResolvedValue({ data: { success: true } });
  fireEvent.click(screen.getByRole('button', { name: 'Review request' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Submit requirement' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/procurement/inventories/10/requests/12/revise',
    expect.objectContaining({ lines: [{ item_id: 7, unit_id: 2, quantity: 25, remarks: 'Basmati' }] })));
});

it('refuses a closed window and a user without create access', async () => {
  mount({ period: { ...open, closes_at: new Date(Date.now() - 1000).toISOString() } });
  expect(await screen.findByText('Monthly groceries is not accepting requirements')).toBeInTheDocument();
  cleanup();
  permissions.can = () => false;
  mount();
  expect(await screen.findByText('You cannot raise requirements')).toBeInTheDocument();
});

it('pre-fills from stock suggestions in the open period, less what is on the way', async () => {
  catalogue.push({ id: 8, name: 'Dal', unit_id: 2, unit: 'kg', category: 'Grains', stock: 0, inbound: 30, unit_price: 90 });
  try {
    mount({ period: { ...open, item_ids: [7, 8] }, path: '/procurement/requirements/new?items=7:40,8:20,99:5' });
    expect(await screen.findByText('1 suggested item added. Check the quantities before submitting.')).toBeInTheDocument();
    expect(screen.getByLabelText('Rice required (kg)')).toHaveValue('40.00');
    expect(screen.queryByLabelText('Dal required (kg)')).not.toBeInTheDocument();
    expect(screen.getByText(/1 left out: enough is on the way\. 1 left out: not allowed/)).toBeInTheDocument();
  } finally { catalogue.pop(); }
});

it('says no period is open when suggestions arrive outside a window', async () => {
  mount({ period: { ...open, closes_at: new Date(Date.now() - 1000).toISOString() }, path: '/procurement/requirements/new?items=7:40' });
  expect(await screen.findByText('No requirement period is open')).toBeInTheDocument();
});
