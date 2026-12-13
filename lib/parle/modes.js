const SELECTABLE_MODES = [
  {
    id: 'cross',
    label: 'Cross-Mode',
    style: 'cross',
    mood: null,
  },
  {
    id: 'emotional',
    label: 'Emotional Support',
    style: 'emotional',
    mood: null,
  },
  {
    id: 'logical',
    label: 'Logical Advice',
    style: 'logical',
    mood: null,
  },
  {
    id: 'vent',
    label: 'Just Vent',
    style: 'vent',
    mood: 'vent',
  },
]

const HISTORICAL_MODES = [
  {
    id: 'stop_contact',
    label: 'Stop me from reaching out',
    style: 'stop_contact',
    mood: 'text',
  },
  {
    id: 'talk',
    label: "Let's just talk",
    style: 'talk',
    mood: null,
  },
]

const MODES = SELECTABLE_MODES
const DEFAULT_MODE = SELECTABLE_MODES[0]
const SELECTABLE_MODE_IDS = SELECTABLE_MODES.map((mode) => mode.id)

const LEGACY_MODE_ID_ALIASES = {
  listen: 'emotional',
  comfort: 'emotional',
  honest: 'logical',
  understand: 'logical',
  dont_text: 'stop_contact',
}

const RETIRED_TO_SELECTABLE = {
  stop_contact: 'logical',
  talk: 'cross',
}

const MODE_SWITCH_ACK = {
  cross: "got it — i'll read the room.",
  emotional: "okay, i'm here with you.",
  logical: "okay, i'll be straight with you.",
  vent: 'got it. let it out.',
  stop_contact: null,
  talk: "sure — let's just talk.",
}

const MODE_COLORS = {
  cross: '#8e44ad',
  emotional: '#27ae60',
  logical: '#2980b9',
  vent: '#f1c40f',
  stop_contact: '#c0392b',
  talk: '#63789b',
}

const STOP_CONTACT_OPENING =
  'Good call coming here first. What were you going to say to them?'

function resolveHistoricalModeId(id) {
  const raw = String(id || '').trim()
  if (!raw) return 'cross'
  return LEGACY_MODE_ID_ALIASES[raw] || raw
}

function isSelectableModeId(id) {
  return SELECTABLE_MODE_IDS.includes(resolveHistoricalModeId(id))
}

function resolveSelectableModeId(id) {
  const historical = resolveHistoricalModeId(id)
  if (RETIRED_TO_SELECTABLE[historical]) return RETIRED_TO_SELECTABLE[historical]
  if (SELECTABLE_MODE_IDS.includes(historical)) return historical
  return DEFAULT_MODE.id
}

function sanitizeRequestedModeId(id) {
  return resolveSelectableModeId(id)
}

function resolveModeId(id) {
  return resolveHistoricalModeId(id)
}

function findModeRecord(id) {
  const historical = resolveHistoricalModeId(id)
  return (
    SELECTABLE_MODES.find((mode) => mode.id === historical) ||
    HISTORICAL_MODES.find((mode) => mode.id === historical) ||
    null
  )
}

function getModeById(id) {
  return findModeRecord(id) || DEFAULT_MODE
}

function getSelectableModeById(id) {
  const selectableId = resolveSelectableModeId(id)
  return SELECTABLE_MODES.find((mode) => mode.id === selectableId) || DEFAULT_MODE
}

function getModeLabel(id) {
  return getModeById(id).label
}

const MODE_SHORT_LABELS = {
  cross: 'Cross-Mode',
  emotional: 'Emotional Support',
  logical: 'Logical Advice',
  vent: 'Just Vent',
  stop_contact: 'Stop reaching out',
  talk: 'Talk',
}

const MODE_PANEL_BLURBS = {
  cross: 'Adapts to comfort, listening, or advice',
  emotional: 'Warm, comforting, and understanding',
  logical: 'Clear analysis and practical next steps',
  vent: 'Short, matching energy — no fixing',
  stop_contact: 'Pause before acting',
  talk: 'A natural conversation',
}

function getModeShortLabel(id) {
  const historical = resolveHistoricalModeId(id)
  return MODE_SHORT_LABELS[historical] || getModeById(id).label
}

function getModePanelBlurb(id) {
  const historical = resolveHistoricalModeId(id)
  return MODE_PANEL_BLURBS[historical] || ''
}

const ENTRY_CHIP_ORDER = SELECTABLE_MODE_IDS.slice()
const MODE_PILL_ORDER = ENTRY_CHIP_ORDER

function getEntryChipLabel(id) {
  return getModeById(id).label
}

function getEntryModes() {
  return SELECTABLE_MODES.slice()
}

function getModePillClasses(id, { selected = false, compact = false, filled = false } = {}) {
  const resolved = resolveHistoricalModeId(id)
  const classes = ['parle-mode-pill', `parle-mode-pill--${resolved}`]
  if (compact) classes.push('parle-mode-pill--compact')
  if (filled) classes.push('parle-mode-pill--filled')
  if (selected) classes.push('parle-mode-pill--selected')
  return classes.join(' ')
}

function getModeColor(id) {
  const resolved = resolveHistoricalModeId(id)
  return MODE_COLORS[resolved] || MODE_COLORS.cross
}

function getAssistantBubbleClass(modeId) {
  const resolved = resolveHistoricalModeId(modeId || 'cross')
  return `parle-chat-msg__bubble--${resolved}`
}

module.exports = {
  MODES,
  SELECTABLE_MODES,
  HISTORICAL_MODES,
  SELECTABLE_MODE_IDS,
  DEFAULT_MODE,
  LEGACY_MODE_ID_ALIASES,
  RETIRED_TO_SELECTABLE,
  MODE_SWITCH_ACK,
  MODE_COLORS,
  MODE_SHORT_LABELS,
  MODE_PANEL_BLURBS,
  ENTRY_CHIP_ORDER,
  MODE_PILL_ORDER,
  STOP_CONTACT_OPENING,
  /** @deprecated use STOP_CONTACT_OPENING */
  DONT_TEXT_OPENING: STOP_CONTACT_OPENING,
  resolveModeId,
  resolveHistoricalModeId,
  resolveSelectableModeId,
  sanitizeRequestedModeId,
  isSelectableModeId,
  getModeById,
  getSelectableModeById,
  getModeLabel,
  getModeShortLabel,
  getModePanelBlurb,
  getEntryChipLabel,
  getEntryModes,
  getModePillClasses,
  getModeColor,
  getAssistantBubbleClass,
}
