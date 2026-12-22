import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (rel) => readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');

test('N01 MobileTabBar restores overflow tab scroll position after keyboard hides and exposes selected role', () => {
  const src = read('components/common/MobileTabBar.js');
  assert.match(src, /scroll\.current\?\.scrollTo\(\{ x: Math\.max\(0, x - 16\)/);
  assert.match(src, /\[activeKey, fixedTabs, keyboardShown, width\]/);
  assert.match(src, /accessibilityRole="tab"/);
  assert.match(src, /accessibilityState=\{\{ selected: focused \}\}/);
});

test('N02 AppHeader marks title as header and maintains 48dp touch controls', () => {
  const src = read('components/common/AppHeader.js');
  assert.match(src, /accessibilityRole="header"/);
  assert.match(src, /width: 48, height: 48/);
});

test('N03 QuickActionsRow suppresses empty heading and wraps tiles', () => {
  const src = read('components/common/QuickActionsRow.js');
  assert.match(src, /if \(!ordered\.length\) return null;/);
  assert.match(src, /flexWrap:\s*'wrap'/);
});

test('N04 StudentCard guards missing identity fields and exposes selected state', () => {
  const src = read('components/common/StudentCard.js');
  assert.match(src, /accessibilityState=\{\{ selected: Boolean\(selected\) \}\}/);
  assert.match(src, /student\.roll_number \|\| 'Not recorded'/);
  assert.match(src, /student\.userName \|\| student\.name \|\| 'Student'/);
});

test('N06 RequestDetails guards missing dates and prevents duplicate field keys', () => {
  const src = read('components/common/RequestDetails.js');
  assert.match(src, /: 'Not recorded'/);
  assert.match(src, /key=\{`\$\{field\.label\}-\$\{index\}`\}/);
});

test('N07 ReviewSheet delegates Android keyboard resize and blocks close while busy', () => {
  const src = read('components/common/ReviewSheet.js');
  assert.match(src, /Platform\.OS === 'ios' \? 'padding' : undefined/);
  assert.match(src, /const close = \(\) => \{ if \(!busy\) onClose\(\); \};/);
  assert.match(src, /onRequestClose=\{close\}/);
});

test('N08 DecisionBar surfaces exactly one alert error for direct and sheet paths', () => {
  const src = read('components/common/DecisionBar.js');
  assert.match(src, /\{!action && !!error && <Text accessibilityRole="alert"/);
  assert.match(src, /\{!!error&&<Text accessibilityRole="alert"/);
});

test('N11 DatePickerModal remounts picker cleanly when opened and omits Android wrapper Modal', () => {
  const src = read('components/common/DatePickerModal.js');
  assert.match(src, /if \(!visible\) return null;/);
  assert.match(src, /if \(Platform\.OS === 'android'\) \{\s*return <DateTimePicker/);
});

test('N12 Input ships visible borderStrong boundary, 48dp minHeight, and readOnly style', () => {
  const src = read('components/common/Input.js');
  assert.match(src, /borderWidth: 1, borderColor: colors\.borderStrong/);
  assert.match(src, /minHeight: 48/);
  assert.match(src, /props\.editable === false && styles\.readOnly/);
});

test('N14 StatusPill announces consistent status label across compact and full variants with neutral fallback', () => {
  const src = read('components/common/StatusPill.js');
  const matches = src.match(/accessibilityLabel=\{'Status: '\+statusLabel\(domain,status\)\}/g) || [];
  assert.equal(matches.length, 2);
  assert.match(src, /const color=colors\[tone\]\|\|colors\.mutedText;/);
  assert.match(src, /const fill=colors\[tone\+'Soft'\]\|\|colors\.surface;/);
});

test('N15 AppNotice uses non-blocking box-none overlay and polite alert semantics', () => {
  const src = read('components/common/AppNotice.js');
  assert.match(src, /pointerEvents="box-none"/);
  assert.match(src, /accessibilityRole="alert"/);
  assert.match(src, /accessibilityLiveRegion="polite"/);
});

test('N17 LoadingOverlay handles Android back via onRequestClose and announces progressbar role', () => {
  const src = read('components/common/LoadingOverlay.js');
  assert.match(src, /onRequestClose=\{\(\) => onCancel\?\.\(\)\}/);
  assert.match(src, /accessibilityRole="progressbar"/);
});

test('N18 Card preserves base padding for margin classes and clears shadow in flat/reference mode', () => {
  const src = read('components/common/Card.js');
  assert.match(src, /\/\^p\[xytblrse\]\?-\//);
  assert.match(src, /reference:\s*\{[^}]*boxShadow:\s*'none'[^}]*shadowOpacity:\s*0[^}]*elevation:\s*0/);
});

