import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
const render = ui => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
vi.mock('../../context/AuthContext',()=>({useAuth:vi.fn()}));
import { useAuth } from '../../context/AuthContext';
import Header from './Header';

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(cleanup);
afterAll(() => vi.unstubAllGlobals());
describe('Admin workspace switcher',()=>{
  it.each(['admin', 'mess'])('uses the college header in the %s workspace', workspace => {
    useAuth.mockReturnValue({ user: { role: 'admin' } });
    render(<Header workspace={workspace} />);
    expect(screen.getByRole('img', { name: 'National Engineering College logo' })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^${workspace} portal$`, 'i'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Workspace' })).toBeInTheDocument();
  });
  it('selects a hostel and dispatches the confirmed warden scope',async()=>{
    useAuth.mockReturnValue({user:{role:'admin',username:'admin'}});
    const change=vi.fn();
    render(<Header workspace="admin" onWorkspaceChange={change} workspaceHostelOptions={[{ id: 5, name: 'Boys Hostel' }]} />);
    const picker=screen.getByRole('button',{name:'Workspace'});
    expect(picker).toHaveAttribute('aria-expanded','false');
    fireEvent.click(picker);
    const dialog = await screen.findByRole('dialog', { name: 'Workspace options' });
    const warden = within(dialog).getByRole('button', {name:/Warden/});
    expect(within(dialog).getAllByRole('button')).toHaveLength(4);
    expect(picker).toHaveAttribute('aria-expanded','true');
    fireEvent.click(warden);
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('radio',{name:/Boys Hostel/}));
    fireEvent.click(screen.getByRole('button',{name:'Switch to Warden'}));
    expect(change).toHaveBeenCalledWith({workspace:'warden',hostelId:5});
    expect(picker).toHaveAttribute('aria-expanded','false');
  });
  it('logs out from the bottom of the Workspace menu without switching workspace',async()=>{
    const logout=vi.fn();
    const change=vi.fn();
    useAuth.mockReturnValue({user:{role:'admin'},logout});
    render(<Header workspace="admin" onWorkspaceChange={change} />);
    const picker=screen.getByRole('button',{name:'Workspace'});
    fireEvent.click(picker);
    const dialog = await screen.findByRole('dialog', { name: 'Workspace options' });
    const item=within(dialog).getByRole('button',{name:'Logout'});
    expect(within(dialog).getAllByRole('button').at(-1)).toBe(item);
    fireEvent.click(item);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
    expect(picker).toHaveAttribute('aria-expanded','false');
  });
  it('moves a draft selection with arrow keys and dismisses without switching', async () => {
    useAuth.mockReturnValue({user:{role:'admin'},logout:vi.fn()});
    const change = vi.fn();
    render(<Header workspace="admin" onWorkspaceChange={change} workspaceHostelOptions={[{id:1,name:'Hall A'},{id:2,name:'Hall B'}]} />);
    const trigger = screen.getByRole('button', { name:'Workspace' });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', {name:'Workspace options'});
    fireEvent.click(within(dialog).getByRole('button',{name:/Warden/}));
    const first = within(dialog).getByRole('radio',{name:/Hall A/});
    fireEvent.keyDown(first, {key:'ArrowDown'});
    const second = within(dialog).getByRole('radio',{name:/Hall B/});
    expect(second).toBeChecked();
    fireEvent.keyDown(second, {key:'Escape'});
    expect(trigger).toHaveFocus();
    expect(change).not.toHaveBeenCalled();
  });

  it('does not offer workspace switching to a regular Warden',()=>{
    useAuth.mockReturnValue({user:{role:'warden'}});
    render(<Header workspace="warden" />);
    expect(screen.queryByRole('button',{name:'Workspace'})).toBeNull();
  });
  it('identifies a staff resident without exposing an administration workspace',()=>{
    useAuth.mockReturnValue({user:{role:'student',resident_type:'staff',username:'Resident'}});
    render(<Header workspace="student" />);
    expect(screen.getByText('Staff resident portal')).toBeInTheDocument();
    expect(screen.getByText('Staff resident')).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Workspace'})).toBeNull();
  });
});
