/**
 * Journal persistence — reads/writes the `diary` table (legacy DB name).
 * Authoritative calendar identity is `entry_date`. `created_at` is audit-only.
 */
const db = require('./db')
const { encrypt, decrypt } = require('./security/encryption')
const { sanitizeJournalContent } = require('./security/sanitize')

const ENTRY_DATE_CHAR = `to_char(entry_date, 'YYYY-MM-DD')`

function formatLocalDateKey(value) {
  const d = new Date(value)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseCalendarDate(value) {
  if (value == null) return null
  if (typeof value === 'string') {
    const m = value.match(/^(\d{4}-\d{2}-\d{2})/)
    if (m) return m[1]
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`
  }
  return formatLocalDateKey(value)
}

/** @type {boolean | null} */
let entryDateColumn = null

async function hasEntryDateColumn() {
  if (entryDateColumn !== null) return entryDateColumn
  try {
    const r = await db.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'diary' AND column_name = 'entry_date'
       LIMIT 1`,
    )
    entryDateColumn = r.rows.length > 0
  } catch {
    entryDateColumn = false
  }
  return entryDateColumn
}

function serializeJournalRow(row) {
  if (!row) return row
  const out = {
    id: row.id,
    content: decrypt(row.content),
    created_at: row.created_at,
    entry_date: row.entry_date != null ? parseCalendarDate(row.entry_date) : null,
  }
  if (row.user_id != null) out.user_id = row.user_id
  return out
}

async function listJournalEntries(userId) {
  if (await hasEntryDateColumn()) {
    const r = await db.query(
      `SELECT id, content, ${ENTRY_DATE_CHAR} AS entry_date, created_at
       FROM diary WHERE user_id = $1
       ORDER BY entry_date DESC NULLS LAST, created_at DESC`,
      [userId],
    )
    return r.rows.map(serializeJournalRow)
  }
  const r = await db.query(
    'SELECT id, content, created_at FROM diary WHERE user_id = $1 ORDER BY created_at DESC',
    [userId],
  )
  return r.rows.map((row) => serializeJournalRow({ ...row, entry_date: null }))
}

async function findEntryForDate(userId, dateKey) {
  if (!dateKey) return null
  if (await hasEntryDateColumn()) {
    const r = await db.query(
      `SELECT id FROM diary
       WHERE user_id = $1 AND entry_date = $2::date
       LIMIT 1`,
      [userId, dateKey],
    )
    return r.rows[0] ? { id: r.rows[0].id } : null
  }
  const r = await db.query(
    'SELECT id, created_at FROM diary WHERE user_id = $1 ORDER BY created_at DESC',
    [userId],
  )
  return r.rows.find((row) => formatLocalDateKey(row.created_at) === dateKey) || null
}

async function createJournalEntry(userId, content, dateKey) {
  const now = new Date()
  const trimmed = sanitizeJournalContent(content)
  if (!trimmed) throw new Error('EMPTY_JOURNAL')
  const stored = encrypt(trimmed)
  if (await hasEntryDateColumn()) {
    const r = await db.query(
      `INSERT INTO diary (user_id, content, entry_date, created_at)
       VALUES ($1, $2, $3::date, $4)
       ON CONFLICT (user_id, entry_date) DO UPDATE
       SET content = EXCLUDED.content
       RETURNING id, content, ${ENTRY_DATE_CHAR} AS entry_date, created_at`,
      [userId, stored, dateKey, now],
    )
    return serializeJournalRow(r.rows[0])
  }
  const r = await db.query(
    `INSERT INTO diary (user_id, content, created_at)
     VALUES ($1, $2, $3)
     RETURNING id, content, created_at`,
    [userId, stored, now],
  )
  return serializeJournalRow({ ...r.rows[0], entry_date: dateKey })
}

async function getJournalEntryById(id) {
  if (await hasEntryDateColumn()) {
    const r = await db.query(
      `SELECT id, user_id, content, ${ENTRY_DATE_CHAR} AS entry_date, created_at
       FROM diary WHERE id = $1`,
      [id],
    )
    return serializeJournalRow(r.rows[0]) || null
  }
  const r = await db.query(
    'SELECT id, user_id, content, created_at FROM diary WHERE id = $1',
    [id],
  )
  const row = r.rows[0]
  if (!row) return null
  return serializeJournalRow({ ...row, entry_date: null })
}

async function updateJournalEntry(id, userId, content) {
  const trimmed = sanitizeJournalContent(content)
  if (!trimmed) throw new Error('EMPTY_JOURNAL')
  const stored = encrypt(trimmed)
  if (await hasEntryDateColumn()) {
    const r = await db.query(
      `UPDATE diary SET content = $1 WHERE id = $2 AND user_id = $3
       RETURNING id, content, ${ENTRY_DATE_CHAR} AS entry_date, created_at`,
      [stored, id, userId],
    )
    return serializeJournalRow(r.rows[0])
  }
  const r = await db.query(
    'UPDATE diary SET content = $1 WHERE id = $2 AND user_id = $3 RETURNING id, content, created_at',
    [stored, id, userId],
  )
  return serializeJournalRow({ ...r.rows[0], entry_date: null })
}

async function deleteJournalEntry(id, userId) {
  const result = await db.query('DELETE FROM diary WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId])
  return Boolean(result.rows[0])
}

module.exports = {
  hasEntryDateColumn,
  listJournalEntries,
  findEntryForDate,
  createJournalEntry,
  getJournalEntryById,
  updateJournalEntry,
  deleteJournalEntry,
  parseCalendarDate,
}
