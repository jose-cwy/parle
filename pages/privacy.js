import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import Head from 'next/head'
import { privacyNoticeSections, PRIVACY_NOTICE_INTRO } from '../data/privacyContent'
import ParleLogo from '../components/brand/ParleLogo'

function PrivacyReadingProgress({ progress }) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted) return null

  const percent = Math.round(progress * 100)

  return createPortal(
    <div
      className="pss-terms-page__progress-rail"
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Reading progress"
    >
      <div
        className="pss-terms-page__progress-bar"
        style={{ width: `${percent}%` }}
      />
    </div>,
    document.body,
  )
}

export default function PrivacyPage() {
  const [scrollProgress, setScrollProgress] = useState(0)

  useEffect(() => {
    document.documentElement.classList.add('html--terms-page')
    document.body.classList.add('body--terms-page')

    function syncNavHeight() {
      const header =
        document.querySelector('.pss-nav') || document.querySelector('.marketing-header')
      const height = header?.getBoundingClientRect().height
      if (height && height > 0) {
        const px = `${Math.ceil(height)}px`
        document.documentElement.style.setProperty('--pss-nav-height', px)
        document.documentElement.style.setProperty('--hs-navbar-height', px)
      }
    }

    function updateScrollState() {
      const doc = document.documentElement
      const maxScroll = doc.scrollHeight - window.innerHeight
      setScrollProgress(maxScroll <= 0 ? 1 : Math.min(1, window.scrollY / maxScroll))
    }

    function onResize() {
      syncNavHeight()
      updateScrollState()
    }

    syncNavHeight()
    updateScrollState()
    window.addEventListener('scroll', updateScrollState, { passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      document.documentElement.classList.remove('html--terms-page')
      document.body.classList.remove('body--terms-page')
      window.removeEventListener('scroll', updateScrollState)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  return (
    <>
      <Head>
        <title>Privacy — parlé</title>
        <meta
          name="description"
          content="How parlé handles guest chats, signed-in data, AI processing, recordings, and deletion."
        />
      </Head>

      <PrivacyReadingProgress progress={scrollProgress} />

      <main className="pss-terms-page">
        <header className="pss-terms-page__hero">
          <div className="pss-terms-page__inner">
            <p className="pss-terms-page__eyebrow">Privacy</p>
            <h1 className="pss-terms-page__title">{PRIVACY_NOTICE_INTRO.title}</h1>
            <p className="pss-terms-page__subtitle">{PRIVACY_NOTICE_INTRO.subtitle}</p>
            <p className="pss-terms-page__meta">
              {privacyNoticeSections.length} sections
            </p>
          </div>
        </header>

        <div className="pss-terms-page__document">
          <div className="pss-terms-page__inner">
            <ol className="pss-terms-page__sections">
              {privacyNoticeSections.map((section, index) => (
                <li key={section.id} id={section.id} className="pss-terms-page__section">
                  <div className="pss-terms-page__section-index">
                    {String(index + 1).padStart(2, '0')}
                  </div>
                  <div className="pss-terms-page__section-content">
                    <h2>{section.title}</h2>
                    <div className="pss-terms-page__prose">
                      {section.body.map((paragraph, paragraphIndex) => (
                        <p key={paragraphIndex}>{paragraph}</p>
                      ))}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <footer className="pss-terms-page__site-footer">
          <span className="pss-terms-page__site-mark">
            <ParleLogo variant="inline" size="md" />
          </span>
          <span aria-hidden="true">·</span>
          <span>A quiet space, always open.</span>
          <span aria-hidden="true">·</span>
          <Link href="/">Home</Link>
          <span aria-hidden="true">·</span>
          <Link href="/terms">Terms</Link>
          <span aria-hidden="true">·</span>
          <Link href="/contact">Contact</Link>
        </footer>
      </main>
    </>
  )
}
