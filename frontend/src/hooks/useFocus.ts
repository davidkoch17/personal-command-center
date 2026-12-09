import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, ApiError } from "@/lib/api"
import { toast } from "@/lib/toast-store"

/** Focus statements on top of /today (`focus.json` next to the life-plan pages). */
export interface FocusItem {
  id?: string
  title: string
  statement: string
  link_label: string
  link: string
  /** Vault-relative path of `link` (derived by the API, never stored). */
  open_path?: string | null
}

export interface FocusDoc {
  updated: string | null
  focus: FocusItem[]
  /** Files in the life-plan folder a focus item can link to. */
  files: string[]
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
