export default function ReplyGeneratingDots() {
  return (
    <div className="parle-reply-dots" role="status" aria-live="polite" aria-label="Generating a reply">
      <span className="parle-reply-dots__dot" />
      <span className="parle-reply-dots__dot" />
      <span className="parle-reply-dots__dot" />
      <span className="parle-reply-dots__sr">Generating a reply</span>
    </div>
  )
}
