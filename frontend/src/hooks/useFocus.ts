import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, ApiError } from "@/lib/api"
import { toast } from "@/lib/toast-store"

/** One stored link: `to` = dashboard route (`/...`) or a file in `2 - Life Plan`. */
export interface FocusLink {
  label: string
  to: string
}

/** A link as shown (derived by the API, never stored). */
export interface ResolvedFocusLink extends FocusLink {
  kind: "route" | "file"
  /** Vault-relative path for a file link (opened in the OS). */
  open_path: string | null
  /** Added from `links_auto_group`. */
  auto?: boolean
}

/** Focus statements on top of /today (`focus.json` next to the life-plan pages). */
export interface FocusItem {
  id?: string
  title: string
  statement: string
  /** Legacy single link (fallback when `links` is missing). */
  link_label: string
  link: string
  links?: FocusLink[]
  /** Append one link per project with this `group` in its `_overview.md`. */
  links_auto_group?: string | null
  /** Vault-relative path of `link` (derived by the API, never stored). */
  open_path?: string | null
  /** `links` (or the legacy link) + the auto-group projects (derived, never stored). */
  resolved_links?: ResolvedFocusLink[]
}

export interface FocusDoc {
  updated: string | null
  focus: FocusItem[]
  /** Files in the life-plan folder a focus item can link to. */
  files: string[]
  /** Project groups (`PROJECT_GROUPS`) for `links_auto_group`. */
  groups?: string[]
  max_items: number
}

export function useFocus() {
  return useQuery({
    queryKey: ["focus"],
    queryFn: () => api.get<FocusDoc>("/api/focus"),
    refetchOnWindowFocus: true,
  })
}

function detail(err: unknown): string | undefined {
  if (err instanceof ApiError) {
    try {
      return JSON.parse(err.message).detail ?? err.message
    } catch {
      return err.message
    }
  }
  return err instanceof Error ? err.message : undefined
}

/** Save the whole focus list (max 3). */
export function useSaveFocus() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (focus: FocusItem[]) => api.put<FocusDoc>("/api/focus", { focus }),
    onSuccess: (doc) => qc.setQueryData(["focus"], doc),
    onError: (err) => toast.error("could not save the focus", detail(err)),
  })
}
