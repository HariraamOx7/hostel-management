import React from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import SidePanel from './SidePanel';

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

afterEach(cleanup);

it('guards default footer against double-submit and blocks dismissal while saving', async () => {
  let resolveSave;
  const onOk = vi.fn(() => new Promise(resolve => { resolveSave = resolve; }));
  const onCancel = vi.fn();
  render(
    <SidePanel open title="Edit record" onOk={onOk} onCancel={onCancel}>
      <p>Body</p>
    </SidePanel>
  );
  const save = await screen.findByRole('button', { name: 'Save changes' });
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  fireEvent.click(save);
  fireEvent.click(save);
  expect(onOk).toHaveBeenCalledTimes(1);
  expect(cancel).toBeDisabled();
  expect(screen.queryByRole('button', { name: /close/i })).toBeNull();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onCancel).not.toHaveBeenCalled();
  resolveSave();
  await waitFor(() => expect(cancel).toBeEnabled());
});

it('marks custom footer actions aria-busy and inert while confirmLoading is true', async () => {
  const onCancel = vi.fn();
  render(
    <SidePanel open title="Review" confirmLoading onCancel={onCancel} footer={<button type="button">Custom Submit</button>}>
      <p>Details</p>
    </SidePanel>
  );
  const footer = (await screen.findByRole('button', { name: 'Custom Submit' })).closest('.workspace-side-panel-actions');
  expect(footer).toHaveAttribute('aria-busy', 'true');
  expect(footer).toHaveAttribute('inert');
  expect(screen.queryByRole('button', { name: /close/i })).toBeNull();
});

