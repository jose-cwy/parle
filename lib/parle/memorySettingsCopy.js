function memoryContractCopy({ memoryEnabled, personalisationEnabled } = {}) {
  const {
    relationshipLearningPaused,
    lastSessionSummaryInjectEnabled,
    lastSessionSummaryGenerateEnabled,
  } = require('./relationshipLearning')
  const memory = Boolean(memoryEnabled)
  const personalisation = Boolean(personalisationEnabled)
  const paused =
    relationshipLearningPaused() &&
    ' Relationship learning from chats is paused in this development build. Existing people and pattern notes stay until you remove them; they are not used in new replies and are not being added automatically. That pause is not a deletion.'
  const summaryPaused =
    (!lastSessionSummaryInjectEnabled() || !lastSessionSummaryGenerateEnabled()) &&
    ' Automatic last-session notes are paused in this development build: parlé will not write a new note from this chat and will not use a stored note in new replies. Existing notes stay encrypted until you clear them. That pause is not a deletion.'
  if (memory && personalisation) {
    return `parlé may keep a last-session note and learn people or situation details you said, plus how you write. Encrypted on your account. Turning a setting off pauses that kind of new learning; it does not delete what is already stored.${paused || ''}${summaryPaused || ''}`
  }
  if (memory && !personalisation) {
    return `parlé may keep a last-session note from this account’s chats. It will not extract people or situation facts, and it will not use a living profile for replies. Turning memory off pauses new notes; existing notes stay until you clear them.${summaryPaused || ''}`
  }
  if (!memory && personalisation) {
    return 'parlé will not remember earlier chats or extract people from what you said. It may still quietly update how long or how direct replies feel, from writing patterns, not from relationship details.'
  }
  return 'parlé will not keep a last-session note, extract people, or personalise reply style. This conversation is used only while it is open.'
}

function memoryKindsCopy() {
  return 'Your chat list is separate from remembered notes. Removing a last-session note or a learned fact does not delete the conversation. Deleting a conversation does not remove learned notes. Turning memory off pauses new remembering; it does not erase what is already stored.'
}

module.exports = { memoryContractCopy, memoryKindsCopy }
