import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CalculateDailyCharges from './CalculateDailyCharges';
import { messAPI } from '../../services/api';

vi.mock('../../services/api', () => ({ messAPI: { calculateDailyCharges: vi.fn() } }));
vi.mock('../common/PermissionControls', async () => {
  const { Popconfirm } = await vi.importActual('antd');
  return {
    PermissionButton: ({ permissionAction, loading, ...props }) => <button type="button" {...props} />,
    PermissionPopconfirm: ({ permissionAction, ...props }) => <Popconfirm {...props} />,
  };
});

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  vi.clearAllMocks();
  messAPI.calculateDailyCharges.mockResolvedValue({
    data: {
      message: 'Daily charges applied.',
      data: {
        totalDailyMenuCost: 1200,
        detailedExpenses: [{ expenseTypeName: 'Gas', amount: 300 }],
        totalChargeableAmount: 1500,
        studentsCharged: 10,
        studentsExempt: 2,
        dailyCost: 150,
      },
    },
  });
});

afterEach(cleanup);

it('requires confirmation before applying daily charges and renders sequentially numbered breakdown', async () => {
  render(<CalculateDailyCharges />);
  fireEvent.click(screen.getByRole('button', { name: /Calculate & Apply for/i }));
  expect(messAPI.calculateDailyCharges).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Calculate & Apply' }));
  await waitFor(() => expect(messAPI.calculateDailyCharges).toHaveBeenCalledTimes(1));
  expect(await screen.findByText('1. Total Menu Cost (Gross)')).toBeVisible();
  expect(screen.getByText('2.1 Daily Expense (Gas) (Gross)')).toBeVisible();
  expect(screen.getByText('3. Total Chargeable Amount (Gross Sum of Menu + Expenses)')).toBeVisible();
  expect(screen.getByText('4. Number of Students to Charge')).toBeVisible();
  expect(screen.getByText('5. Final Daily Cost per Student')).toBeVisible();
});
