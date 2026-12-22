import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Modal } from 'antd';
import confirmAction from './confirmAction';

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => { Modal.destroyAll(); });

it('names the record and action, and Keep or Escape never confirms', async () => {
  const onConfirm = vi.fn();
  confirmAction({ action: 'Remove supplier', record: 'Kumar Traders', danger: true, consequence: 'Only suppliers without orders can be removed.', onConfirm });

  expect((await screen.findAllByText('Remove supplier Kumar Traders?')).length).toBeGreaterThan(0);
  const keep = screen.getByRole('button', { name: 'Keep', hidden: true });
  const remove = screen.getByRole('button', { name: 'Remove supplier', hidden: true });
  await waitFor(() => expect(document.activeElement).toBe(keep));
  expect(remove.className).toContain('dangerous');

  fireEvent.keyDown(document.activeElement, { key: 'Escape', code: 'Escape', keyCode: 27 });
  fireEvent.click(keep);
  await new Promise(resolve => setTimeout(resolve, 300));
  expect(onConfirm).not.toHaveBeenCalled();
});

it('confirms once with the action verb on the button', async () => {
  const onConfirm = vi.fn();
  confirmAction({ action: 'Publish rule', record: 'Boys Hostel 1', onConfirm });
  fireEvent.click(await screen.findByRole('button', { name: 'Publish rule', hidden: true }));
  await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
});
