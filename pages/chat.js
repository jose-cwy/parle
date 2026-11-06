import { useEffect, useState } from 'react'
import HavenChat from '../components/haven/HavenChat'
import HavenChatV2 from '../components/haven/HavenChatV2'

export default function Chat() {
  const [ready, setReady] = useState(false)
  const [ui, setUi] = useState(false)

  useEffect(() => {
    let active = true
    const readStatus = () => {
      fetch('/api/chat/v2-status')
        .then((res) => (res.ok ? res.json() : {}))
        .then((data) => {
          if (!active) return
          setUi(data?.ui === true)
          setReady(true)
        })
        .catch(() => {
          if (!active) return
          setUi(false)
          setReady(true)
        })
    }
    readStatus()
    const timer = setInterval(readStatus, 8000)
    const onFocus = () => readStatus()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [])

  if (!ready) {
    return <div className="parle-chat-layout" aria-busy="true" />
  }
  return ui ? <HavenChatV2 /> : <HavenChat />
}
