function emailLocalPart(email) {
  const value = String(email || '').trim()
  if (!value || !value.includes('@')) return ''
  return value.slice(0, value.indexOf('@')).trim()
}

function looksLikeEmailLocalPart(name, email) {
  const preferred = String(name || '').trim()
  const local = emailLocalPart(email)
  if (!preferred || !local) return false
  return preferred.toLowerCase() === local.toLowerCase()
}

function nameWasChosenInSettings(user) {
  return String(user?.preferred_name_source || '').toLowerCase() === 'settings'
}

function chosenDisplayName(user) {
  const preferred = String(user?.preferred_name || '').trim()
  if (!preferred) return null
  if (looksLikeEmailLocalPart(preferred, user?.email) && !nameWasChosenInSettings(user)) {
    return null
  }
  return preferred
}

function greetingDisplayName(user) {
  const chosen = chosenDisplayName(user)
  if (!chosen) return null
  return chosen
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

function accountLabel(user, { guest = 'Guest', fallback = 'You' } = {}) {
  if (!user) return guest
  return greetingDisplayName(user) || fallback
}

function accountInitial(user) {
  const label = greetingDisplayName(user)
  if (label) return label.charAt(0).toUpperCase()
  const email = String(user?.email || '').trim()
  if (email) return email.charAt(0).toUpperCase()
  return '?'
}

module.exports = {
  emailLocalPart,
  looksLikeEmailLocalPart,
  nameWasChosenInSettings,
  chosenDisplayName,
  greetingDisplayName,
  accountLabel,
  accountInitial,
}
