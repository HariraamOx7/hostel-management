import React, { useEffect, useState } from 'react';
import { App, Button, Input } from 'antd';
import api from '../../../services/api';
import Alert from '../../common/WorkspaceAlert';
import FactList from '../../ui/FactList';

// Letters and digits that cannot be mistaken for each other when read out: no 0, O, 1, l or I.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz', DIGITS = '23456789';
const pick = (set, count) => Array.from(crypto.getRandomValues(new Uint32Array(count)), value => set[value % set.length]).join('');
export const temporaryPassword = () => `${pick(LETTERS, 4)}-${pick(LETTERS, 4)}-${pick(DIGITS, 4)}`;
// "K R Stores" becomes krstores. The server checks it and offers another when it is taken.
export const usernameFrom = name => {
  const stem = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^[0-9]+/, '').slice(0, 24);
  return !stem ? '' : stem.length < 4 ? `supplier${stem}` : stem;
};

// Checks the filled fields shortly after typing stops. Returns { errors, username, sellers }.
export function usePrecheck(active, fields) {
  const [result, setResult] = useState({ errors: {}, username: null, sellers: [] });
  const body = JSON.stringify(fields);
  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.post('/procurement/suppliers/precheck', JSON.parse(body), { signal: controller.signal })
        .then(response => { if (!controller.signal.aborted) setResult({ errors: {}, sellers: [], username: null, ...response.data.data, checked: body }); })
        .catch(() => {}); // Saving runs the same checks, so a failed early check blocks nothing.
    }, 450);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [active, body]);
  return result.checked === body ? result : { ...result, errors: {} };
}

export function SignInFields({ idPrefix, values, errors = {}, suggestion, onChange }) {
  const field = (name, label, hint, control) => {
    const id = `${idPrefix}-${name}`, problem = errors[name];
    return <div className="supplier-field">
      <label htmlFor={id}>{label}</label>
      {control({ id, value: values[name], status: problem ? 'error' : undefined, 'aria-invalid': Boolean(problem), 'aria-describedby': `${id}-note`,
        autoComplete: 'off', onChange: event => onChange(name, event.target.value) })}
      <small id={`${id}-note`} className={problem ? 'supplier-error' : undefined}>{problem || hint}</small>
      {name === 'username' && problem && suggestion && suggestion !== values.username
        && <div><Button size="small" onClick={() => onChange('username', suggestion)}>Use {suggestion}</Button></div>}
    </div>;
  };
  return <div className="supplier-form">
    {field('username', 'Username', 'Made from the business name. You can change it.', props => <Input {...props} autoCapitalize="none" spellCheck={false} maxLength={30}/>)}
    {field('email', 'Email', 'The account notice goes here.', props => <Input {...props} inputMode="email"/>)}
    {field('password', 'Temporary password', 'At least 8 characters. The supplier replaces it at first sign-in.', props => <div className="supplier-password">
      <Input {...props} autoCapitalize="none" spellCheck={false}/><Button onClick={() => onChange('password', temporaryPassword())}>Generate</Button></div>)}
  </div>;
}

// Shown once, straight after the account is made. The password cannot be read again later.
export function SignInDetails({ account, password }) {
  const { message } = App.useApp();
  const address = `${window.location.origin}/supplier-login`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Supplier sign-in: ${address}\nUsername: ${account.username}\nTemporary password: ${password}`);
      message.success('Sign-in details copied');
    } catch { message.error('Copying was blocked. Select the details and copy them yourself.'); }
  };
  return <>
    <p>Give these to the supplier now. The password is not emailed and cannot be shown again.</p>
    <FactList items={[{ label: 'Sign-in page', value: address }, { label: 'Username', value: account.username }, { label: 'Email', value: account.email }, { label: 'Temporary password', value: password }]}/>
    <div><Button onClick={copy}>Copy sign-in details</Button></div>
    {!account.emailed && <Alert persistent type="warning" showIcon title="The notice email could not be sent" description="The account works. Tell the supplier yourself."/>}
  </>;
}
