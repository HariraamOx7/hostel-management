import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, test, vi } from 'vitest';
import InsightPage from './InsightPage';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('../../context/PermissionContext', () => ({ usePermissions: () => ({ can: () => true }) }));

test('a link with its own query keeps the workspace and does not break the page', async () => {
  api.get.mockResolvedValue({ data: { metrics: [], panels: [{ kind: 'table', title: 'Waiting', empty: 'None',
    columns: [{ key: 'item', label: 'Case' }],
    rows: [{ item: 'REQ-1', actions: [{ label: 'Open', to: '/procurement/requirements?request_id=14&inventory_id=82' }] }] }] } });
  render(<MemoryRouter initialEntries={['/procurement-insights?workspace=admin']}>
    <InsightPage title="Procurement insights" url="/insights/procurement" role="admin" />
  </MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute('href',
    '/procurement/requirements?workspace=admin&request_id=14&inventory_id=82');
});
