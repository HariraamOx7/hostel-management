import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import { MemoryRouter } from 'react-router-dom';
import ComplaintManagement from './ComplaintManagement';
import { wardenAPI } from '../../services/api';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'warden', hostel: { name: 'North Hostel' } } }) }));
vi.mock('../../services/api', () => ({ wardenAPI: { getComplaints: vi.fn(), updateComplaint: vi.fn() } }));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const complaint = { id: 4, status: 'submitted', Student: { userName: 'Resident A', roll_number: 'NEC701' }, subject: 'Desk repair',
  description: 'The desk leg is loose.', category: 'maintenance', priority: 'high', createdAt: '2026-11-20T03:00:00Z' };
const slow = { timeout: 5000 };

const mount = async () => {
  wardenAPI.getComplaints.mockImplementation(async params => ({ data: { data: [params.id
    ? { ...complaint, events: [{ status: 'submitted', note: 'Desk needs a second look', at: '2026-11-21T03:00:00Z', actor: 'Warden B' }] }
    : complaint] } }));
  wardenAPI.updateComplaint.mockResolvedValue({});
  render(<ConfigProvider theme={{ token: { motion: false } }}><MemoryRouter><ComplaintManagement /></MemoryRouter></ConfigProvider>);
  await screen.findByText('Desk repair', {}, slow);
};
const openReview = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Review complaint #4' }));
  return within(await screen.findByRole('dialog', {}, slow));
};

it('counts complaints by status, searches them and shows the history in review', async () => {
  await mount();
  expect(screen.getByRole('tab', { name: 'New (1)' })).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Open (1)' })).toHaveAttribute('aria-selected', 'true');
  const search = screen.getByRole('textbox', { name: 'Search complaints' });
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(screen.getByText('No complaints match these filters.')).toBeInTheDocument();
  fireEvent.change(search, { target: { value: 'nec701' } });
  const dialog = await openReview();
  expect(dialog.getByText(complaint.description)).toBeInTheDocument();
  expect(await dialog.findByText('Desk needs a second look', {}, slow)).toBeInTheDocument();
  expect(wardenAPI.updateComplaint).not.toHaveBeenCalled();
}, 60000);

it.each([
  ['Mark as solved', 'What was done?', 'Confirm solved', 'resolved'],
  ['Close complaint', 'Why is it being closed?', 'Confirm close', 'closed'],
])('%s needs a note and sends it', async (start, field, confirm, status) => {
  await mount();
  const dialog = await openReview();
  fireEvent.click(dialog.getByRole('button', { name: start }));
  expect(dialog.getByRole('button', { name: confirm })).toBeDisabled();
  fireEvent.change(dialog.getByLabelText(field), { target: { value: ' The leg was secured. ' } });
  fireEvent.click(dialog.getByRole('button', { name: confirm }));
  await waitFor(() => expect(wardenAPI.updateComplaint).toHaveBeenCalledWith(4, { status, resolution: 'The leg was secured.' }), slow);
}, 60000);

it('starts work without a note', async () => {
  await mount();
  const dialog = await openReview();
  fireEvent.click(dialog.getByRole('button', { name: 'Start work' }));
  await waitFor(() => expect(wardenAPI.updateComplaint).toHaveBeenCalledWith(4, { status: 'in_progress' }), slow);
}, 60000);
