import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import {
  clearAuthCache,
  fetchAuthUser,
  getCachedAuthUser,
} from '../lib/authSession'
import { useTopProgress } from '../lib/hooks/useTopProgress'
import { hasPreferredName } from '../lib/user'
import ParleRouteShell from './ParleRouteShell'

export function clearVerifiedAuthCache() {
  clearAuthCache()
}

function canAccessApp(user) {
  return Boolean(user && hasPreferredName(user))
}

export default function RequireAuth({ children, enabled = true }) {
  const [ready, setReady] = useState(false)
  const verifiedIdRef = useRef(null)
  const router = useRouter()

  useEffect(() => {
    if (!enabled) {
      setReady(true)
      return undefined
    }

    let active = true

    async function verify() {
      const cached = getCachedAuthUser()
      const sameVerifiedUser = Boolean(
        verifiedIdRef.current && cached && cached.id === verifiedIdRef.current && canAccessApp(cached),
      )
      if (sameVerifiedUser) {
        setReady(true)
      } else if (!verifiedIdRef.current) {
        setReady(false)
      }

      const user = await fetchAuthUser({ force: true })
      if (!active) return

      if (!user) {
        verifiedIdRef.current = null
        setReady(false)
        router.replace(`/login?next=${encodeURIComponent(router.asPath)}`)
        return
      }
      if (user.mustVerify) {
        verifiedIdRef.current = null
        setReady(false)
        router.replace(user.legacyUnverified ? '/verify-email/required' : '/verify-email/pending')
        return
      }
      if (!hasPreferredName(user)) {
        verifiedIdRef.current = null
        setReady(false)
        router.replace('/welcome')
        return
      }
      if (verifiedIdRef.current && verifiedIdRef.current !== user.id) {
        verifiedIdRef.current = user.id
        setReady(false)
        queueMicrotask(() => {
          if (active) setReady(true)
        })
        return
      }
      verifiedIdRef.current = user.id
      setReady(true)
    }

    verify()
    return () => {
      active = false
    }
  }, [enabled, router.asPath, router])

  useTopProgress(enabled && !ready)

  if (!enabled) return children
  if (!ready) return <ParleRouteShell />
  return children
}
