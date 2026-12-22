import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import InventoryProcurementPanel from './InventoryProcurementPanel';
import { inventoryAPI } from '../../services/api';

vi.mock('../../services/api', () => ({ default: {}, inventoryAPI: { procurement: vi.fn(), setProcurement: vi.fn() } }));

const setup = enabled => ({ data: { data: { enabled, steps: { hostel: true, permissions: false, staff: true, supplier: false, period: false } } } });
const onChanged = vi.fn();
const open = () => render(<MemoryRouter><InventoryProcurementPanel inventory={{ id: 7, name: 'North store' }} onClose={() => {}} onChanged={onChanged} /></MemoryRouter>);

beforeEach(() => { vi.clearAllMocks(); inventoryAPI.procurement.mockResolvedValue(setup(false)); });
afterEach(cleanup);

it('lists missing steps and unlocks procurement links once switched on', async () => {
  inventoryAPI.setProcurement.mockResolvedValue(setup(true));
  open();
  expect(await screen.findByText('3 of 5 steps still to do.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open suppliers' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('switch', { name: 'Enable procurement' }));
  expect(await screen.findByRole('link', { name: 'Open suppliers' })).toHaveAttribute('href', '/procurement/suppliers');
  expect(inventoryAPI.setProcurement).toHaveBeenCalledWith(7, true);
  expect(onChanged).toHaveBeenCalled();
});

it('keeps the switch unchanged and shows the reason when saving fails', async () => {
  inventoryAPI.setProcurement.mockRejectedValue({ response: { data: { message: 'Inventory not found.' } } });
  open();
  fireEvent.click(await screen.findByRole('switch', { name: 'Enable procurement' }));
  expect(await screen.findByText('Inventory not found.')).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Enable procurement' })).not.toBeChecked();
});
