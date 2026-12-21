import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import InfoNotice from './InfoNotice';

afterEach(() => localStorage.clear());

it('renders a dismissible top-right X button and hides when clicked', () => {
  const onDismiss = vi.fn();
  render(
    <InfoNotice title="Helpful tip" onDismiss={onDismiss}>
      Use your username or roll number to sign in.
    </InfoNotice>
  );

  expect(screen.getByText('Helpful tip')).toBeVisible();
  expect(screen.getByText('Use your username or roll number to sign in.')).toBeVisible();

  const closeButton = screen.getByRole('button', { name: 'Dismiss info' });
  expect(closeButton).toBeVisible();
  fireEvent.click(closeButton);

  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Helpful tip')).toBeNull();
});

it('persists dismissal in localStorage when storageKey is provided', () => {
  const { unmount } = render(
    <InfoNotice storageKey="test-pilot-note" closeLabel="Dismiss pilot notice">
      Pilot banner copy.
    </InfoNotice>
  );

  fireEvent.click(screen.getByRole('button', { name: 'Dismiss pilot notice' }));
  expect(localStorage.getItem('test-pilot-note')).toBe('1');
  unmount();

  render(
    <InfoNotice storageKey="test-pilot-note" closeLabel="Dismiss pilot notice">
      Pilot banner copy.
    </InfoNotice>
  );
  expect(screen.queryByText('Pilot banner copy.')).toBeNull();
});

it('supports tone and density variants with custom closeLabel', () => {
  const { container } = render(
    <InfoNotice tone="warning" size="compact" closeLabel="Close warning">
      Please review details before saving.
    </InfoNotice>
  );

  const root = container.firstChild;
  expect(root).toHaveClass('info-notice', 'info-notice-warning', 'info-notice-compact');
  expect(screen.getByRole('button', { name: 'Close warning' })).toBeVisible();
});
