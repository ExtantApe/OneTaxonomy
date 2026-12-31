import { applyViewAction, indexDataset, projectView, type DatasetIndex, type PhylogenyIndex, viewTree } from '@extantape/onetaxonomy-core'
import { type Scene } from '@extantape/onetaxonomy-education'
import { TreeOutline } from '@extantape/onetaxonomy-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { nodeName } from '../src/names'
import type { ClassQuestion, StudentPack, StudentState } from '../src/protocol'
import { SceneView, unnamedMeta } from '../src/SceneView'
import { Gone, type Classroom } from './api'

const words = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function Student({ classroom, code: given }: { classroom: Classroom; code: string }) {
  const [code, setCode] = useState(given)
  const [joined, setJoined] = useState(classroom.joined)
  const [pack, setPack] = useState<StudentPack | null>(null)
  const [state, setState] = useState<StudentState | null>(null)
  const [ended, setEnded] = useState(false)
  const [lost, setLost] = useState(false)
  const [error, setError] = useState('')
  const [exploring, setExploring] = useState(false)
  const data = useMemo(() => (pack ? indexDataset(pack.snapshot) : null), [pack])

  const fail = useCallback((e: unknown) => {
    if (e instanceof Gone) setEnded(true)
    else setLost(true)
  }, [])

  // Asks once a second. A dropped request is shown and tried again.
  useEffect(() => {
    if (!joined || ended) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      try {
        if (!pack) setPack(await classroom.pack())
        const next = await classroom.state()
        if (stopped) return
        setState(next)
        setLost(false)
      } catch (e) {
        fail(e)
      }
      if (!stopped) timer = setTimeout(tick, 1000)
    }
    void tick()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [classroom, joined, ended, pack, fail])

  if (ended)
    return (
      <main>
        <p role="status">The class has ended. You can close this page.</p>
      </main>
    )

  if (!joined)
    return (
      <main>
        <h1>Join the class</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            classroom.join(code.trim()).then(
              () => {
                setError('')
                setJoined(true)
              },
              (x) => setError(words(x)),
            )
          }}
        >
          <label htmlFor="code">Class code</label>
          <input id="code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={6} />
          <button type="submit" disabled={!code.trim()}>
            Join
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
      </main>
    )

  const scene = state && pack?.scenes[state.scene]
  if (!pack || !data || !state || !scene) return <main>{lost ? <p role="status">Can’t reach the class. It may have ended. Trying again…</p> : <p>Loading the lesson…</p>}</main>

  const explore = state.explore && exploring
  const question = state.question && pack.questions.find((q) => q.id === state.question!.id)

  return (
    <main>
      <h1>{pack.title}</h1>
      {lost && <p role="status">Can’t reach the class. It may have ended. Trying again…</p>}
      {state.explore && (
        <button type="button" onClick={() => setExploring(!exploring)}>
          {explore ? 'Follow the class' : 'Explore on my own'}
        </button>
      )}
      {question && state.question && (
        <Answering
          key={question.id}
          data={data}
          question={question}
          scene={pack.scenes[question.scene]!}
          open={state.question.open}
          lost={lost}
          sent={state.answered}
          send={async (value) => {
            try {
              await classroom.answer(question.id, value)
              setState((s) => (s ? { ...s, answered: value } : s))
              setError('')
            } catch (e) {
              if (e instanceof Gone) setEnded(true)
              else setError(words(e))
            }
          }}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <SceneView key={`${scene.id}:${state.step}`} data={data} scene={scene} step={state.step} explore={explore} />
    </main>
  )
}

function Answering({ data, question, scene, open, lost, sent, send }: { data: DatasetIndex; question: ClassQuestion; scene: Scene; open: boolean; lost: boolean; sent: string | null; send: (value: string) => void }) {
  return (
    <section className="ot-lesson question" aria-labelledby="question">
      <h2 id="question">{question.prompt}</h2>
      {question.kind === 'is-clade' ? (
        <div className="choices">
          {(
            [
              ['yes', 'Yes'],
              ['no', 'No'],
              ['cant-tell', "Can't tell"],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" disabled={!open || lost} aria-pressed={sent === value} onClick={() => send(value)}>
              {label}
            </button>
          ))}
        </div>
      ) : (
        <PickNode data={data} scene={scene} open={open && !lost} send={send} />
      )}
      <p aria-live="polite">{lost ? '' : !open ? 'Answers are closed.' : sent !== null ? 'Answer sent. You can change it until answers close.' : ''}</p>
    </section>
  )
}

function PickNode({ data, scene, open, send }: { data: DatasetIndex; scene: Scene; open: boolean; send: (value: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null)
  const [closed, setClosed] = useState<string[]>([])
  const projection = useMemo(() => {
    let view = applyViewAction(scene.view, { type: 'expandAll' }, data)
    for (const node of closed) view = applyViewAction(view, { type: 'collapse', node }, data)
    return projectView(data, applyViewAction(view, { type: 'select', nodes: picked ? [picked] : [] }, data))
  }, [data, scene, picked, closed])
  const tree = viewTree(data, scene.view) as PhylogenyIndex
  return (
    <div>
      <p>Choose a node in the list: tap it, or move with the arrow keys and press Space.</p>
      <TreeOutline
        projection={projection}
        label="Choose a node"
        unnamedLabel="Ancestor"
        renderMeta={(n) => unnamedMeta(data, scene.view, n.id)}
        onSelect={(id) => setPicked(id)}
        onToggle={(id) => setClosed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))}
      />
      {picked && <p aria-live="polite">You chose: {nodeName(data, tree, picked)}</p>}
      <button type="button" disabled={!open || !picked} onClick={() => picked && send(picked)}>
        Send answer
      </button>
    </div>
  )
}
