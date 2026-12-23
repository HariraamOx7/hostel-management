import React from 'react';
import { Pencil } from 'lucide-react';
import { PermissionButton } from './PermissionControls';

/*
 * The one Edit button: pencil and word, in the secondary style everywhere.
 * Pass `children` only when the word needs to say more ("Edit layout").
 * `size` and `type` are dropped on purpose so every Edit button looks the same.
 */
export default function EditButton({ children = 'Edit', size, type, icon, ...props }) {
  return <PermissionButton icon={<Pencil size={15} aria-hidden="true" />} {...props}>{children}</PermissionButton>;
}
