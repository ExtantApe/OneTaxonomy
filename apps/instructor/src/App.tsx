import { indexDataset } from '@extantape/onetaxonomy-core'
import qrcode from 'qrcode-generator'
import { useEffect, useMemo, useState } from 'react'

import type { Host } from './host'
import type { Status } from './protocol'
import { SceneView } from './SceneView'
import { askable, liveState, openLessons, promptOf, results, resultsCsv, studentPack, type Controls, type Lessons } from './session'

const START: Controls = { scene: 0, step: 0, explore: false, question: null, open: false }
const EMPTY: Status = { joined: 0, locked: false, tallies: {} }
const words = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function App({ host }: { host: Host }) {
  const [lessons, setLessons] = useState<Lessons | null>(null)
  const [chosen, setChosen] = useState(0)
  const [addresses, setAddresses] = useState<string[]>([])
  const [address, setAddress] = useState('')
  const [session, setSession] = useState<{ url: string; code: string } | null>(null)
  const [controls, setControls] = useState<Controls>(START)
  const [status, setStatus] = useState<Status>(EMPTY)
  const [reveal, setReveal] = useState(false)
  const [ending, setEnding] = useState(false)
  const [error, setError] = useState('')

  const data = useMemo(() => (lessons ? indexDataset(lessons.snapshot) : null), [lessons])
  const deck = lessons?.decks[chosen]

  const run = (work: () => Promise<unknown>) => void work().then(() => setError(''), (e) => setError(words(e)))

  useEffect(() => {
    if (!session) return
    const timer = setInterval(() => void host.status().then(setStatus, (e) => setError(words(e))), 1000)
    return () => clearInterval(timer)
  }, [host, session])

  const change = (next: Partial<Controls>) => {
    if (!deck || !data) return
    const wanted = { ...controls, ...next }
    const live = liveState(deck, data, wanted)
    setControls({ ...wanted, scene: live.scene, step: live.step })
    run(() => host.setState(live))
  }

  const openBundle = () =>
    run(async () => {
      const bytes = await host.pickBundle()
      if (!bytes) return
      const opened = await openLessons(bytes)
      const found = await host.addresses()
      setLessons(opened)
      setChosen(0)
      setAddresses(found)
      setAddress(found[0] ?? '')
    })

  const start = () =>
    run(async () => {
      if (!lessons || !deck || !data) return
      const started = await host.start(address, studentPack(lessons.snapshot, deck), liveState(deck, data, START))
      setControls(START)
      setStatus(EMPTY)
      setReveal(false)
      setSession(started)
    })

  const end = () =>
    run(async () => {
      await host.end()
      setSession(null)
      setStatus(EMPTY)
      setControls(START)
      setEnding(false)
    })

  const alert = error && (
    <p role="alert" className="error">
      {error}
    </p>
  )

  if (!lessons || !deck || !data)
    return (
      <main>
        <h1>OneTaxonomy Instructor</h1>
        <p>Open a bundle that includes a lesson. Students join from their own browsers on the same network.</p>
        <button type="button" onClick={openBundle}>
          Open a bundle…
        </button>
        {alert}
      </main>
    )

  if (!session)
    return (
      <main>
        <h1>{deck.title}</h1>
        {lessons.decks.length > 1 && (
          <label>
            Lesson{' '}
            <select value={chosen} onChange={(e) => setChosen(Number(e.target.value))}>
              {lessons.decks.map((d, i) => (
                <option key={d.id} value={i}>
                  {d.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {addresses.length > 1 && (
          <label>
            Network address{' '}
            <select value={address} onChange={(e) => setAddress(e.target.value)}>
              {addresses.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        )}
        {!address && <p>This computer isn’t on a local network. Join Wi-Fi or turn on a hotspot, then open the bundle again.</p>}
        <p>Anyone on this network who has the code can join. Traffic isn’t encrypted: no names or accounts are asked for.</p>
        <button type="button" onClick={start} disabled={!address}>
          Start the class
        </button>
        <button type="button" onClick={openBundle}>
          Open another bundle…
        </button>
        {alert}
      </main>
    )

  const scene = deck.scenes[controls.scene]!
  const questions = askable(deck)
  const current = questions.find((q) => q.id === controls.question)
  const qr = qrcode(0, 'M')
  qr.addData(`${session.url}/#code=${session.code}`)
  qr.make()

  const move = (by: 1 | -1) => {
    const step = controls.step + by
    if (step >= 0 && step <= scene.steps.length) return change({ step, question: null, open: false })
    const next = controls.scene + by
    if (next < 0 || next >= deck.scenes.length) return
    change({ scene: next, step: by > 0 ? 0 : deck.scenes[next]!.steps.length, question: null, open: false })
  }

  return (
    <main className="class">
      <header>
        <h1>{deck.title}</h1>
        <div className="join">
          <img src={qr.createDataURL(4, 8)} alt="QR code to join the class" width={164} height={164} />
          <p>
            <span className="address">{session.url}</span>
            <span className="code">{session.code}</span>
            <span aria-live="polite">{status.joined === 1 ? '1 student joined' : `${status.joined} students joined`}</span>
          </p>
        </div>
      </header>

      <nav aria-label="Class controls">
        <button type="button" onClick={() => move(-1)} disabled={controls.scene === 0 && controls.step === 0}>
          Previous
        </button>
        <span>
          Scene {controls.scene + 1}/{deck.scenes.length}
          {scene.steps.length > 0 && ` · Step ${controls.step}/${scene.steps.length}`}
        </span>
        <button type="button" onClick={() => move(1)} disabled={controls.scene === deck.scenes.length - 1 && controls.step === scene.steps.length}>
          Next
        </button>
        <label>
          <input type="checkbox" checked={controls.explore} onChange={(e) => change({ explore: e.target.checked })} /> Students may explore
        </label>
        <label>
          <input
            type="checkbox"
            checked={status.locked}
            onChange={(e) => {
              const locked = e.target.checked
              setStatus({ ...status, locked })
              run(() => host.setLocked(locked))
            }}
          />{' '}
          Lock the room
        </label>
      </nav>

      <SceneView data={data} scene={scene} step={controls.step} />

      <section aria-label="Questions">
        <h2>Questions</h2>
        {questions.length === 0 && <p>This lesson has no question that can be answered by choosing.</p>}
        <ul className="questions">
          {questions.map((q) => (
            <li key={q.id}>
              <button
                type="button"
                aria-pressed={q.id === controls.question}
                onClick={() => {
                  setReveal(false)
                  change({ question: q.id, open: true })
                }}
              >
                Ask: {promptOf(q, data)}
              </button>
            </li>
          ))}
        </ul>
        {current && (
          <div>
            <button type="button" onClick={() => change({ open: !controls.open })}>
              {controls.open ? 'Close answers' : 'Open answers again'}
            </button>
            <button type="button" onClick={() => setReveal(!reveal)}>
              {reveal ? 'Hide the right answer' : 'Show the right answer'}
            </button>
            <table>
              <caption>{promptOf(current, data)}</caption>
              <thead>
                <tr>
                  <th scope="col">Choice</th>
                  <th scope="col">Students</th>
                  {reveal && <th scope="col">Answer</th>}
                </tr>
              </thead>
              <tbody>
                {results(current, status.tallies[current.id] ?? {}, deck, data)
                  // A row for a right answer nobody chose would give it away.
                  .filter((r) => reveal || r.count > 0 || current.kind === 'is-clade')
                  .map((r) => (
                    <tr key={r.value}>
                      <th scope="row">{r.label}</th>
                      <td>
                        {r.count} <meter aria-hidden="true" min={0} max={Math.max(1, status.joined)} value={r.count} />
                      </td>
                      {reveal && <td>{r.correct ? 'Right answer' : ''}</td>}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <footer>
        <button type="button" onClick={() => run(() => host.saveCsv(resultsCsv(deck, data, status.tallies)))} disabled={!Object.keys(status.tallies).length}>
          Save counts…
        </button>
        {ending ? (
          <>
            <span>Ending clears every answer.</span>
            <button type="button" onClick={end}>
              End class and clear
            </button>
            <button type="button" onClick={() => setEnding(false)}>
              Keep going
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setEnding(true)}>
            End class
          </button>
        )}
      </footer>
      {alert}
    </main>
  )
}
