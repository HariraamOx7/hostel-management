import React from 'react';
import { Input } from 'antd';

// A labelled grid of text fields. Errors come from the server, keyed by field name.
export default function SupplierForm({ idPrefix, fields, values, errors = {}, disabled, onChange, locked = [], placeholders = {} }) {
  return <div className="supplier-form">
    {fields.map(({ name, label, hint, inputMode, secret }) => {
      const id = `${idPrefix}-${name}`;
      const lockedField = locked.includes(name);
      const problem = errors[name];
      return <div className="supplier-field" key={name}>
        <label htmlFor={id}>{label}</label>
        <Input id={id} value={values[name] ?? ''} inputMode={inputMode} autoComplete={secret ? 'off' : undefined}
          disabled={disabled || lockedField} placeholder={placeholders[name]}
          status={problem ? 'error' : undefined} aria-invalid={Boolean(problem)}
          aria-describedby={problem || hint || lockedField ? `${id}-note` : undefined}
          onChange={event => onChange(name, event.target.value)} />
        {(problem || lockedField || hint) && <small id={`${id}-note`} className={problem ? 'supplier-error' : undefined}>
          {problem || (lockedField ? 'Only the college can change this.' : hint)}
        </small>}
      </div>;
    })}
  </div>;
}
