import React from 'react';
import { App as AntdApp } from 'antd';
import StudentRequestPage from './StudentRequestPage';
import MyMessCharges from './MyMessCharges';
import MyHostelFee from './MyHostelFee';

const StudentFeeTabs = () => {
  const items = [
    { key: 'mess', label: 'Mess charges', children: <MyMessCharges isTabbed={true} /> },
    { key: 'hostel', label: 'Hostel fees', children: <MyHostelFee isTabbed={true} /> },
  ];

  // The workspace theme comes from Layout; AntdApp keeps message and modal context for the tabs.
  return (
    <AntdApp>
      <StudentRequestPage title="Fees and payments" tabs={items} defaultTab="mess" />
    </AntdApp>
  );
};

export default StudentFeeTabs;
