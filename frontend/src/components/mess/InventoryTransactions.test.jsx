import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import InventoryTransactions from './InventoryTransactions';
import { messAPI } from '../../services/api';

vi.mock('../../services/api', () => ({
  messAPI: {
    getInventoryTransactions: vi.fn(),
    getItems: vi.fn(),
    getStores: vi.fn(),
  },
}));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  vi.clearAllMocks();
  messAPI.getItems.mockResolvedValue({ data: { success: true, data: [{ id: 1, name: 'Rice' }] } });
  messAPI.getStores.mockResolvedValue({ data: { success: true, data: [{ id: 1, name: 'Main Store' }] } });
});

afterEach(cleanup);

it('ignores an out-of-order response after Reset fetches with defaults', async () => {
  let resolveOld;
  messAPI.getInventoryTransactions
    .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: [{ id: 2, transaction_date: '2026-12-02', transaction_type: 'purchase', quantity: 5, unit_price: 50, total_cost: 250, Item: { name: 'Dal', UOM: { abbreviation: 'kg' } }, Store: { name: 'Main Store' }, RecordedBy: { userName: 'Chef' } }],
      },
    });

  render(<InventoryTransactions />);
  fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
  expect(await screen.findByText('Dal')).toBeVisible();
  expect(messAPI.getInventoryTransactions).toHaveBeenLastCalledWith({ transaction_type: 'purchase' });

  resolveOld({
    data: {
      success: true,
      data: [{ id: 1, transaction_date: '2026-12-01', transaction_type: 'purchase', quantity: 10, unit_price: 40, total_cost: 400, Item: { name: 'Stale Rice', UOM: { abbreviation: 'kg' } }, Store: { name: 'Main Store' }, RecordedBy: { userName: 'Chef' } }],
    },
  });
  await waitFor(() => expect(screen.getByText('Dal')).toBeVisible());
  expect(screen.queryByText('Stale Rice')).toBeNull();
});

