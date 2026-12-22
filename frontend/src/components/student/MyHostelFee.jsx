import { useEffect, useState } from 'react';
import { Button, Card, Skeleton, Typography } from 'antd';
import { ExternalLink } from 'lucide-react';
import { studentAPI } from '../../services/api';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import WorkspaceAlert from '../common/WorkspaceAlert';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0,
});

export default function MyHostelFee({ isTabbed = false }) {
  const [attempt, setAttempt] = useState(0);
  const [hostel, setHostel] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    studentAPI.getProfile()
      .then(({ data }) => { if (active) setHostel(data?.data?.Hostel ?? null); })
      .catch(() => { if (active) setHostel(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  const amount = hostel?.annual_fee_amount;
  const hasFee = ['number', 'string'].includes(typeof amount) &&
    String(amount).trim() !== '' && Number.isFinite(Number(amount)) && Number(amount) >= 0;

  return <section className={isTabbed ? 'space-y-4' : 'module-page space-y-4'} aria-label="Hostel fee" aria-busy={loading}>
    {!isTabbed && <WorkspaceContextHeader headingAs="h1" title="Hostel fee" scope={hostel?.name} />}
    {loading ? <Skeleton active paragraph={{ rows: 3 }} /> : !hostel ?
      <WorkspaceAlert persistent type="error" showIcon title="Hostel fee unavailable"
        action={<Button onClick={() => { setLoading(true); setAttempt(n => n + 1); }}>Retry</Button>} /> :
      <Card className="max-w-2xl">
        {isTabbed && hostel.name && <Typography.Paragraph strong>{hostel.name}</Typography.Paragraph>}
        <Typography.Text type="secondary">Annual hostel fee</Typography.Text>
        <div className="t-figure mt-2 break-words">{hasFee ? currency.format(Number(amount)) : 'Not recorded'}</div>
        <div className="my-5">
          <Typography.Text strong>Payment status unavailable</Typography.Text>
          <p>Check with the Accounts Office (ground floor) before paying or requesting a receipt.</p>
        </div>
        <Button href="https://www.iobnet.co.in/iobpay/commonpage.do?type=HOSTEL%20FEES"
          target="_blank" rel="noopener noreferrer" icon={<ExternalLink size={16} aria-hidden="true" />}>
          Open IOB Pay
        </Button>
      </Card>}
  </section>;
}
