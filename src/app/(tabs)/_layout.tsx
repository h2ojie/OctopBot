import { Tabs } from 'expo-router';

// Preserve each module's navigation stack and deep links. The drawer owns
// their visible controls. Hardware back from another module returns to chat.
export const unstable_settings = { anchor: 'chat' };

export default function ModuleLayout() {
  return (
    <Tabs backBehavior="initialRoute" tabBar={() => null} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="chat" />
      <Tabs.Screen name="experts" />
      <Tabs.Screen name="automation" />
      <Tabs.Screen name="me" />
    </Tabs>
  );
}
