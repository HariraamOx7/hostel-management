import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import MessBillManagement from './MessBillManagement';
import { messAPI, wardenAPI } from '../../services/api';

vi.mock('../../services/api', () => ({
  wardenAPI: {
    getMessBills: vi.fn(),
    previewMessBills: vi.fn(),
    generateMessBills: vi.fn(),
    updateMessBillStatus: vi.fn(),
  },
  messAPI: {
    getMenuSchedule: vi.fn(),
  },
}));
vi.mock('./WardenWorkspace', () => ({ useWardenHostelName: () => 'North Block' }));
vi.mock('../../context/StaffWorkspaceContext', () => ({
  useStaffWorkspace: () => ({ hostel: { id: 7, name: 'North Block' } }),
}));
vi.mock('../common/PermissionControls', async () => {
  const { Popconfirm } = await vi.importActual('antd');
  return {
    PermissionButton: ({ permissionAction, loading, block, ...props }) => <button type="button" {...props} />,
    PermissionNativeButton: ({ permissionAction, ...props }) => <button {...props} />,
    PermissionPopconfirm: ({ permissionAction, ...props }) => <Popconfirm {...props} />,
  };
});

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  vi.clearAllMocks();
  wardenAPI.getMessBills.mockResolvedValue({
    data: {
      data: {
        bills: [{ id: 1, amount: 1850, status: 'pending', due_date: '2026-12-07', MessBillStudent: { userName: 'Ananya' } }],
        totalBills: 1, totalAmount: 1850, pendingBills: 1, pendingAmount: 1850, paidBills: 0, paidAmount: 0,
      },
    },
  });
  messAPI.getMenuSchedule.mockResolvedValue({
    data: {
      data: [{ scheduled_date: '2026-12-01', status: 'served', meal_time: 'lunch', cost_per_serving: 65, Menu: { name: 'Meals' } }],
    },
  });
  wardenAPI.previewMessBills.mockResolvedValue({
    data: {
      data: {
        period: { month: 12, year: 2026 },
        scopeLabel: 'North Block',
        historicalImport: false,
        legacyConflict: false,
        dailyRate: 62.5,
        studentCount: 12,
        newBillsCount: 11,
        existingBillsCount: 1,
        grandTotal: 22500,
        newBillsAmount: 20650,
      },
    },
  });
});

afterEach(cleanup);

it('renders server-calculated billing preview before generation', async () => {
  render(<ConfigProvider theme={{ token: { motion: false } }}><MessBillManagement /></ConfigProvider>);
  expect(await screen.findByRole('region', { name: 'Server billing preview' })).toHaveTextContent('North Block');
  expect(screen.getByRole('region', { name: 'Server billing preview' })).toHaveTextContent('11 / 1');
  expect(screen.getByRole('region', { name: 'Server billing preview' })).toHaveTextContent('₹20,650.00');
  expect(screen.getByRole('button', { name: /Generate Bills for/i })).toBeEnabled();
});

it('blocks generation on preview error and retries cleanly', async () => {
  wardenAPI.previewMessBills.mockRejectedValueOnce({ response: { data: { message: 'Policy unavailable.' } } });
  render(<ConfigProvider theme={{ token: { motion: false } }}><MessBillManagement /></ConfigProvider>);
  expect(await screen.findByText('Billing preview unavailable')).toBeVisible();
  expect(screen.getByText('Policy unavailable.')).toBeVisible();
  expect(screen.getByRole('button', { name: /Generate Bills for/i })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(wardenAPI.previewMessBills).toHaveBeenCalledTimes(2));
});

it('disables generation when legacy conflict is detected and preserves existing bills', async () => {
  wardenAPI.previewMessBills.mockResolvedValueOnce({
    data: {
      data: {
        period: { month: 12, year: 2026 },
        scopeLabel: 'North Block',
        historicalImport: false,
        legacyConflict: true,
        dailyRate: 60,
        studentCount: 5,
        newBillsCount: 0,
        existingBillsCount: 5,
        grandTotal: 9000,
        newBillsAmount: 0,
      },
    },
  });
  render(<ConfigProvider theme={{ token: { motion: false } }}><MessBillManagement /></ConfigProvider>);
  expect(await screen.findByText('Legacy bills detected')).toBeVisible();
  expect(screen.getByRole('button', { name: /Generate Bills for/i })).toBeDisabled();
  expect(wardenAPI.generateMessBills).not.toHaveBeenCalled();
});
