export async function captureStillFromVideoElement(video, { size = 256, quality = 0.72 } = {}) {
  if (!video || video.readyState < 2) return null
  const vw = video.videoWidth
  const vh = video.videoHeight
  if (!vw || !vh) return null
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const side = Math.min(vw, vh)
  const sx = (vw - side) / 2
  const sy = (vh - side) / 2
  ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size)
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || null), 'image/jpeg', quality)
  })
}

export async function captureStillFromBlob(blob, options) {
  if (!blob || !String(blob.type || '').startsWith('video/')) return null
  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  try {
    await new Promise((resolve, reject) => {
      const fail = () => reject(new Error('thumb_decode'))
      video.addEventListener('loadeddata', resolve, { once: true })
      video.addEventListener('error', fail, { once: true })
    })
    if (video.readyState < 2) {
      await new Promise((resolve) => {
        video.addEventListener('seeked', resolve, { once: true })
        video.currentTime = Math.min(0.12, Math.max(0, (video.duration || 1) * 0.08))
      })
    }
    return captureStillFromVideoElement(video, options)
  } catch {
    return null
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

export async function uploadChapterThumb(chapterId, blob) {
  if (!chapterId || !blob || !blob.size) return false
  const res = await fetch(`/api/chapters/${chapterId}/thumb`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': blob.type || 'image/jpeg' },
    body: blob,
  })
  return res.ok
}
