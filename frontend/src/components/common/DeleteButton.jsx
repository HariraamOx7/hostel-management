import React from 'react';
import { Trash2 } from 'lucide-react';
import { PermissionButton } from './PermissionControls';

/*
 * The one Delete button: red bin and word, quiet until hovered. It only opens the
 * page's own confirmation; it never deletes by itself. Forwards its ref so it can
 * sit inside a Popconfirm. `size`, `type` and `icon` are dropped so all look alike.
 */
const DeleteButton = React.forwardRef(function DeleteButton({ children = 'Delete', size, type, icon, ghost, ...props }, ref) {
  return <PermissionButton ref={ref} danger type="text" icon={<Trash2 size={15} aria-hidden="true" />} {...props}>{children}</PermissionButton>;
});

export default DeleteButton;
