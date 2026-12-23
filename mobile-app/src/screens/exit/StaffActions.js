import React, { useState } from 'react';
import { View } from 'react-native';
import { CalendarClock, FlagTriangleRight, LogIn, LogOut, ReceiptText, ShieldOff, Undo2 } from 'lucide-react-native';
import Button from '../../components/common/Button';
import Card from '../../components/common/Card';
import Dropdown from '../../components/common/Dropdown';
import Input from '../../components/common/Input';
import { Text } from '../../components/common/ReferenceDesign';
import colors from '../../theme/colors';

const icons = { extension: CalendarClock, report: FlagTriangleRight, checkin: LogIn, checkout: LogOut,
  void: Undo2, revoke: ShieldOff, mess: ReceiptText };
const nowInIndia = () => new Date(Date.now() + 19800000).toISOString().slice(0, 16).replace('T', ' ');

// Work that is waiting gets its own card with the decision in reach. Record fixes stay collapsed rows.
export default function StaffActions({ actions, busy, onSubmit, screen }) {
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState({});
  const waiting = actions.filter(action => action.pending);
  const fixes = actions.filter(action => !action.pending);
  const permission = { permissionScreen: screen, permissionAction: 'approve' };

  const row = (action, divided) => {
    const Icon = icons[action.kind] || FlagTriangleRight;
    const active = open?.kind === action.kind;
    const chosen = active && action.buttons.find(([value]) => value === open.decision);
    const tint = action.danger ? ['#fef2f2', '#b91c1c'] : action.pending ? ['#fffbeb', '#92400e'] : ['#f1f5f9', '#0f172a'];
    const incomplete = active && (action.note === 'required' && !form.note.trim() || action.options && !form.category ||
      action.time && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(form.time));
    return <View key={action.kind} style={{ gap: 12, paddingTop: divided ? 14 : 0, borderTopWidth: divided ? 1 : 0, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: tint[0] }}>
          <Icon size={18} color={tint[1]}/>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: '700' }}>{action.title}</Text>
          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.mutedText }}>{action.detail}</Text>
        </View>
      </View>
      {!active && <View style={{ flexDirection: 'row', gap: 8 }}>
        {action.buttons.map(([decision, label]) => <View key={decision} style={{ flex: 1 }}>
          <Button {...permission} disabled={busy} variant={action.pending && decision === 'approve' ? 'primary' : 'secondary'}
            onPress={() => { setOpen({ kind: action.kind, decision }); setForm({ note: '', time: action.time ? nowInIndia() : undefined, category: '' }); }}>
            {action.pending ? label : label.split(' ')[0]}</Button>
        </View>)}
      </View>}
      {chosen && <View style={{ gap: 10 }}>
        {action.time && <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 13, fontWeight: '700' }}>When it happened (IST)</Text>
          <Input accessibilityLabel="Time in India" placeholder="YYYY-MM-DD HH:MM" value={form.time}
            onChangeText={time => setForm({ ...form, time })}/>
        </View>}
        {action.options && <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 13, fontWeight: '700' }}>Reduction category</Text>
          <Dropdown accessibilityLabel="Reduction category" value={form.category} placeholder="Choose one"
            options={action.options.map(([value, label]) => ({ value, label }))}
            onChange={category => setForm({ ...form, category })}/>
        </View>}
        <Input accessibilityLabel={action.note === 'required' ? 'Reason' : 'Note'} multiline maxLength={1000} value={form.note}
          placeholder={action.note === 'required' ? 'Reason, saved with your name' : 'Note (optional)'}
          onChangeText={note => setForm({ ...form, note })}/>
        <Button {...permission} loading={busy} disabled={Boolean(incomplete)} onPress={async () => {
          const body = { kind: action.kind, decision: open.decision, ...form, time: form.time?.replace(' ', 'T') };
          if (await onSubmit(body)) setOpen(null);
        }}>{'Confirm · ' + chosen[1]}</Button>
        <Button variant="secondary" disabled={busy} onPress={() => setOpen(null)}>Cancel</Button>
      </View>}
    </View>;
  };

  return <>
    {waiting.length > 0 && <Card style={{ padding: 16, gap: 14, borderColor: '#d97706', borderTopWidth: 3 }}>
      <Text accessibilityRole="header" style={{ fontSize: 16, fontWeight: '700' }}>{'Waiting for you · ' + waiting.length}</Text>
      {waiting.map((action, index) => row(action, index > 0))}
    </Card>}
    {fixes.length > 0 && <Card style={{ padding: 16, gap: 14 }}>
      <View style={{ gap: 2 }}>
        <Text accessibilityRole="header" style={{ fontSize: 16, fontWeight: '700' }}>Correct the record</Text>
        <Text style={{ fontSize: 13, color: colors.mutedText }}>For missed scans and mistakes. Each change needs a reason.</Text>
      </View>
      {fixes.map(action => row(action, true))}
    </Card>}
  </>;
}
