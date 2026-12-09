import { Clock, MessageSquare, UserRound, Users } from 'lucide-react-native';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { useDrawerTap } from '@/components/useDrawerTap';
import { UnreadDot } from '@/components/UnreadBadge';
import { useI18n } from '@/i18n/I18nProvider';
import { continuousCorners, layout, radius, typeScale, useTokens } from '@/theme';

const modules = [
  ['chat', MessageSquare],
  ['experts', Users],
  ['automation', Clock],
  ['me', UserRound],
] as const;
export type DrawerModule = (typeof modules)[number][0];

export function DrawerModules({
  active,
  unread,
  onNavigate,
}: {
  active: string;
  unread: boolean;
  onNavigate: (module: DrawerModule) => void;
}) {
  return (
    <View style={styles.grid}>
      {modules.map(module => (
        <ModuleButton
          key={module[0]}
          module={module}
          selected={active === module[0]}
          unread={module[0] === 'chat' && unread}
          onNavigate={onNavigate}
        />
      ))}
    </View>
  );
}

function ModuleButton({
  module: [name, Icon],
  selected,
  unread,
  onNavigate,
}: {
  module: (typeof modules)[number];
  selected: boolean;
  unread: boolean;
  onNavigate: (module: DrawerModule) => void;
}) {
  const t = useTokens();
  const { t: strings } = useI18n();
  const { fontScale } = useWindowDimensions();
  const tap = useDrawerTap(() => onNavigate(name));
  const label = strings.tabs[name];
  const color = selected ? t.accent : t.textBody;
  return (
    <PressableScale
      {...tap}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={unread ? strings.a11y.unreadTab(label) : label}
      testID={`tab-${name}`}
      style={[
        styles.item,
        {
          width: fontScale >= 1.5 ? '100%' : '50%',
          backgroundColor: selected ? t.accentSoft : t.bg,
        },
      ]}
    >
      <Icon size={19} color={color} />
      <Text style={[styles.label, { color, fontWeight: selected ? '700' : '500' }]}>{label}</Text>
      {unread ? <UnreadDot /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 12, marginBottom: 8 },
  item: {
    minHeight: layout.hitTarget,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
    borderRadius: radius.card,
    ...continuousCorners,
  },
  label: { ...typeScale.subheadline, flexShrink: 1 },
});
