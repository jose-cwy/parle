import { useEffect, useState } from 'react'
import HavenChatV2 from '../components/haven/HavenChatV2'

export default function Chat() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let active = true
    fetch('/api/chat/v2-status')
      .then((res) => (res.ok ? res.json() : {}))
      .catch(() => ({}))
      .finally(() => {
        if (active) setReady(true)
      })
    return () => {
      active = false
    }
  }, [])

  if (!ready) {
    return <div className="parle-chat-layout parle-chat-layout--canvas" aria-busy="true" />
  }
  // Canvas is the only conversation UI. Authenticated writes stay gated by
  // PARLE_V2_WRITES + parle_v2_rollout; this page does not fall back to HavenChat.
  return <HavenChatV2 />
}
