import { Fragment } from "react"

// http(s) URLs; trailing punctuation that usually closes a sentence or a
// parenthesis is left outside the link.
const URL_RE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g

/**
 * Plain text with every http(s) URL turned into a link that opens in a new tab.
 * Keeps line breaks when the parent uses `whitespace-pre-wrap`. No other markup
 * is interpreted, so arbitrary note text can never inject HTML.
 */
export function LinkifiedText({ text }: { text: string }) {
  const parts = text.split(URL_RE)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a
            key={i}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
          >
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  )
}
