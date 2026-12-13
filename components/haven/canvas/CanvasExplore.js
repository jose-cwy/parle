import { useEffect, useMemo, useState } from 'react'
import { Calendar, ChevronDown, ChevronRight, X } from 'lucide-react'
import {
  buildChapters,
  loadThreads,
  messagePreview,
  normalizeThreads,
  saveThreads,
  selectableMessages,
} from '../../../lib/parle/canvasView'

export default function CanvasExplore({
  open,
  onClose,
  messages,
  conversationKey,
  onJump,
  selectedIds,
  onSelectedIdsChange,
}) {
  const [tab, setTab] = useState('chapters')
  const [threads, setThreads] = useState([])
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [expanded, setExpanded] = useState({})
  const chapters = useMemo(() => buildChapters(messages), [messages])
  const choices = useMemo(() => selectableMessages(messages), [messages])
  const byId = useMemo(
    () => Object.fromEntries(choices.map((msg) => [String(msg.id), msg])),
    [choices],
  )
  const displayThreads = useMemo(() => normalizeThreads(threads, messages), [threads, messages])

  useEffect(() => {
    if (!open) return
    setThreads(loadThreads(conversationKey))
  }, [open, conversationKey])

  useEffect(() => {
    if (!creating) onSelectedIdsChange?.([])
  }, [creating, onSelectedIdsChange])

  if (!open) return null

  function persist(next) {
    setThreads(next)
    saveThreads(conversationKey, next)
  }

  function startCreate() {
    setCreating(true)
    setName('')
    setEditingId(null)
    onSelectedIdsChange?.([])
    setTab('threads')
  }

  function cancelCreate() {
    setCreating(false)
    setName('')
    setEditingId(null)
    onSelectedIdsChange?.([])
  }

  function saveThread(event) {
    event.preventDefault()
    const nextName = name.trim()
    const ids = selectedIds || []
    if (!nextName || !ids.length) return
    if (editingId) {
      persist(displayThreads.map((thread) => (thread.id === editingId ? { ...thread, name: nextName, messageIds: ids } : thread)))
    } else {
      persist([...displayThreads, { id: `thread-${Date.now()}`, name: nextName, messageIds: ids }])
    }
    cancelCreate()
  }

  function removeThread(id) {
    persist(displayThreads.filter((thread) => thread.id !== id))
  }

  function removeLink(threadId, messageId) {
    persist(
      displayThreads.map((thread) =>
        thread.id === threadId
          ? { ...thread, messageIds: thread.messageIds.filter((id) => id !== messageId) }
          : thread,
      ),
    )
  }

  function toggleMessage(id) {
    const current = selectedIds || []
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    onSelectedIdsChange?.(next)
  }

  function editThread(thread) {
    setCreating(true)
    setEditingId(thread.id)
    setName(thread.name)
    onSelectedIdsChange?.(thread.messageIds)
    setTab('threads')
  }

  return (
    <aside className="parle-canvas-explore" aria-label="Explore conversation">
      <header className="parle-canvas-explore__header">
        <div>
          <h2>Explore</h2>
          <p>Find and revisit what matters to you.</p>
        </div>
        <button type="button" className="parle-canvas-iconbtn" onClick={onClose} aria-label="Close exploration">
          <X size={16} />
        </button>
      </header>

      <div className="parle-canvas-explore__tabs" role="tablist" aria-label="Explore sections">
        <button type="button" role="tab" aria-selected={tab === 'chapters'} onClick={() => setTab('chapters')}>
          Chapters
        </button>
        <button type="button" role="tab" aria-selected={tab === 'threads'} onClick={() => setTab('threads')}>
          Threads
        </button>
      </div>

      {tab === 'chapters' ? (
        <div className="parle-canvas-explore__list">
          {chapters.length ? (
            chapters.map((chapter) => (
              <button
                key={`${chapter.heading}-${chapter.startIndex}`}
                type="button"
                className="parle-canvas-chapter"
                onClick={() => onJump({ id: chapter.startId, index: chapter.startIndex })}
              >
                <span className="parle-canvas-chapter__icon" aria-hidden>
                  <Calendar size={15} />
                </span>
                <span className="parle-canvas-chapter__body">
                  <strong>{chapter.heading}</strong>
                  <em>
                    {chapter.timeLabel}
                    {chapter.timeLabel ? ' · ' : ''}
                    {chapter.count} {chapter.count === 1 ? 'message' : 'messages'}
                  </em>
                </span>
              </button>
            ))
          ) : (
            <p className="parle-moments__lead">Chapters appear as this conversation grows.</p>
          )}
        </div>
      ) : (
        <div className="parle-canvas-explore__list">
          {creating ? (
            <form className="parle-canvas-thread-form" onSubmit={saveThread}>
              <label>
                Thread name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Work, family, us"
                  maxLength={80}
                />
              </label>
              <p className="parle-canvas-thread-form__count">
                {selectedIds?.length || 0} {(selectedIds?.length || 0) === 1 ? 'message' : 'messages'} selected
              </p>
              <ul className="parle-canvas-thread-form__choices">
                {choices.map((msg) => {
                  const id = String(msg.id)
                  return (
                    <li key={id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={(selectedIds || []).includes(id)}
                          onChange={() => toggleMessage(id)}
                        />
                        <span>
                          <strong>{msg.role === 'user' ? 'You' : 'parlé'}</strong>
                          {messagePreview(msg.text)}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
              <div className="parle-canvas-thread-form__actions">
                <button type="button" onClick={cancelCreate}>
                  Cancel
                </button>
                <button type="submit" disabled={!name.trim() || !(selectedIds || []).length}>
                  {editingId ? 'Save thread' : 'Create thread'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <button type="button" className="parle-canvas-thread-new" onClick={startCreate}>
                + New thread
              </button>
              {displayThreads.length ? (
                displayThreads.map((thread) => {
                  const openCard = Boolean(expanded[thread.id])
                  return (
                    <article key={thread.id} className="parle-canvas-thread">
                      <button
                        type="button"
                        className="parle-canvas-thread__toggle"
                        onClick={() => setExpanded((prev) => ({ ...prev, [thread.id]: !prev[thread.id] }))}
                        aria-expanded={openCard}
                      >
                        {openCard ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        <span>
                          <strong>{thread.name}</strong>
                          <em>
                            {thread.messageIds.length} {thread.messageIds.length === 1 ? 'message' : 'messages'}
                          </em>
                        </span>
                      </button>
                      {openCard ? (
                        <div className="parle-canvas-thread__links">
                          {thread.messageIds.map((id) => (
                            <div key={id} className="parle-canvas-thread__link">
                              <button type="button" onClick={() => onJump({ id, index: choices.findIndex((msg) => String(msg.id) === id) })}>
                                {messagePreview(byId[id]?.text || 'Original message')}
                              </button>
                              <button type="button" onClick={() => removeLink(thread.id, id)}>
                                Unlink
                              </button>
                            </div>
                          ))}
                          <div className="parle-canvas-thread__manage">
                            <button type="button" onClick={() => editThread(thread)}>
                              Rename / edit
                            </button>
                            <button type="button" onClick={() => removeThread(thread.id)}>
                              Delete thread
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </article>
                  )
                })
              ) : (
                <p className="parle-moments__lead">Create a thread to gather related messages without rearranging the conversation.</p>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  )
}
