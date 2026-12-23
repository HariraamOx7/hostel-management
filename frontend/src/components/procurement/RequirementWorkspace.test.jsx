import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import RequirementWorkspace from './RequirementWorkspace';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('../../context/PermissionContext', async importOriginal => ({ ...await importOriginal(),  usePermissions: () => ({ can: () => true }) }));
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const Where = () => { const place = useLocation(); return <output data-testid="where">{place.pathname + place.search}</output>; };
const period = { id: 1, name: 'Monthly groceries', target_month: '2026-12-01', enabled: true,
  opens_at: new Date(Date.now() - 60000).toISOString(), closes_at: new Date(Date.now() + 3 * 86400000).toISOString(), item_ids: [7] };
const returned = { id: 12, code: 'REQ-001', revision: 1, period_id: 1, status: 'returned', requested_by: 4, remarks: '',
  lines: [{ id: 1, item_id: 7, item_name: 'Rice', unit: 'kg', quantity: '25', estimated_unit_price: 50 }] };

function mount(rows = []) {
  api.get.mockImplementation(url => Promise.resolve({ data: { data: url.endsWith('/periods') ? { periods: [period], catalogue: [] } : rows } }));
  render(<MemoryRouter initialEntries={['/procurement/requirements?workspace=mess']}><RequirementWorkspace inventoryId={10} role="mess"/><Where/></MemoryRouter>);
}

it('opens the full-page editor for the chosen period and keeps the workspace query', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'New requirement' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/procurement/requirements/new?workspace=mess&period=1');
});

it('shows the open window with time left, and sends a returned request to its revision page', async () => {
  mount([returned]);
  expect(await screen.findByText('Open')).toBeInTheDocument();
  expect(screen.getByText('Closes in 2 days')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Revise and resubmit' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/procurement/requirements/12/revise?workspace=mess');
});
