import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ManageMaintenance from './ManageMaintenance';
import { adminAPI } from '../../services/api';

vi.mock('../../services/api', () => ({
  adminAPI: {
    getMaintenance: vi.fn(),
    getHostels: vi.fn(),
    createMaintenance: vi.fn(),
  },
}));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  vi.clearAllMocks();
  adminAPI.getMaintenance.mockResolvedValue({
    data: {
      data: [
        { id: 12, issue_type: 'Plumbing', priority: 'unknown', status: 'cancelled', createdAt: null, Hostel: { name: 'East Block' }, ReportedBy: { userName: 'Ravi' } },
      ],
    },
  });
  adminAPI.getHostels.mockResolvedValue({
    data: { data: [{ id: 1, name: 'East Block' }, { id: 2, name: 'West Block' }] },
  });
});

afterEach(cleanup);

it('uses plain wording, null-safe fallback priority/date, and accessible labels', async () => {
  render(<ManageMaintenance />);
  expect(await screen.findByText('Plumbing')).toBeVisible();
  expect(screen.getByText('Cancelled')).toBeVisible();
  expect(screen.getByText('Not recorded')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Refresh maintenance record 12' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Report Incident/i }));
  expect(await screen.findByText('Report Maintenance Issue')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save Issue' })).toBeVisible();
  expect(screen.queryByText('Commit Record')).toBeNull();
  expect(screen.queryByText('Abort')).toBeNull();
});

