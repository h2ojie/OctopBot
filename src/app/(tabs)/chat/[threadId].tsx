import { useLocalSearchParams } from 'expo-router';

import { useAuth } from '@/features/auth';
import { ThreadScreen } from '@/features/ThreadScreen';

export default function ThreadRoute() {
  const { agent, thread, threadId, handoff } = useLocalSearchParams();
  const { sessionGeneration } = useAuth();
  return (
    <ThreadScreen key={JSON.stringify([sessionGeneration, agent, thread, threadId, handoff])} />
  );
}
