import React from 'react';
import { App } from 'antd';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import FinanceWorkspace from './FinanceWorkspace';
import ManagedOrdersWorkspace from './ManagedOrdersWorkspace';
import ProcurementOverview, { queueDetail } from './ProcurementOverview';
import SupplierRecord from './suppliers/SupplierRecord';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../../context/PermissionContext', async importOriginal => ({ ...await importOriginal(),  usePermissions: () => ({ can: () => true }) }));
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const mount = node => render(<MemoryRouter><App>{node}</App></MemoryRouter>);
const figure = label => within(screen.getByLabelText('Invoice totals')).getByText(label).nextSibling;

it('orders the overview by urgency, hides the repeated deliveries queue and tidies details', async () => {
  const row = (id, label, detail) => ({ id, label, detail, path: '/procurement/orders/' + id });
  api.get.mockResolvedValue({ data: { data: { queues: [
    { key: 'due', label: 'Payments due', count: 1, rows: [row(1, 'INV-1', 'INR 1,592')] },
    { key: 'receiving', label: 'Deliveries to receive', count: 1, rows: [row(2, 'PO-2', 'Vendor')] },
    { key: 'inbound', label: 'Orders on the way', count: 1, rows: [row(2, 'PO-2', 'Vendor')] },
    { key: 'matching', label: 'Invoices to match', count: 0, rows: [] }] } } });
  mount(<ProcurementOverview inventoryId={1}/>);
  expect(await screen.findByRole('heading', { name: 'Deliveries to receive (1)' })).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { level: 2 }).map(node => node.textContent)).toEqual(['2 things need you', 'Deliveries to receive (1)', 'Payments due (1)']);
  expect(screen.queryByText('Orders on the way')).not.toBeInTheDocument();
  expect(screen.getByText('₹1,592')).toBeInTheDocument();
  expect(queueDetail('Closes 23/12/2026')).toBe('Closes 23 Dec 2026');
  expect(queueDetail('2 quotation(s)')).toBe('2 quotations');
});

const invoice = (id, extra) => ({ id, order_id: 3, order_code: 'PO-3', supplier_name: 'Vendor', invoice_number: 'INV-' + id, status: 'approved', total: 1000, paid: 0, credited: 0, refunded: 0, balance: 1000, ...extra });
const finance = { orders: [{ id: 3, code: 'PO-3', supplier_name: 'Vendor' }], payments: [{ id: 1, code: 'PAY-1', order_code: 'PO-3', amount: 300, unallocated: 50, payment_date: '2026-12-01' }],
  invoices: [invoice(1, { paid: 250, balance: 750 }), invoice(2, { status: 'to_match' }), invoice(3, { status: 'voided', total: 9999, balance: 9999 })] };

it('keeps the finance totals: voided invoices excluded, only approved balances payable', async () => {
  api.get.mockResolvedValue({ data: { data: finance } });
  mount(<FinanceWorkspace page="payments" role="admin"/>);
  expect(await screen.findByLabelText('Invoice totals')).toBeInTheDocument();
  expect(figure('Invoiced')).toHaveTextContent('₹2,000.00');
  expect(figure('Paid')).toHaveTextContent('₹250.00');
  expect(figure('Payable balance')).toHaveTextContent('₹750.00');
  expect(figure('Unallocated advances')).toHaveTextContent('₹50.00');
});

it('records a complete invoice', async () => {
  api.get.mockImplementation(url => Promise.resolve({ data: { data: url.endsWith('/invoice-match')
    ? { lines: [{ id: 4, item_name: 'Rice', unit: 'kg', receipt_code: 'GRN-1', available: 10, order_rate: 100 }] } : finance } }));
  api.post.mockResolvedValue({ data: { data: { id: 8 } } });
  render(<MemoryRouter initialEntries={['/procurement/invoices?order_id=3']}><App><FinanceWorkspace page="invoices/new" role="admin"/></App></MemoryRouter>);
  fireEvent.change(await screen.findByLabelText('Quantity for Rice'), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText('Tax % for Rice'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Supplier invoice number'), { target: { value: 'S-1' } });
  fireEvent.change(screen.getByLabelText('Buyer name'), { target: { value: 'College' } });
  fireEvent.change(screen.getByLabelText('Buyer billing address'), { target: { value: 'Town' } });
  expect(screen.getByText('Invoice total', { exact: true }).parentElement).toHaveTextContent('₹1,050.00');
  fireEvent.click(screen.getByRole('button', { name: 'Record for matching' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/procurement/orders/3/invoices', expect.objectContaining({ invoice_number: 'S-1',
    lines: [{ receipt_line_id: 4, invoice_rate: 100, quantity: 10, tax_rate: 5 }] })));
}, 30000);

it('totals the listed orders and names the next step', async () => {
  const order = (id, status, total) => ({ id, code: 'PO-' + id, supplier_name: 'Vendor', inventory_id: 1, inventory_name: 'Boys', status, total, lines: [{}], expected_at: '2099-01-01T00:00:00Z' });
  api.get.mockResolvedValue({ data: { data: [order(1, 'dispatched', 500), order(2, 'received', 250)] } });
  mount(<ManagedOrdersWorkspace page="orders" role="mess" inventoryId={1}/>);
  fireEvent.click(await screen.findByRole('tab', { name: 'All (2)' }));
  expect(screen.getByText('₹750.00')).toBeInTheDocument();
  expect(screen.getByText('Receive goods')).toBeInTheDocument();
  expect(screen.getByText('No action')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'PO-1' })).toHaveAttribute('href', '/procurement/orders/1');
});

it('hides the finished checklist on an active supplier and Keep never removes it', async () => {
  api.get.mockResolvedValue({ data: { data: { name: 'Green Farms', code: 'SUP-1', status: 'active', checklist: [{ key: 'a', label: 'Profile complete', ok: true }],
    fields: {}, inventories: [{ id: 1, name: 'Boys' }], accounts: [], events: [], bank: {}, seller: { name: 'Green' } } } });
  mount(<SupplierRecord supplierId={1}/>);
  expect(await screen.findByText('Can quote for 1 inventory.')).toBeInTheDocument();
  expect(screen.queryByText('Before this supplier can quote')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove supplier' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Keep', hidden: true }));
  expect(api.delete).not.toHaveBeenCalled();
});
