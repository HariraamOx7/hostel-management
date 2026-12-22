import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import WorkspacePageHeader from './WorkspacePageHeader';
import WorkspaceToolbar from './WorkspaceToolbar';
import StatusBadge from '../ui/StatusBadge';
import Stepper from '../ui/Stepper';

afterEach(cleanup);

it('WorkspacePageHeader supports primary h1 and embedded h2 levels', () => {
  const { rerender } = render(<WorkspacePageHeader level={1} title="Primary Title" description="Scope" />);
  expect(screen.getByRole('heading', { level: 1, name: 'Primary Title' })).toBeInTheDocument();
  rerender(<WorkspacePageHeader level={2} title="Embedded Section" />);
  expect(screen.getByRole('heading', { level: 2, name: 'Embedded Section' })).toBeInTheDocument();
});

it('WorkspaceToolbar exposes named group semantics when label is provided', () => {
  render(
    <>
      <WorkspaceToolbar label="Date filters"><button type="button">Today</button></WorkspaceToolbar>
      <WorkspaceToolbar label="Status filters"><button type="button">Active</button></WorkspaceToolbar>
    </>
  );
  expect(screen.getByRole('group', { name: 'Date filters' })).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Status filters' })).toBeInTheDocument();
});

it('StatusBadge defaults unknown/neutral status safely with decorative dot', () => {
  const { container } = render(<StatusBadge dot>Unverified</StatusBadge>);
  const badge = container.querySelector('.ui-badge');
  expect(badge).toHaveClass('ui-tone-neutral');
  expect(badge.querySelector('.ui-dot')).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByText('Unverified')).toBeVisible();
});

it('Stepper marks current step, allows returning to completed steps, and blocks skipping ahead', () => {
  const onStep = vi.fn();
  render(
    <Stepper
      current={1}
      onStep={onStep}
      steps={[
        { key: 'student', label: 'Student' },
        { key: 'room', label: 'Room' },
        { key: 'confirm', label: 'Confirm' },
      ]}
    />
  );
  const items = within(screen.getByRole('list', { name: 'Progress' })).getAllByRole('listitem');
  expect(items[1]).toHaveAttribute('aria-current', 'step');
  expect(within(items[2]).queryByRole('button')).toBeNull();
  fireEvent.click(within(items[0]).getByRole('button', { name: /Student/i }));
  expect(onStep).toHaveBeenCalledWith('student');
});

