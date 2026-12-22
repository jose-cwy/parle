import HavenChatV2 from '../components/haven/HavenChatV2'

export default function Chat() {
  // Canvas is the only conversation UI. Authenticated writes stay gated by
  // PARLE_V2_WRITES + parle_v2_rollout; this page does not fall back to HavenChat.
  // HavenChatV2 already reads /api/chat/v2-status; waiting here only delayed first paint.
  return <HavenChatV2 />
}
