import { useEffect, useRef, useState } from 'react'
import { requestCurrentXaiEvaluation, type ExplanationResponse } from '../../services/classification'

type Stat = { mean: number | null; std: number | null; n: number }
type Curve = { deletion: number[]; insertion: number[] }
type RoarKarMode = { ig_accuracy: number[]; random_accuracy: number[]; ig_auc: number; random_auc: number }
type RoarKarRow = { mode: string; fraction: string; ig_accuracy: string; random_accuracy: string; ig_balanced_accuracy: string; random_balanced_accuracy: string }
type RoarKarData = { fold: number; train_count: number; test_count: number; fractions: number[]; modes: { roar?: RoarKarMode; kar?: RoarKarMode }; rows?: RoarKarRow[] }
type Benchmark = {
  status: 'unavailable' | 'running' | 'complete'; reason?: string; model_version: string
  input_hash: string; target_class: string
  scope?: string
  methods?: Record<string, { metrics: Record<string, Stat>; curves: Record<string, Curve>; stability_valid_trials?: number; stability_expected_trials?: number; stability_failed_trials?: { perturbation: string; reason?: string }[] }>
  settings?: { fractions: number[] }; random_control?: Record<string, number[]>
  roar_kar?: RoarKarData | null
  unavailable?: Record<string, string>; references?: { title: string; url: string }[]
}
const methods = [
  ['attnlrp', 'AttnLRP', '#087f8c'], ['vit_cx', 'ViT-CX', '#b36a00'],
  ['member_integrated_gradients', 'IG', '#7351b5'], ['chefer', 'Chefer', '#bd486c'], ['rise', 'RISE', '#3575b7'],
]
function format(stat?: Stat, digits = 3) {
  if (!stat || stat.mean === null) return '—'
  return stat.mean.toFixed(digits)
}

