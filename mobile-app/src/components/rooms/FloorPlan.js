import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Svg, { G, Polygon, Polyline, Text as SvgText } from 'react-native-svg';
import TouchableOpacity from '../common/Touchable';
import { Text } from '../common/ReferenceDesign';
import colors from '../../theme/colors';
import { CORRIDOR, SPACE_TYPES, floorGeometry, spaceTypeLabel } from '../../../../shared/roomLayout.js';

const PADDING = 20;
const SCALE = 1.2; // Rooms are about 48dp, a comfortable touch target.
const TARGET = 46;
const polygon = points => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const shorten = (text, width) => {
  const length = Math.max(3, Math.floor(width / 7.4));
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
};

const tones = {
  open: { fill: colors.card, stroke: colors.borderStrong, detail: colors.mutedText },
  full: { fill: colors.warningSoft, stroke: colors.warning, detail: colors.warning },
  mine: { fill: colors.successSoft, stroke: colors.success, detail: colors.success },
  unavailable: { fill: colors.surface, stroke: colors.borderStrong, dash: '4 3', text: colors.mutedText },
  facility: { fill: colors.border, stroke: colors.borderStrong },
};

const facility = space => (space.type === 'gap' ? null
  : { text: space.label || SPACE_TYPES.find(type => type.value === space.type)?.short, tone: 'facility', label: space.label || spaceTypeLabel(space.type) });

export function FloorTabs({ floors, value, onChange }) {
  if (floors.length < 2) return null;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
    {floors.map(floor => {
      const selected = floor.id === value;
      return <TouchableOpacity key={floor.id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onChange(floor.id)}
        style={[styles.tab, selected && styles.tabSelected]}>
        <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{floor.name}</Text>
      </TouchableOpacity>;
    })}
  </ScrollView>;
}

// describeRoom(space) returns { text, detail, tone, label, onPress } for a room space.
export default function FloorPlan({ floor, describeRoom }) {
  const geometry = useMemo(() => floorGeometry(floor), [floor]);
  const { bounds } = geometry;
  const view = { x: bounds.x - PADDING, y: bounds.y - PADDING, width: bounds.width + PADDING * 2, height: bounds.height + PADDING * 2 };
  const spaces = geometry.spaces.map(space => ({ space, info: space.type === 'room' ? describeRoom(space) : facility(space) })).filter(item => item.info);

  return <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
    <View style={{ width: view.width * SCALE, height: view.height * SCALE }}>
      <Svg width={view.width * SCALE} height={view.height * SCALE} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {geometry.wings.map(wing => {
          const line = { key: wing.id, points: polygon(wing.points), stroke: colors.border, strokeWidth: CORRIDOR * 2, strokeLinejoin: 'round' };
          const { key, ...props } = line;
          return wing.closed ? <Polygon key={key} {...props} fill={colors.surface} /> : <Polyline key={key} {...props} fill="none" />;
        })}
        {geometry.extras.map(extra => <G key={extra.id}>
          <Polygon points={polygon(extra.corners)} fill={colors.card} stroke={colors.mutedText} strokeWidth={1} />
          <SvgText x={extra.x} y={extra.y + 4.5} fill={colors.text} fontSize={12} fontWeight="500" textAnchor="middle">{shorten(extra.name, extra.w)}</SvgText>
        </G>)}
        {spaces.map(({ space, info }) => {
          const tone = tones[info.tone] || tones.open;
          const [x, y] = space.center;
          const detail = (space.type === 'room' && space.label?.split(' (')[0]) || info.detail;
          return <G key={space.id}>
            <Polygon points={polygon(space.corners)} fill={tone.fill} stroke={tone.stroke} strokeWidth={1} strokeDasharray={tone.dash} strokeLinejoin="round" />
            {info.text ? <SvgText x={x} y={detail ? y - 2 : y + 4.5} fill={tone.text || colors.text} fontSize={info.tone === 'facility' ? 11 : 12} fontWeight="600" textAnchor="middle">{shorten(info.text, space.width)}</SvgText> : null}
            {detail ? <SvgText x={x} y={y + 12} fill={tone.detail} fontSize={11} fontWeight="500" textAnchor="middle">{shorten(detail, space.width)}</SvgText> : null}
          </G>;
        })}
      </Svg>
      {/* SVG shapes are not reachable by TalkBack, so each space also has a real view over it. */}
      {spaces.map(({ space, info }) => {
        const place = { left: (space.center[0] - view.x) * SCALE - TARGET / 2, top: (space.center[1] - view.y) * SCALE - TARGET / 2 };
        return info.onPress
          ? <TouchableOpacity key={space.id} style={[styles.target, place]} accessibilityRole="button" accessibilityLabel={[info.label, space.type === 'room' && space.label].filter(Boolean).join(' · ')} onPress={info.onPress} />
          : <View key={space.id} style={[styles.target, place]} accessible accessibilityLabel={[info.label, space.type === 'room' && space.label].filter(Boolean).join(' · ')} pointerEvents="none" />;
      })}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: 'center' },
  target: { position: 'absolute', width: TARGET, height: TARGET },
  tabs: { gap: 8, paddingVertical: 4 },
  tab: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  tabSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  tabText: { fontSize: 14, color: colors.text },
  tabTextSelected: { fontWeight: '600', color: colors.primary },
});
