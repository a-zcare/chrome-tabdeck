import { ControlIcon } from './control-icons'
import { useEffect, useState } from 'react'
import { extension } from './storage'
import { safeURL } from './model'
import { useText, Check } from './ui'
type Node = chrome.bookmarks.BookmarkTreeNode
const permission: chrome.permissions.Permissions = {
  permissions: ['bookmarks'],
}
export function useBookmarks(onError: (error: unknown) => void) {
  const [allowed, setAllowed] = useState(false)
  const [tree, setTree] = useState<Node[]>([])
  useEffect(() => {
    if (!extension) return
    let active = true
    const refresh = async () => {
      const allowed = await chrome.permissions.contains(permission)
      const tree = allowed ? await chrome.bookmarks.getTree() : []
      if (active) {
        setAllowed(allowed)
        setTree(tree)
      }
    }
    const listener = () => {
      void refresh().catch(onError)
    }
    listener()
    chrome.permissions.onAdded.addListener(listener)
    chrome.permissions.onRemoved.addListener(listener)
    const events = allowed
      ? [
          chrome.bookmarks.onCreated,
          chrome.bookmarks.onRemoved,
          chrome.bookmarks.onChanged,
          chrome.bookmarks.onMoved,
          chrome.bookmarks.onChildrenReordered,
        ]
      : []
    for (const event of events) event.addListener(listener)
    return () => {
      active = false
      chrome.permissions.onAdded.removeListener(listener)
      chrome.permissions.onRemoved.removeListener(listener)
      for (const event of events) event.removeListener(listener)
    }
  }, [allowed, onError])
  return { allowed, tree }
}
export function flatten(
  tree: Node[],
  path: string[] = [],
): { title: string; url: string; path: string[] }[] {
  return tree.flatMap((n) =>
    n.url
      ? safeURL(n.url)
        ? [{ title: n.title, url: n.url, path }]
        : []
      : flatten(n.children ?? [], [...path, n.id]),
  )
}
export function Bookmarks({
  data,
  folders,
  editing,
  setFolders,
  expanded,
  setExpanded,
  save,
  fail,
}: {
  data: ReturnType<typeof useBookmarks>
  editing: boolean
  folders: string[]
  setFolders: (v: string[]) => void
  expanded: string[]
  setExpanded: (v: string[]) => void
  save: (title: string, url: string) => void
  fail: (e: unknown) => void
}) {
  const t = useText()
  const [query, setQuery] = useState('')
  const [pinned, setPinned] = useState(false)
  const displayedFolders = new Set(folders)
  const prune = (nodes: Node[]): Node[] => nodes.flatMap((node) => {
    if (displayedFolders.has(node.id)) return [node]
    const children = prune(node.children ?? [])
    return children.length ? [{ ...node, children }] : []
  })
  const selectedTree = !editing && folders.length ? prune(data.tree) : []
  const visibleTree = selectedTree.length ? selectedTree : data.tree
  const list = flatten(visibleTree).filter(
    (n) =>
      (!editing || !pinned || n.path.some((id) => folders.includes(id))) &&
      (n.title + ' ' + n.url).toLowerCase().includes(query.toLowerCase()),
  )
  const links = (title: string, url: string) => (
    <div className="item-row bookmark-link-row">
      <a href={url} target="_blank" rel="noreferrer">
        <span aria-hidden="true" className="bookmark-favicon"><span>◉</span><img loading="lazy" src={`chrome://favicon2/?size=32&page_url=${encodeURIComponent(url)}`} onError={(event)=>{event.currentTarget.hidden=true}} alt="" /></span><span>{title || url}</span>
      </a>
      {editing && <button
        title={t('Save as tile', 'Сохранить плиткой')}
        aria-label={t('Save as tile', 'Сохранить плиткой')}
        onClick={() => save(title || url, url)}
      >
        +
      </button>}
    </div>
  )
  const branch = (nodes: Node[]) =>
    nodes.map((n) =>
      n.url ? (
        <div key={n.id}>{safeURL(n.url) && links(n.title, n.url)}</div>
      ) : !n.title ? (
        <div key={n.id}>{branch(n.children ?? [])}</div>
      ) : (
        <section className="bookmark-folder" key={n.id}>
          <button className="bookmark-folder-toggle" aria-expanded={expanded.includes(n.id)} onClick={() => setExpanded(expanded.includes(n.id) ? expanded.filter((id) => id !== n.id) : [...expanded, n.id])}>
            <ControlIcon name="chevron" />{n.title}
          </button>
          {editing && (
            <Check
              label={t('Selected folder', 'Выбранная папка')}
              value={folders.includes(n.id)}
              set={(v) =>
                setFolders(
                  v ? [...folders, n.id] : folders.filter((id) => id !== n.id),
                )
              }
            />
          )}
          {expanded.includes(n.id) && <div className="bookmark-branch">{branch(n.children ?? [])}</div>}
        </section>
      ),
    )
  if (!data.allowed)
    return (
      <div className="panel-empty">
        <p>{t('Allow access to browse your Chrome bookmark folders here.', 'Разрешите доступ, чтобы открывать здесь папки закладок Chrome.')}</p>
        <button onClick={() => void chrome.permissions.request(permission).catch(fail)}>
          {t('Allow Chrome bookmarks', 'Разрешить доступ к закладкам Chrome')}
        </button>
      </div>
    )
  return (
    <div className="stack">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label={t('Search bookmarks', 'Поиск закладок')}
        placeholder={t('Search bookmarks', 'Поиск закладок')}
      />
      {editing && <Check
        value={pinned}
        set={setPinned}
        label={t('Selected folders only', 'Только выбранные папки')}
      />}
      {query || (editing && pinned)
        ? list.length
          ? list.map((n, i) => <div key={i}>{links(n.title, n.url)}</div>)
          : <p className="panel-empty muted" role="status">{t('No bookmarks match.', 'Подходящих закладок нет.')}</p>
        : branch(visibleTree)}
    </div>
  )
}
