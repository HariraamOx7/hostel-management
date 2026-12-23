import React, { useState } from 'react';
import { View } from 'react-native';
import { Check, Clock3, ShieldCheck, UserRoundX } from 'lucide-react-native';
import Button from '../../components/common/Button';
import Card from '../../components/common/Card';
import Input from '../../components/common/Input';
import { Text } from '../../components/common/ReferenceDesign';
import colors from '../../theme/colors';

const icons = { done: Check, missing: UserRoundX, waiting: Clock3, you: ShieldCheck };
const captions = { done: 'Approved', missing: 'Not on record', waiting: 'Waiting', you: 'You, last' };
const tones = {
  done: { borderColor: '#15803d', backgroundColor: '#15803d', icon: '#fff' },
  missing: { borderColor: '#b45309', backgroundColor: '#fffbeb', borderStyle: 'dashed', icon: '#b45309' },
  waiting: { borderColor: '#cbd5e1', icon: '#64748b' },
  you: { borderColor: '#0f172a', icon: '#0f172a' },
};

// Shown only when a parent or tutor does not exist, so the warden can cover that step.
export default function StandIn({ standIn, busy, onSubmit }) {
  const [role, setRole] = useState('');
  const [note, setNote] = useState('');
  const close = () => { setRole(''); setNote(''); };
  const items = standIn.roles.find(entry => entry.role === role)?.items.join(', ');
  return <Card style={{ padding: 16, gap: 16 }}>
    <View style={{ gap: 4 }}>
      <Text accessibilityRole="header" style={{ fontSize: 16, fontWeight: '700' }}>The approval chain has a gap</Text>
      <Text style={{ color: colors.mutedText, lineHeight: 20 }}>No {standIn.roles.map(entry => entry.role.toLowerCase()).join(' or ')} is on record, so this request cannot move on its own.</Text>
    </View>
    <View style={{ flexDirection: 'row' }}>
      {standIn.chain.map(step => {
        const state = step.role === 'Warden' && step.state === 'waiting' ? 'you' : step.state;
        const Icon = icons[state];
        const { icon, ...ring } = tones[state];
        return <View key={step.role} accessible accessibilityLabel={step.role + ', ' + captions[state]} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 2, alignItems: 'center', justifyContent: 'center', ...ring }}>
            <Icon size={18} color={icon}/>
          </View>
          <Text style={{ fontSize: 13, fontWeight: '700', textAlign: 'center', marginTop: 4 }}>{step.role}</Text>
          <Text style={{ fontSize: 12, textAlign: 'center', color: state === 'missing' ? '#92400e' : colors.mutedText }}>{captions[state]}</Text>
        </View>;
      })}
    </View>
    {!role ? standIn.roles.map(entry => <Button key={entry.role} permissionScreen="exit-approvals" permissionAction="approve"
      onPress={() => setRole(entry.role)}>{'Stand in for ' + entry.role.toLowerCase()}</Button>) :
      <View style={{ gap: 10 }}>
        <Text style={{ lineHeight: 20 }}>Approving {items} for the {role.toLowerCase()}. Your name and reason are saved in the timeline.</Text>
        <Input accessibilityLabel="Reason for standing in" placeholder="How did you confirm this?" multiline maxLength={1000} value={note} onChangeText={setNote}/>
        <Button permissionScreen="exit-approvals" permissionAction="approve" loading={busy} disabled={!note.trim()}
          onPress={async () => { if (await onSubmit(role, note.trim())) close(); }}>{'Approve for ' + role.toLowerCase()}</Button>
        <Button variant="secondary" disabled={busy} onPress={close}>Cancel</Button>
      </View>}
  </Card>;
}
