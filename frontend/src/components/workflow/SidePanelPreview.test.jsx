import React from 'react';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import SidePanelPreview from './SidePanelPreview';
vi.mock('react-chartjs-2', () => ({ Doughnut: () => <div/>, Bar: () => <div/> }));

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});
function openPhase(phase) {
  history.replaceState(null, '', '/side-panel-preview/' + phase);
  render(<SidePanelPreview/>);
}

test('phase 1 approves and advances the queue, then opens a linkable full page', async () => {
  openPhase(1);
  fireEvent.click(screen.getAllByRole('button', { name: 'Review' })[0]);
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Approve & next' }));
  await dialog.findByText('Checkout · EX-1043');
  fireEvent.click(dialog.getByRole('button', { name: 'Open full page' }));
  expect(location.hash).toBe('#EX-1043');
  expect(screen.getByRole('button', { name: 'Back to queue' })).toBeVisible();
});

test('phase 2 exposes quick approval only on the eligible request and updates the queue', () => {
  openPhase(2);
  expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('EX-1042 approved');
});

test('phase 3 filters vacant rooms and lets users return from a room detail', async () => {
  openPhase(3);
  fireEvent.click(screen.getByRole('button', { name: /Rooms with vacancy/ }));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(await dialog.findByRole('button', { name: 'S-102' }));
  expect(dialog.getByRole('button', { name: 'Assign resident' })).toBeEnabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Back to room list' }));
  expect(dialog.getByPlaceholderText('Search room #')).toBeVisible();
});

test('narrow room occupancy panel displays compact cards with all actions visible', async () => {
  const original = window.innerWidth;
  try {
    window.innerWidth = 600;
    openPhase(3);
    fireEvent.click(screen.getByRole('button', { name: /Rooms with vacancy/ }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByRole('button', { name: 'Room S-102' })).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Assign a resident to room S-102' })).toBeVisible();
    expect(dialog.getByText('3 / 4 occupied · 1 open')).toBeVisible();
  } finally { window.innerWidth = original; }
},30000);

test('phase 4 opens a management editor and saves edited sample fields', async () => {
  openPhase(4);
  fireEvent.click(screen.getByRole('button', { name: 'Holidays' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Holiday name'), { target: { value: 'Pongal holiday' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
  expect(screen.getByRole('status')).toHaveTextContent('Sample record saved');
  expect(screen.getByText('Pongal holiday')).toBeVisible();
}, 30000);

test('phase 5 opens an admin side panel', async () => {
  openPhase(5);
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByLabelText('Assigned hostel')).toHaveValue('Boys Hostel 1');
  expect(dialog.getByRole('button', { name: 'Save changes' })).toBeEnabled();
});
