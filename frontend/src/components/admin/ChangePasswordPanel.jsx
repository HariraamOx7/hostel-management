import React, { useRef, useState } from 'react';
import { Checkbox, Form, Input } from 'antd';
import { normalizeRole } from '../../../../shared/roles.js';
import { adminAPI, authAPI } from '../../services/api';
import SidePanel from '../common/SidePanel';
import WorkspaceAlert from '../common/WorkspaceAlert';
import { message } from '../common/workspaceFeedback';
import FactList from '../ui/FactList';

// Same limits as passwordError() on the server, which has the final say.
const passwordRules = [
  { required: true, message: 'Enter a new password' },
  { validator: (_, value) => {
    if (!value) return Promise.resolve();
    if (value.length < 8) return Promise.reject(new Error('Use at least 8 characters'));
    if (new TextEncoder().encode(value).length > 72) return Promise.reject(new Error('This password is too long. Use a shorter one'));
    return Promise.resolve();
  } },
];
const matchRule = ({ getFieldValue }) => ({
  validator: (_, value) => !value || value === getFieldValue('newPassword')
    ? Promise.resolve() : Promise.reject(new Error('The passwords do not match')),
});

function outcome(account, isSelf) {
  const role = normalizeRole(account.role);
  if (isSelf) return 'You stay signed in here. Your other devices are signed out.';
  if (role === 'supplier') return 'They are signed out everywhere. At their next sign-in on the supplier page, they must set their own password.';
  if (role === 'student' && account.roll_number) return 'They are signed out everywhere. At their next sign-in with their roll number, they must set their own password.';
  return 'They are signed out everywhere and use this password from their next sign-in.';
}

export default function ChangePasswordPanel({ account, isSelf, onClose }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(false);
  const type = shown ? 'text' : 'password';
  const pending = useRef(false);
  const facts = [
    { label: 'User', value: account.userName },
    { label: 'Role', value: account.role?.roleName || 'No role' },
    ...(account.roll_number ? [{ label: normalizeRole(account.role) === 'guest' ? 'Sign-in ID' : 'Roll no.', value: account.roll_number }] : []),
  ];

  const save = async values => {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      // Your own password goes through the usual route, which checks the current one.
      if (isSelf) await authAPI.changePassword(values);
      else await adminAPI.changeUserPassword(account.userId, values);
      message.success(isSelf ? 'Your password was changed' : `Password changed for ${account.userName}`);
      onClose();
    } catch (failure) {
      setError(failure.message?.replace(/^API Error:\s*/, '') || 'Unable to change the password. Try again.');
      pending.current = false;
      setSaving(false);
    }
  };

  if (account.phone_sign_in) {
    return <SidePanel title="Change password" open width={520} onCancel={onClose} footer={null}>
      <div className="change-password-panel">
        <FactList items={facts} />
        <WorkspaceAlert persistent type="info" showIcon title="This parent has no password"
          description="They sign in with their registered mobile number and the student’s date of birth." />
      </div>
    </SidePanel>;
  }

  return <SidePanel title="Change password" open width={520} onCancel={onClose} okText="Change password"
    okButtonProps={{ htmlType: 'submit', form: 'change-user-password' }} confirmLoading={saving}>
    <div className="change-password-panel">
      <FactList items={facts} />
      {error && <WorkspaceAlert persistent role="alert" type="error" showIcon title={error} />}
      <Form form={form} name="change-user-password" className="manage-user-form" layout="vertical" requiredMark={false}
        validateTrigger="onBlur" onFinish={save}>
        {isSelf && <Form.Item name="oldPassword" label="Current password" rules={[{ required: true, message: 'Enter your current password' }]}>
          <Input type={type} autoComplete="current-password" />
        </Form.Item>}
        <Form.Item name="newPassword" label="New password" extra="At least 8 characters." rules={passwordRules}>
          <Input type={type} autoComplete="new-password" />
        </Form.Item>
        <Form.Item name="confirmPassword" label="Enter the new password again" dependencies={['newPassword']}
          rules={[{ required: true, message: 'Enter the new password again' }, matchRule]}>
          <Input type={type} autoComplete="new-password" />
        </Form.Item>
        {/* Ant Design's eye icon cannot be reached by keyboard, so one labelled checkbox covers every field. */}
        <Checkbox checked={shown} onChange={event => setShown(event.target.checked)}>Show {isSelf ? 'passwords' : 'password'}</Checkbox>
      </Form>
      <p className="change-password-outcome">{outcome(account, isSelf)}{!isSelf && ' The password is not emailed, so give it to them yourself.'}</p>
    </div>
  </SidePanel>;
}
