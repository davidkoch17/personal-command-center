import { useEffect, useState } from "react"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"

/** An image from `3 - Knowledge/` that opens large on click (Esc or click closes). */
export function ZoomImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [open])
  if (failed) return <p className="text-xs text-warning">could not load image: {alt}</p>
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("block w-full overflow-hidden rounded-sm border border-border bg-white", className)}
        title="click to enlarge"
      >
        <img src={src} alt={alt} className="h-auto w-full" onError={() => setFailed(true)} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={alt}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-8"
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            className="absolute right-4 top-4 rounded-full bg-bg-panel p-1.5 text-text"
            onClick={() => setOpen(false)}
            aria-label="close"
          >
            <X className="h-4 w-4" />
          </button>
          <img src={src} alt={alt} className="max-h-full max-w-full rounded bg-white" />
        </div>
      )}
    </>
  )
}
