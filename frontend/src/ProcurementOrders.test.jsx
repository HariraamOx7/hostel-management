import React from 'react';
import { App } from 'antd';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ProcurementFlow from './ProcurementFlow';
import { InvoicesAndPayments, PurchaseOrders } from './ProcurementOrders';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  window.scrollTo = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const click = name => fireEvent.click(screen.getByRole('button', { name }));
const open = page => {
  render(<App><ProcurementFlow Register={() => null}/></App>);
  click(page);
};
const row = text => screen.getByText(text).closest('tr');

it('lists orders with a status, a total and the next step, and filters them', () => {
  open('Purchase orders');
  const table = screen.getByRole('table', { name: 'Purchase orders' });
  expect(within(row('PO-101')).getByText('To dispatch')).toBeInTheDocument();
  expect(within(row('PO-102')).getByText('Part received')).toBeInTheDocument();
  expect(within(row('PO-102')).getByRole('button', { name: 'Receive goods PO-102' })).toBeInTheDocument();
  expect(within(row('PO-103')).getByRole('button', { name: 'Record payment PO-103' })).toBeInTheDocument();
  expect(within(table).getByText('₹18,460')).toBeInTheDocument();

  const search = screen.getByRole('textbox', { name: /search by order/i });
  fireEvent.change(search, { target: { value: 'toor' } });
  expect(screen.queryByText('PO-102')).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: 'nothing here' } });
  expect(screen.getByText('No matching records')).toBeInTheDocument();
  click('Clear filters');
  expect(screen.getByText('PO-102')).toBeInTheDocument();
});

it('carries an accepted quantity from the order to its invoice', () => {
  open('Purchase orders');
  click('Receive goods PO-102');
  const panel = screen.getByRole('dialog');
  const quantity = within(panel).getByRole('spinbutton', { name: 'Ponni rice accepted now' });
  fireEvent.change(quantity, { target: { value: '' } });
  expect(within(panel).getByRole('button', { name: 'Confirm receipt' })).toBeDisabled();
  fireEvent.change(quantity, { target: { value: '10' } });
  expect(within(panel).getAllByText('₹520')).toHaveLength(2); // item line and invoice total
  fireEvent.click(within(panel).getByRole('button', { name: 'Confirm receipt' }));
  click('Invoices & payments');
  expect(within(row('INV-102')).getAllByText('₹5,160')).toHaveLength(2);
});

it('blocks an invalid payment, explains why, then records it in the ledger', () => {
  open('Invoices & payments');
  expect(within(row('INV-104')).getByText('Part paid')).toBeInTheDocument();
  click('Record payment INV-104');
  const panel = screen.getByRole('dialog');
  const save = within(panel).getByRole('button', { name: 'Save payment' });
  expect(save).toBeDisabled();
  expect(within(panel).getByText('Enter the payment reference to continue.')).toBeInTheDocument();
  const reference = within(panel).getByLabelText('Payment reference *');
  fireEvent.change(reference, { target: { value: 'TX-240' } });
  expect(within(panel).getByText('This reference is already recorded on this invoice.')).toBeInTheDocument();
  expect(save).toBeDisabled();
  const amount = within(panel).getByLabelText('Amount to pay *');
  fireEvent.change(amount, { target: { value: '999999' } });
  fireEvent.change(reference, { target: { value: 'TX-900' } });
  expect(save).toBeDisabled();
  fireEvent.click(within(panel).getByRole('button', { name: 'Full' }));
  expect(save).toBeEnabled();
  fireEvent.click(save);
  expect(within(row('INV-104')).getByText('Paid')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Payments' }));
  expect(within(screen.getByRole('table', { name: 'Payments' })).getByText('TX-900')).toBeInTheDocument();
});

it('moves from order details to the next step in the same panel', () => {
  open('Purchase orders');
  click('Open order PO-103');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'View invoice' }));
  expect(screen.getByText('Invoice INV-103')).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record payment' }));
  expect(screen.getByText('Record payment · INV-103')).toBeInTheDocument();
});

it('explains empty screens and offers payment only to the administrator', () => {
  const go = vi.fn();
  const props = { names: {}, inspect: vi.fn(), go, role: 'Store' };
  const { rerender } = render(<PurchaseOrders {...props} orders={[]}/>);
  expect(screen.getByText('No purchase orders yet')).toBeInTheDocument();
  rerender(<InvoicesAndPayments {...props} orders={[]}/>);
  click('Open purchase orders');
  expect(go).toHaveBeenCalledWith('Purchase orders');
  const order = { id: 'PO-1', vendor: 'V', store: 'S', freight: 0, date: '2026-12-12', payments: [], receipts: [],
    lines: [{ id: 'A', name: 'Rice', unit: 'kg', rate: 10, qty: 5, received: 5 }] };
  rerender(<InvoicesAndPayments {...props} orders={[order]}/>);
  expect(screen.getByRole('button', { name: 'View invoice INV-1' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /record payment/i })).not.toBeInTheDocument();
});
