export default function ParleRouteShell({ message = 'Opening your space…' }) {
  return (
    <div
      className="parle-route-shell"
      data-parle-nav-feedback="true"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <p className="parle-route-shell__brand">parlé</p>
      <p className="parle-route-shell__copy">{message}</p>
    </div>
  )
}