function CurveChart({ data, baseline, kind }: { data: Benchmark; baseline: string; kind: 'deletion' | 'insertion' }) {
  const fractions = data.settings?.fractions || []
  const series = methods.map(([key, label, color]) => ({ label, color, values: data.methods?.[key]?.curves[baseline]?.[kind] }))
  series.push({ label: 'Random ranking', color: '#6b7280', values: data.random_control?.[`${baseline}_${kind}`] })
  const lines = series.filter(s => s.values?.length === fractions.length && fractions.length > 1)
  return <figure className="xai-metric-chart"><figcaption>{kind === 'deletion' ? 'Deletion · lower AUC is better' : 'Insertion · higher AUC is better'}</figcaption>
    <svg viewBox="0 0 480 265" role="img" aria-label={`${kind} target probability curves, ${baseline} replacement`}>
      {[0, .25, .5, .75, 1].map(v => <g key={v}><line x1="60" y1={215 - v * 185} x2="460" y2={215 - v * 185} stroke="#e1e9ee" /><text x="52" y={219 - v * 185} textAnchor="end">{v.toFixed(2)}</text></g>)}
      {[0, .2, .4, .6, .8, 1].map(v => <text key={v} x={60 + v * 400} y="236" textAnchor="middle">{Math.round(v * 100)}%</text>)}
      <text x="260" y="257" textAnchor="middle">Image area {kind === 'deletion' ? 'removed' : 'restored'}</text>
      <text x="13" y="122" textAnchor="middle" transform="rotate(-90 13 122)">Target probability</text>
      {lines.map(s => <polyline key={s.label} fill="none" stroke={s.color} strokeWidth="2.4" strokeDasharray={s.label === 'Random ranking' ? '6 4' : undefined} points={s.values!.map((v, i) => `${60 + fractions[i] * 400},${215 - v * 185}`).join(' ')} />)}
    </svg><div className="xai-metric-legend">{lines.map(s => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div>
  </figure>
}

function RoarKarChart({ roarKar, kind }: { roarKar: RoarKarData; kind: 'roar' | 'kar' }) {
  const mode = roarKar.modes?.[kind]
  const fractions = roarKar.fractions || []
  if (!mode || fractions.length < 2) return null
  const lines = [
    { label: `E55 IG (AUC ${mode.ig_auc.toFixed(3)})`, color: '#087f8c', values: mode.ig_accuracy, dashed: false },
    { label: `Random (AUC ${mode.random_auc.toFixed(3)})`, color: '#6b7280', values: mode.random_accuracy, dashed: true },
  ]
  return <figure className="xai-metric-chart"><figcaption>{kind === 'roar' ? 'ROAR (dataset retrain) · lower AUC is better' : 'KAR (dataset retrain) · higher AUC is better'}</figcaption>
    <svg viewBox="0 0 480 270" role="img" aria-label={`${kind.toUpperCase()} dataset retraining accuracy curves`}>
      {[0, .25, .5, .75, 1].map(v => <g key={v}><line x1="48" y1={220 - v * 190} x2="455" y2={220 - v * 190} stroke="#e1e9ee" /><text x="40" y={224 - v * 190} textAnchor="end">{v.toFixed(2)}</text></g>)}
      {[0, .2, .4, .6, .8, 1].map(v => <text key={v} x={48 + v * 407} y="240" textAnchor="middle">{Math.round(v * 100)}%</text>)}
      <text x="250" y="263" textAnchor="middle">Image area {kind === 'roar' ? 'removed' : 'kept'}</text>
      <text x="14" y="125" textAnchor="middle" transform="rotate(-90 14 125)">Retrained accuracy</text>
      {lines.map(s => <polyline key={s.label} fill="none" stroke={s.color} strokeWidth="2.4" strokeDasharray={s.dashed ? '6 4' : undefined} points={s.values.map((v, i) => `${48 + fractions[i] * 407},${220 - v * 190}`).join(' ')} />)}
    </svg><div className="xai-metric-legend">{lines.map(s => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div>
  </figure>
}

export function XaiEvaluation({ modelVersion, inputHash, target, sources, busy, onBusyChange, analysisId, assistantAccessToken }: {
  modelVersion: string; inputHash: string; target: string; sources: ExplanationResponse[];
  busy: boolean; onBusyChange: (value: boolean) => void; analysisId?: string; assistantAccessToken?: string
}) {
  const [data, setData] = useState<Benchmark | null>(null)
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const [stage, setStage] = useState('')
  const [baseline, setBaseline] = useState('blur')
  const controller = useRef<AbortController | null>(null)
  const eligible = sources.filter(s => s.status === 'ok' && s.source_job_id && s.model_version === modelVersion && s.input_hash === inputHash && s.target_class === target && methods.some(([key]) => key === s.method))
  const signature = eligible.map(s => s.source_job_id).sort().join(',')
  useEffect(() => {
    controller.current?.abort(); setData(null); setError(''); setRunning(false); setStage(''); onBusyChange(false)
    return () => { controller.current?.abort(); onBusyChange(false) }
  }, [signature, modelVersion, inputHash, target, onBusyChange])
  async function run() {
    if (!eligible.length || running || busy) return
    const control = new AbortController(); controller.current?.abort(); controller.current = control
    setData(null); setError(''); setRunning(true); setStage('Waiting for model'); onBusyChange(true)
    try {
      const value = await requestCurrentXaiEvaluation({ sourceJobIds: eligible.map(s => s.source_job_id!),
        modelVersion, inputHash, target, signal: control.signal, analysisId, assistantAccessToken }, setStage) as Benchmark
      if (control.signal.aborted) return
      if (value.model_version !== modelVersion || value.input_hash !== inputHash || value.target_class !== target || value.status !== 'complete') throw new Error('Numerical results do not match this image, metadata or target.')
      setData(value)
    } catch (reason) {
      if (!control.signal.aborted) setError(reason instanceof Error ? reason.message : 'Evaluation failed.')
    } finally { if (controller.current === control) { setRunning(false); onBusyChange(false) } }
  }
  function cancel() { controller.current?.abort(); setRunning(false); setStage('Cancelled'); onBusyChange(false) }
  const available = data && data.model_version === modelVersion && data.input_hash === inputHash && data.target_class === target
  return <section id="xai-numerical-evaluation" className="xai-evaluation" aria-label="Numerical XAI evaluation">
    <header><div><p className="eyebrow">CURRENT IMAGE</p><h3>Numerical XAI evaluation</h3></div></header>
    <p>Evaluate the completed XAI methods for this image, metadata and target class ({target}). Results appear only after you run evaluation.</p>
    <div className="xai-comparison-actions"><button type="button" className="primary-button" disabled={busy || running || !eligible.length} onClick={run}>{running ? 'Evaluating…' : data ? 'Re-run numerical evaluation' : 'Run numerical evaluation'}</button>{running && <button type="button" className="secondary-button" onClick={cancel}>Cancel evaluation</button>}</div>
    {!eligible.length && <p role="status">Run a supported member XAI method for this image first. No previous benchmark results are shown.</p>}
    {!!eligible.length && !running && !data && <p role="status">Ready: {eligible.map(s => methods.find(([key]) => key === s.method)?.[1]).join(', ')}. Evaluation runs the model again and can take several minutes per method on CPU.</p>}
    {running && <p role="status">{stage}</p>}
    {error && <p role="alert">{error}</p>}
    {available && <>
      <p className="xai-scope">Current image · Target {data.target_class} · {data.scope}</p>
      <label className="xai-evaluation-baseline">Replacement baseline<select value={baseline} onChange={e => setBaseline(e.target.value)}><option value="blur">Blurred input</option><option value="midgray">Mid-gray</option></select></label>
      <div className="xai-metric-plots"><CurveChart data={data} baseline={baseline} kind="deletion" /><CurveChart data={data} baseline={baseline} kind="insertion" /></div>
      <div className="xai-metrics-scroll"><table><caption>Measured on this image only. Stability averages brightness/noise trials; time is the heatmap runtime.</caption><thead><tr><th>Method</th><th>Deletion AUC ↓</th><th>Insertion AUC ↑</th><th>Stability ρ ↑</th><th>Time (s) ↓</th></tr></thead><tbody>{methods.filter(([key]) => data.methods?.[key]).map(([key, label]) => {
        const m = data.methods?.[key]?.metrics
        const method = data.methods?.[key]
        return <tr key={key}><th>{label}</th><td>{format(m?.[`deletion_auc_${baseline}`])}</td><td>{format(m?.[`insertion_auc_${baseline}`])}</td><td>{format(m?.stability_spearman)}{method?.stability_expected_trials ? <small className="xai-trial-count">{method.stability_valid_trials}/{method.stability_expected_trials} valid trials</small> : null}</td><td>{format(m?.runtime_seconds, 1)}</td></tr>
      })}</tbody></table></div>
      {data.roar_kar && <>
        <div className="xai-metric-plots"><RoarKarChart roarKar={data.roar_kar} kind="roar" /><RoarKarChart roarKar={data.roar_kar} kind="kar" /></div>
        {!!data.roar_kar.rows?.length && <div className="xai-metrics-scroll"><table><caption>Dataset-level E55 ROAR &amp; KAR retraining benchmark (Fold {data.roar_kar.fold}).</caption><thead><tr><th>Mode</th><th>Fraction</th><th>IG Acc</th><th>Random Acc</th><th>IG Balanced Acc</th><th>Random Balanced Acc</th></tr></thead><tbody>{data.roar_kar.rows.map((r, i) => <tr key={i}><th>{r.mode}</th><td>{r.fraction}</td><td>{r.ig_accuracy}</td><td>{r.random_accuracy}</td><td>{r.ig_balanced_accuracy}</td><td>{r.random_balanced_accuracy}</td></tr>)}</tbody></table></div>}
      </>}
    </>}
  </section>
}
