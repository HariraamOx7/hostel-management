import { useCallback, useState } from 'react';

const LIMIT = 100;

// Edit state with undo and redo. A drag calls `begin` once and `preview` on every
// move, so the whole drag is one undo step.
export default function useLayoutEditor() {
  const [history, setHistory] = useState({ past: [], present: null, future: [], saved: null });

  const reset = useCallback(present => setHistory({ past: [], present, future: [], saved: present }), []);
  const change = useCallback(update => setHistory(current => {
    const present = typeof update === 'function' ? update(current.present) : update;
    return present === current.present ? current
      : { ...current, past: [...current.past, current.present].slice(-LIMIT), present, future: [] };
  }), []);
  const begin = useCallback(() => setHistory(current => ({
    ...current, past: [...current.past, current.present].slice(-LIMIT), future: [],
  })), []);
  const preview = useCallback(update => setHistory(current => ({ ...current, present: update(current.present) })), []);
  const undo = useCallback(() => setHistory(current => (current.past.length
    ? { ...current, past: current.past.slice(0, -1), present: current.past.at(-1), future: [current.present, ...current.future] } : current)), []);
  const redo = useCallback(() => setHistory(current => (current.future.length
    ? { ...current, past: [...current.past, current.present], present: current.future[0], future: current.future.slice(1) } : current)), []);

  return {
    state: history.present, dirty: history.present !== history.saved, canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    reset, change, begin, preview, undo, redo,
  };
}
