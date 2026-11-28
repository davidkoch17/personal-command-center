import { useState, type ClipboardEvent, type FormEvent } from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { useCreateTodo, useCreateTodos, type TodoFields } from "@/hooks/useTodos"

/**
 * One-line add box. `defaults` go onto every new task (e.g. `session: true` in
 * the working session, `project` on a project page). Pasting several lines
 * creates one task per line in a single write.
 */
export function QuickAdd({ defaults, placeholder }: { defaults: TodoFields; placeholder: string }) {
  const [text, setText] = useState("")
  const create = useCreateTodo()
  const createMany = useCreateTodos()

  function addTitles(raw: string, onDone?: () => void) {
    const titles = raw
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\s]+/, "").trim())
      .filter(Boolean)
    if (titles.length === 0) return
    const opts = { onSuccess: onDone }
    if (titles.length === 1) create.mutate({ ...defaults, title: titles[0] }, opts)
    else createMany.mutate(titles.map((title) => ({ ...defaults, title })), opts)
  }

  function add(e: FormEvent) {
    e.preventDefault()
    addTitles(text, () => setText(""))
  }

  // A single-line input would flatten a pasted list → one task per line instead.
  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text")
    if (!/\r?\n/.test(pasted.trim())) return
    e.preventDefault()
    addTitles(pasted)
  }

  return (
    <form onSubmit={add} className="flex gap-2">
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={onPaste}
        placeholder={placeholder}
        aria-label="add a to-do"
      />
      <Button type="submit" variant="secondary" disabled={!text.trim() || create.isPending || createMany.isPending}>
        add
      </Button>
    </form>
  )
}
