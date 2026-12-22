import TouchableOpacity from './Touchable';
import { Text } from "./ReferenceDesign";
import colors from '../../theme/colors';
import React from 'react';
import { View } from 'react-native';
import { User, Bed, Check } from 'lucide-react-native';

const StudentCard = ({ student, onPress, selected }) => {
  const roomInfo = student.tbl_RoomAllotments?.[0]?.HostelRoom;
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: Boolean(selected) }} onPress={onPress} className={`p-4 rounded-xl mb-2 border ${selected ? 'bg-blue-50 border-blue-200' : 'bg-white border-gray-100'}`}>
      <View className="flex-row items-center">
        <View className="bg-blue-100 p-2 rounded-full mr-3">
          <User size={16} color={colors.primary} />
        </View>
        <View className="flex-1">
          <Text className="font-bold text-gray-900">{student.userName || student.name || 'Student'}</Text>
          <Text className="text-gray-500 text-xs">Roll: {student.roll_number || 'Not recorded'}</Text>
        </View>
        {selected && <Check size={20} color={colors.primary} accessible={false} />}
        {roomInfo ? (
          <View className="ml-2">
            <Bed size={16} color={colors.success} />
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  );
};

export default StudentCard;