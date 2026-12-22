import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import ManageBills from './ManageBills';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('../common/PermissionControls', () => ({
  PermissionButton: ({ permissionAction, loading, icon, htmlType, ...props }) => <button type={htmlType || 'button'} {...props}>{icon}{props.children}</button>,
}));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(url => {
    if (url.startsWith('/mess/bills')) {
      return Promise.resolve({ data: { data: [
        { id: 1, month: 12, year: 2026, amount: 1850, status: 'pending', due_date: '2026-12-31', MessBillStudent: null },
        { id: 2, month: 12, year: 2026, amount: 2100, status: 'paid', due_date: null, MessBillStudent: { userName: 'Ananya' } },
      ] } });
    }
    return Promise.resolve({ data: { data: [] } });
  });
});

afterEach(cleanup);

it('renders bills safely with missing student names and due dates and sorts without crashing', async () => {
  render(<ManageBills />);
  await screen.findByText('Ananya');
  expect(screen.getByText('Unknown')).toBeVisible();
  expect(screen.getByText('₹1,850.00')).toBeVisible();
  fireEvent.click(screen.getByRole('columnheader', { name: /Student/i }));
  expect(screen.getByText('Ananya')).toBeVisible();
});

it('opens the Allocate Mess Fees modal via AntD open prop', async () => {
  render(<ConfigProvider theme={{ token: { motion: false } }}><ManageBills /></ConfigProvider>);
  await screen.findByText('Ananya');
  fireEvent.click(screen.getByRole('tab', { name: 'Fees Allocation' }));
  fireEvent.click(await screen.findByRole('button', { name: /Allocate Fees/i }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(dialog).toHaveTextContent('Allocate Mess Fees');
  expect(screen.getByRole('button', { name: 'Proceed with Allocation' })).toBeInTheDocument();
});

it('shows an inline error and Retry action when bills fail to load', async () => {
  api.get.mockImplementation(url => url.startsWith('/mess/bills')
    ? Promise.reject({ response: { data: { message: 'Billing service offline' } } })
    : Promise.resolve({ data: { data: [] } }));
  render(<ManageBills />);
  expect(await screen.findByText('Billing service offline')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
});
