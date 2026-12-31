import type { DatasetIndex, Id, PhylogenyIndex } from '@extantape/onetaxonomy-core'

/** A node's own name, or what it is the ancestor of, since most ancestors have none. */
export function nodeName(data: DatasetIndex, tree: PhylogenyIndex, id: Id): string {
  const own = (n: Id) => {
    const node = tree.node.get(n)
    if (node?.label) return node.label
    return node?.concepts?.map((c) => data.nameOf(c) ?? c).join(' / ') || null
  }
  const name = own(id)
  if (name) return name
  const tips: string[] = []
  const walk = (n: Id) => {
    const children = tree.children.get(n) ?? []
    if (!children.length) tips.push(own(n) ?? n)
    children.forEach(walk)
  }
  walk(id)
  return `Ancestor of ${tips.slice(0, 3).join(', ')}${tips.length > 3 ? ` and ${tips.length - 3} more` : ''}`
}
