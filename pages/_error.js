function ErrorPage({ statusCode }) {
  const code = Number(statusCode) || 500
  return (
    <main
      style={{
        minHeight: '100vh',
        margin: 0,
        padding: '2.5rem 1.25rem',
        background: '#231821',
        color: '#f7f3fb',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <p
        style={{
          margin: '0 0 0.4rem',
          fontSize: 11,
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
          color: '#c9bdd8',
        }}
      >
        Unavailable
      </p>
      <p style={{ margin: '0 0 1.2rem', fontSize: 15, lineHeight: 1.5 }}>
        {code === 404 ? 'That page is not here.' : 'This page could not be loaded.'}
      </p>
      <p>
        <a href="/chat" style={{ color: '#e8d7f2' }}>Back to chat</a>
      </p>
    </main>
  )
}

ErrorPage.getInitialProps = ({ res, err }) => ({
  statusCode: res?.statusCode || err?.statusCode || 404,
})

export default ErrorPage
