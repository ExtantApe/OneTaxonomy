import { applyViewAction, projectView, viewTree, type DatasetIndex, type Id, type PhylogenyIndex, type TaxonomicView } from '@extantape/onetaxonomy-core'
import { sceneAt, type Scene } from '@extantape/onetaxonomy-education'
import { layoutFor, TreeOutline, TreeView, cameraBox } from '@extantape/onetaxonomy-react'
import { useMemo, useState } from 'react'

import { nodeName } from './names'

/** Most ancestors have no name, so the list says what each one is the ancestor of. */
export function unnamedMeta(data: DatasetIndex, view: TaxonomicView, id: Id) {
  if (view.target.kind !== 'phylogeny') return null
  const full = nodeName(data, viewTree(data, view) as PhylogenyIndex, id)
  return full.startsWith('Ancestor of ') ? full.slice('Ancestor '.length) : null
}

/** A scene at a reveal step, drawn the same for the instructor and the class, with an outline as the keyboard path (ADR 0010). */
export function SceneView({ data, scene, step, explore = false }: { data: DatasetIndex; scene: Scene; step: number; explore?: boolean }) {
  const frame = useMemo(() => sceneAt(scene, step, data), [data, scene, step])
  // Exploring folds and unfolds branches on this screen only. Nothing is typed, named or sent.
  const [toggled, setToggled] = useState<Id[]>([])
  const toggle = (node: Id) => setToggled((t) => (t.includes(node) ? t.filter((x) => x !== node) : [...t, node]))
  const view = useMemo(() => (explore ? toggled.reduce((v, node) => applyViewAction(v, { type: 'toggle', node }, data), frame.view) : frame.view), [data, frame.view, explore, toggled])
  const projection = useMemo(() => projectView(data, view), [data, view])
  const layout = useMemo(() => layoutFor(projection, frame.view.layout.kind), [projection, frame.view.layout.kind])
  const badges = new Map<string, string>()
  frame.annotations.forEach((a, i) => {
    const target = a.target.kind === 'node' ? a.target.node : a.target.kind === 'group' ? a.target.members[0] : undefined
    if (target && !badges.has(target)) badges.set(target, String(i + 1))
  })
  return (
    <section className="ot-lesson">
      <h2>{scene.title}</h2>
      {frame.caption && <p aria-live="polite">{frame.caption}</p>}
      <div className="ot-canvas ot-present scene-canvas">
        <TreeView projection={projection} layout={layout} highlights={frame.view.highlights} title={scene.title} viewBox={explore ? undefined : cameraBox(layout, frame.camera)} badges={badges} {...(explore ? { interactive: true, onNodeClick: toggle } : {})} />
      </div>
      {frame.annotations.length > 0 && (
        <ol className="ot-annotations">
          {frame.annotations.map((a) => (
            <li key={a.id}>
              {a.tone === 'caution' && <strong>Caution: </strong>}
              {a.text}
            </li>
          ))}
        </ol>
      )}
      {explore && <p>Tap a branch, here or in the list, to fold or unfold it.</p>}
      <details open={explore}>
        <summary>Tree as a list</summary>
        <TreeOutline projection={projection} label={scene.title} unnamedLabel="Ancestor" renderMeta={(n) => unnamedMeta(data, view, n.id)} {...(explore ? { onToggle: toggle } : {})} />
      </details>
    </section>
  )
}
