import { useEffect } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import { fetchAuthUser } from '../lib/authSession'
import { hasPreferredName } from '../lib/user'
import ParlerLandingPage from '../components/landing/ParlerLandingPage'

export default function Home() {
  const router = useRouter()
  const signupDeclined = router.query.signup === 'declined'

  useEffect(() => {
    let active = true

    fetchAuthUser({ force: true })
      .then((user) => {
        if (!active) return
        if (user) {
          router.replace(hasPreferredName(user) ? '/dashboard' : '/welcome')
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [router])

  return (
    <>
      <Head>
        <title>parlé — A private space to talk things through</title>
        <meta
          name="description"
          content="Parlé is a private place to talk through relationships, difficult emotions, and personal uncertainty. Chat, Chapters, Quotes, and Moments — not therapy, and not anonymous by default."
        />
        <meta property="og:title" content="parlé — A private space to talk things through" />
        <meta property="og:description" content="Comfort first. Advice when you're ready." />
      </Head>
      <ParlerLandingPage signupDeclined={signupDeclined} />
    </>
  )
}
