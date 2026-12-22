import React from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PurchaseSuggestions from './PurchaseSuggestions';
import { suggestedItems, suggestedRequirementSearch } from '../procurement/procurementRoutes';
import { messAPI } from '../../services/api';

vi.mock('../../services/api', () => ({ messAPI: { getPurchaseOrders: vi.fn() } }));
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});
afterEach(cleanup);

const rows = [{ item_id: 1, item_name: 'Rice', quantity_needed: 40, current_stock: 2, unit: 'kg' },
  { item_id: 2, item_name: 'Dal', quantity_needed: 12.5, current_stock: 0, unit: 'kg' }];

it('requests every suggestion, or only the selected ones', async () => {
  messAPI.getPurchaseOrders.mockResolvedValue({ data: { data: rows } });
  const onRequest = vi.fn();
  render(<PurchaseSuggestions onRequest={onRequest} />);
  await screen.findByText('Rice');
  fireEvent.click(screen.getByRole('button', { name: 'Request all from suppliers' }));
  expect(onRequest).toHaveBeenLastCalledWith(rows);
  fireEvent.click(screen.getAllByRole('checkbox')[2]);
  fireEvent.click(screen.getByRole('button', { name: 'Request 1 from suppliers' }));
  expect(onRequest).toHaveBeenLastCalledWith([rows[1]]);
});

it('offers no request action when procurement is unavailable', async () => {
  messAPI.getPurchaseOrders.mockResolvedValue({ data: { data: rows } });
  render(<PurchaseSuggestions />);
  await waitFor(() => expect(screen.getByText('Rice')).toBeInTheDocument());
  expect(screen.queryByRole('button', { name: /from suppliers/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
});

it('carries items and quantities through the address', () => {
  const search = suggestedRequirementSearch('?workspace=mess', 82, [...rows, { item_id: 1, quantity_needed: 5 }]);
  expect(new URLSearchParams(search).get('workspace')).toBe('mess');
  expect([...suggestedItems(search)]).toEqual([[1, 45], [2, 12.5]]);
  expect([...suggestedItems('?items=x:1,3:-2,4:0')]).toEqual([]);
});
