import { ExternalLink } from "lucide-react"
import { Tag } from "@/components/ui/tag"
import { openInOs } from "@/lib/open-in-os"
import { ddmm, obsidianDocUrl, type BpSummary } from "@/hooks/useProjectOverview"

/** Block 1 — verdict: headline, one-liner, recommendation, status, version, links. */
export function VerdictBar({
  bp,
  vaultDir,
  modelPath,
  modelExists,
}: {
  bp: BpSummary
  vaultDir?: string | null
  modelPath?: string | null
  modelExists?: boolean
}) {
  const v = bp.verdict
  if (!v) return null
  const reviewed = bp.status === "reviewed"
  return (
    <section aria-label="verdict" className="space-y-3">
      {v.headline && <p className="text-base font-semibold leading-snug text-text">{v.headline}</p>}
      {v.one_liner && <p className="text-sm text-text-secondary">{v.one_liner}</p>}
      {v.recommendation && (
        <div className="rounded-md border border-border bg-bg px-3 py-2 text-sm text-text">
          <span className="label mr-2">recommendation</span>
          {v.recommendation}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-text-secondary">
        <Tag variant={reviewed ? "success" : "warning"}>{bp.status ?? "draft"}</Tag>
        {bp.model_version && <span>model v{bp.model_version}</span>}
        {bp.updated && <span>updated {ddmm(bp.updated)}</span>}
        {modelPath && (
          <button
            type="button"
            onClick={() => openInOs(modelPath)}
            title={modelExists ? modelPath : "model file not found"}
            className="inline-flex items-center gap-1 text-info hover:underline"
          >
            <ExternalLink className="h-3 w-3" /> Open model
          </button>
        )}
        {bp.audit_doc && vaultDir && (
          <a href={obsidianDocUrl(vaultDir, bp.audit_doc)} title={bp.audit_doc} className="inline-flex items-center gap-1 text-info hover:underline">
            <ExternalLink className="h-3 w-3" /> Audit note
          </a>
        )}
      </div>
    </section>
  )
}
