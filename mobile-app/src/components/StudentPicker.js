import { Text } from "./common/ReferenceDesign";
import React from 'react';
import { View } from 'react-native';
import { Picker } from './common/Picker';

const StudentPicker = ({ students, selectedStudent, onChange }) => (
  <View>
    <Text>Select Student</Text>
    <Picker accessibilityLabel="Student" selectedValue={selectedStudent} onValueChange={onChange}>
      <Picker.Item label="Choose student" value={null} />
      {students.map(s => <Picker.Item key={s.id} label={[s.userName || s.name || 'Student', s.roll_number || s.registerNumber || s.id].join(' · ')} value={s.id} />)}
    </Picker>
  </View>
);

export default StudentPicker;
