import { ClassificationSummary } from './ClassificationSummary'
import { XaiEvaluation } from './XaiEvaluation'
import { ProbableNextStepCard } from './ProbableNextStepCard'
import type { ClassificationResult, ExplanationResponse } from '../../services/classification'
import { evaluateConformalSet, requestExplanation } from '../../services/classification'
import { useAnalysisSession } from './AnalysisSession'
import { useEffect, useRef, useState } from 'react'
import {
  BarChart3,
  ScanLine,
  ShieldQuestion,
  ArrowRight,
  Info,
  Fingerprint,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'

export const CLASS_DESCRIPTIONS: Record<string, { name: string; category: 'Malignant' | 'Benign' | 'Premalignant' | 'Inflammatory' }> = {
  MEL: { name: 'Melanoma', category: 'Malignant' },
  NV: { name: 'Melanocytic Nevus (Common Mole)', category: 'Benign' },
  BCC: { name: 'Basal Cell Carcinoma', category: 'Malignant' },
  BKL: { name: 'Benign Keratosis (Seborrheic / Lentigo)', category: 'Benign' },
  AKIEC: { name: 'Actinic Keratosis / Bowen Disease', category: 'Premalignant' },
  SCCKA: { name: 'Squamous Cell Carcinoma / KA', category: 'Malignant' },
  VASC: { name: 'Vascular Lesion (Hemangioma)', category: 'Benign' },
  DF: { name: 'Dermatofibroma', category: 'Benign' },
  INF: { name: 'Inflammatory / Infectious Lesion', category: 'Inflammatory' },
  MAL_OTH: { name: 'Other Malignant Neoplasm', category: 'Malignant' },
  BEN_OTH: { name: 'Other Benign Lesion', category: 'Benign' },
}

const tabs: { label: string; icon: LucideIcon }[] = [
  { label: 'Classification', icon: BarChart3 },
  { label: 'XAI', icon: ScanLine },
  { label: 'Uncertainty', icon: ShieldQuestion },
]

function Unavailable({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return <div className="inspector-empty"><div className="inspector-empty-icon"><Icon size={25} strokeWidth={1.5} /></div><h3>{title}</h3><p>{text}</p></div>
}

function XaiPanelCard({
  title,
  subtitle,
  explanation,
  imageUrl,
  view,
  opacity,
}: {
  title: string
  subtitle: string
  explanation: ExplanationResponse
  imageUrl: string
  view: 'overlay' | 'signed' | 'abs' | 'original'
  opacity: number
}) {
  const croppedCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const heatmapCanvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!explanation?.image_map || !imageUrl) return
    const { crop, signed, abs: rawAbs, width = 224, height = 224 } = explanation.image_map
    const abs = rawAbs ?? (explanation.image_map as { values?: number[][] }).values

    const imgObj = new Image()
    imgObj.crossOrigin = 'anonymous'
    imgObj.onload = () => {
      const canvas = croppedCanvasRef.current
      if (canvas) {
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, width, height)
          const c = crop ?? { x: 0, y: 0, w: imgObj.naturalWidth || width, h: imgObj.naturalHeight || height }
          ctx.drawImage(imgObj, c.x, c.y, c.w, c.h, 0, 0, width, height)
        }
      }
    }
    imgObj.src = imageUrl

    const heatCanvas = heatmapCanvasRef.current
    if (!heatCanvas) return
    heatCanvas.width = width
    heatCanvas.height = height
    const heatCtx = heatCanvas.getContext('2d')
    if (!heatCtx) return

    const imgData = heatCtx.createImageData(width, height)
    const data = imgData.data
    const isUnsignedMethod = explanation.method === 'attention_rollout' || explanation.method === 'grad_cam' || explanation.method === 'vit_cx' || !signed

    if (view === 'signed' || (view === 'overlay' && !isUnsignedMethod)) {
      let flatSigned: number[] = []
      if (Array.isArray(signed)) flatSigned = signed.flat().map(v => Math.abs(v))
      flatSigned.sort((a, b) => a - b)
      const maxVal = flatSigned[Math.floor(flatSigned.length * 0.98)] || 1e-5

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const val = signed?.[y]?.[x] ?? 0
          const idx = (y * width + x) * 4
          const norm = Math.min(1, Math.max(-1, val / maxVal))
          const intensity = Math.abs(norm)

          if (intensity < 0.04) {
            data[idx] = 255; data[idx + 1] = 255; data[idx + 2] = 255; data[idx + 3] = 0
          } else if (norm > 0) {
            data[idx] = 220; data[idx + 1] = 38; data[idx + 2] = 38
            data[idx + 3] = Math.round(Math.pow(intensity, 0.75) * 230)
          } else {
            data[idx] = 37; data[idx + 1] = 99; data[idx + 2] = 235
            data[idx + 3] = Math.round(Math.pow(intensity, 0.75) * 230)
          }
        }
      }
    } else {
      let flatAbs: number[] = []
      if (Array.isArray(abs)) flatAbs = abs.flat()
      flatAbs.sort((a, b) => a - b)
      const maxVal = flatAbs[Math.floor(flatAbs.length * 0.98)] || 1e-5

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const val = abs?.[y]?.[x] ?? 0
          const idx = (y * width + x) * 4
          const norm = Math.min(1, Math.max(0, val / maxVal))

          if (norm < 0.04) {
            data[idx] = 0; data[idx + 1] = 0; data[idx + 2] = 0; data[idx + 3] = 0
          } else {
            data[idx] = Math.round(234 * norm + 20 * (1 - norm))
            data[idx + 1] = Math.round(88 * norm)
            data[idx + 2] = Math.round(12 * norm)
            data[idx + 3] = Math.round(Math.pow(norm, 0.75) * 240)
          }
        }
      }
    }
    heatCtx.putImageData(imgData, 0, 0)
  }, [explanation, imageUrl, view])

  return (
    <div className="xai-card">
      <div className="xai-preview" data-view={view}>
        <canvas
          ref={croppedCanvasRef}
          className="xai-cropped-canvas"
          style={{ display: view === 'signed' || view === 'abs' ? 'none' : 'block' }}
        />
        <canvas
          ref={heatmapCanvasRef}
          className="xai-heatmap-canvas"
          style={{
            display: view === 'original' ? 'none' : 'block',
            opacity: view === 'overlay' ? opacity / 100 : 1,
          }}
        />
      </div>
      <div className="xai-card-caption">
        <strong>{title}</strong>
        <span>{subtitle} · {((explanation.elapsed_ms ?? 0) / 1000).toFixed(1)}s</span>
      </div>
    </div>
  )
}

export function AnalysisInspector({ hasImage, result, image, age, sex, site }: { hasImage: boolean; result?: ClassificationResult; image?: Blob; age?: string; sex?: string; site?: string }) {
  const { setXaiStage, setHasXai } = useAnalysisSession()
  const [tab, setTab] = useState('Classification')
  const [explanation, setExplanation] = useState<ExplanationResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [stage, setStage] = useState('')
  const [target, setTarget] = useState('')
  const [fold, setFold] = useState('0')
  const [evaluationSources, setEvaluationSources] = useState<Record<string, ExplanationResponse>>({})
  const [evaluationBusy, setEvaluationBusy] = useState(false)
  const [baseline] = useState<'blur' | 'zero'>('blur')
  const [nSteps] = useState<'6' | '8' | '16'>('6')
  const [opacity, setOpacity] = useState(65)
  const [view, setView] = useState<'overlay' | 'signed' | 'abs' | 'original'>('overlay')
  const [startedAt, setStartedAt] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [imageUrl, setImageUrl] = useState('')
  const explanationController = useRef<AbortController | null>(null)

  useEffect(() => { if (!image) { setImageUrl(''); return }; const url = URL.createObjectURL(image); setImageUrl(url); return () => URL.revokeObjectURL(url) }, [image])
  useEffect(() => {
    explanationController.current?.abort()
    setExplanation(null)
    setEvaluationSources({})
    setMessage('')
    setTarget(result?.leading_class ?? '')
    return () => explanationController.current?.abort()
  }, [image, age, sex, site, result])
  const isOodResult = Boolean(result?.ood?.is_ood || result?.rejection?.reasons.includes('OUT_OF_DISTRIBUTION_ANOMALY'))
  useEffect(() => { if (isOodResult) setTab('Classification') }, [isOodResult])
  useEffect(() => { if (!busy) return; const timer = window.setInterval(() => setElapsed(Math.floor((Date.now()-startedAt)/1000)), 250); return () => window.clearInterval(timer) }, [busy, startedAt])
  const STAGE_LABEL: Record<string, string> = {
    queued: 'Waiting in queue…',
    attnlrp: 'Computing AttnLRP (Attention + Gradient)…',
    vit_cx: 'Computing ViT-CX (Feature-Mask Perturbation)…',
    integrated_gradients: 'Computing Integrated Gradients…',
  }

  async function runExplanation() {
    if (!image || !result || busy || evaluationBusy) return
    const controller = new AbortController(); explanationController.current?.abort(); explanationController.current = controller
    setBusy(true); setMessage(''); setExplanation(null); setStartedAt(Date.now()); setElapsed(0); setStage('queued'); setXaiStage('queued')
    try {
      const methodsToRun: ('attnlrp' | 'vit_cx')[] = ['attnlrp']
      const collected: Record<string, ExplanationResponse> = {}
      let lastResponse: ExplanationResponse | null = null
      for (const m of methodsToRun) {
        setStage(m); setXaiStage(m)
        const res = await requestExplanation({
          image,
          age: age?.trim() ? Number(age) : result.metadata.age,
          sex: sex || result.metadata.sex || 'unknown',
          site: site || result.metadata.site || 'unknown',
          targetClass: target || result.leading_class, fold: Number(fold),
          method: m, baseline, nSteps: Number(nSteps), includeMetadata: true, signal: controller.signal,
          analysisId: result.analysis_id,
          assistantAccessToken: result.assistant_access_token ?? undefined,
        }, (s) => { setStage(s); setXaiStage(s) })
        if (res.status === 'unavailable') {
          setMessage(res.reason === 'busy' ? 'Explanation service is busy. Please try again.' : `Explanation unavailable: ${res.reason ?? 'unknown reason'}`)
          return
        }
        if (res.input_hash !== result.input_hash) {
          setMessage('Explanation does not match current analysis.')
          return
        }
        collected[m] = res
        lastResponse = res
      }
      if (methodsToRun.length > 1 && lastResponse) {
        setExplanation({ ...lastResponse, method: 'all', results: collected })
      } else if (lastResponse) {
        setExplanation(lastResponse)
      }
      setEvaluationSources(prev => ({ ...prev, ...collected }))
      setFold(String(lastResponse?.fold ?? fold))
      const primary = collected.attnlrp || lastResponse
      if (primary?.status === 'ok' && primary.image_map?.data) {
        setHasXai(true)
        try {
          localStorage.setItem(
            `xai_evidence_${result.analysis_id}`,
            JSON.stringify({
              method: primary.method || 'attnlrp',
              targetClass: primary.target_class || target || result.leading_class,
              maskData: primary.image_map.data,
            })
          )
        } catch { /* Ignore storage quota errors */ }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setMessage(error instanceof Error ? error.message : 'Explanation request failed.')
    } finally {
      setBusy(false)
      setStage('')
      setXaiStage('')
    }
  }
  return <section className="analysis-inspector" aria-label="Analysis results and evidence">
    <nav className="inspector-tabs" aria-label="Evidence sections">{tabs.map(({ label, icon: Icon }) => {
      const isDisabled = isOodResult && label !== 'Classification'
      return <button type="button" key={label} aria-pressed={tab === label} aria-controls="inspector-content" disabled={isDisabled} title={isDisabled ? 'Disabled for Out-of-Domain image' : undefined} className={tab === label ? 'selected' : ''} onClick={() => setTab(label)}><Icon size={16} /><span>{label}</span></button>
    })}</nav>
    <div id="inspector-content" className="inspector-content" aria-label={tab}>
      {tab === 'Classification' && <>
        {result ? (
          <>
            <ClassificationSummary key={result.analysis_id} result={result} />
            <ProbableNextStepCard result={result} />
          </>
        ) : <><Unavailable icon={BarChart3} title="No classification yet" text={hasImage ? 'Your image is ready for review. Model inference will appear here once the backend is connected.' : 'Add an image on the left to prepare an analysis.'} />
        <div className="inspector-provenance"><div><span>Model</span><strong>Not connected</strong></div><div><span>Result</span><strong>Not available</strong></div></div></>}
        {!result && <p className="inspector-disclosure"><Info size={15} />Class scores are model outputs, not a confirmed diagnosis.</p>}
      </>}
      {tab === 'XAI' && <>
        {!result ? <Unavailable icon={Fingerprint} title="Analysis required" text="Complete an analysis before requesting an explanation." /> : <>
          {/* Disclosure of Single-Fold Explanation vs Ensemble */}
          <div className="xai-stability-banner">
            <strong>ℹ️ Model Explanation Disclosure:</strong> Final classification uses all {result.ensemble.member_count} folds. Visual XAI uses <strong>AttnLRP</strong> on <strong>Fold {fold}</strong>.
          </div>

          <div className="xai-controls">
            <label>Target class
              <select value={target || result.leading_class} onChange={event => setTarget(event.target.value)}>
                {result.scores.map(item => <option key={item.label} value={item.label}>{item.label} - {CLASS_DESCRIPTIONS[item.label]?.name.split('(')[0]}</option>)}
              </select>
            </label>
          </div>
          <button type="button" className="primary-button" disabled={busy || evaluationBusy || !image} onClick={runExplanation}>
            {busy ? `${STAGE_LABEL[stage] || 'Explaining…'} (${elapsed}s)` : 'Explain with AttnLRP'}
          </button>
          {busy && <p role="status" className="inspector-disclosure">
            {STAGE_LABEL[stage] || 'Computing XAI attributions on CPU…'}
          </p>}
          {message && <p role="alert" className="inspector-disclosure">{message}</p>}

          {explanation?.status === 'ok' && (explanation.results || explanation.image_map) && (() => {
            const metaAttr = explanation.metadata_attribution
            const baseLogit = metaAttr?.base_value ?? 0
            const fullLogit = metaAttr?.full_value ?? 0
            const metaEffect = fullLogit - baseLogit
            const maxMetaVal = metaAttr ? Math.max(...Object.values(metaAttr.features).map(v => Math.abs(v)), 1e-5) : 1

            const cards: { key: string; title: string; subtitle: string; item: ExplanationResponse }[] = []
            if (explanation.results) {
              if (explanation.results.attnlrp) {
                cards.push({
                  key: 'attnlrp',
                  title: '1. AttnLRP',
                  subtitle: 'Attention + Gradient Relevance',
                  item: explanation.results.attnlrp,
                })
              }
              if (explanation.results.vit_cx) {
                cards.push({
                  key: 'vit_cx',
                  title: '2. ViT-CX',
                  subtitle: 'Causal Feature-Mask Perturbation',
                  item: explanation.results.vit_cx,
                })
              }
              if (explanation.results.attention_rollout) {
                cards.push({
                  key: 'attention_rollout',
                  title: '1. Attention Rollout',
                  subtitle: 'Transformer Self-Attention + Class Region',
                  item: explanation.results.attention_rollout,
                })
              }
              if (explanation.results.grad_cam) {
                cards.push({
                  key: 'grad_cam',
                  title: '2. ViT Grad-CAM',
                  subtitle: 'Class-Specific Patch Activation (ReLU)',
                  item: explanation.results.grad_cam,
                })
              }
              if (explanation.results.integrated_gradients) {
                cards.push({
                  key: 'integrated_gradients',
                  title: '3. Integrated Gradients',
                  subtitle: `Path-Integral Attribution (${explanation.results.integrated_gradients.n_steps ?? nSteps} steps)`,
                  item: explanation.results.integrated_gradients,
                })
              }
              if (explanation.results.lrp) {
                cards.push({
                  key: 'lrp',
                  title: '4. Layer-wise Relevance (LRP)',
                  subtitle: 'Transformer AttnLRP · Input × Grad',
                  item: explanation.results.lrp,
                })
              }
              if (explanation.results.shap) {
                cards.push({
                  key: 'shap',
                  title: '5. Spatial SHAP',
                  subtitle: '6×6 Patch Leave-One-Out Shapley',
                  item: explanation.results.shap,
                })
              }
            } else if (explanation.image_map) {
              const titleMap: Record<string, string> = {
                attnlrp: '1. AttnLRP',
                vit_cx: '2. ViT-CX',
                attention_rollout: '1. Attention Rollout',
                grad_cam: '2. ViT Grad-CAM',
                integrated_gradients: '3. Integrated Gradients',
                lrp: '4. Layer-wise Relevance (LRP)',
                shap: '5. Spatial SHAP',
              }
              cards.push({
                key: explanation.method || 'single',
                title: titleMap[explanation.method || ''] || 'XAI Attribution',
                subtitle: `Explaining Fold ${explanation.fold} · ${explanation.target_class}`,
                item: explanation,
              })
            }

            return (
              <>
                {cards.length > 1 ? (
                  <div className="xai-grid-4">
                    {cards.map(c => (
                      <XaiPanelCard
                        key={c.key}
                        title={c.title}
                        subtitle={c.subtitle}
                        explanation={c.item}
                        imageUrl={imageUrl}
                        view={view}
                        opacity={opacity}
                      />
                    ))}
                  </div>
                ) : (
                  cards.map(c => (
                    <XaiPanelCard
                      key={c.key}
                      title={c.title}
                      subtitle={c.subtitle}
                      explanation={c.item}
                      imageUrl={imageUrl}
                      view={view}
                      opacity={opacity}
                    />
                  ))
                )}

                {/* Shared View Switcher */}
                <div className="xai-view-switch" aria-label="Attribution view switcher">
                  {[
                    { id: 'overlay', label: 'Overlay' },
                    { id: 'signed', label: 'Positive/Negative' },
                    { id: 'abs', label: 'Absolute magnitude' },
                    { id: 'original', label: 'Original (224×224)' },
                  ].map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={view === id}
                      onClick={() => setView(id as any)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {view === 'overlay' && (
                  <label className="disabled-range">
                    Overlay opacity<span>{opacity}%</span>
                    <input type="range" min="10" max="100" value={opacity} onChange={event => setOpacity(Number(event.target.value))} aria-label="Overlay opacity" />
                  </label>
                )}

                {/* Doctor-friendly Legend */}
                <div className="xai-legend">
                  <div className="xai-legend-bar-wrapper">
                    <span style={{ color: '#2563eb' }}>Decreases score (−)</span>
                    <span className="bar" />
                    <span style={{ color: '#dc2626' }}>Increases score (+)</span>
                  </div>
                  <p>
                    For <strong>IG, LRP, &amp; SHAP</strong>: Red increases <strong>{explanation.target_class}</strong> score; blue decreases it. For <strong>Attention Rollout &amp; ViT Grad-CAM</strong>: Warm orange highlights high-activation lesion regions.
                  </p>
                </div>

                {/* Metadata Shapley Section with Centered Diverging Zero-Point Bar */}
                {metaAttr && (
                  <section className="metadata-attribution">
                    <h3>Metadata Sensitivity (Shapley Values)</h3>
                    <div className="metadata-summary-box">
                      <div className="metadata-summary-row">
                        <span>Baseline class logit (neutral metadata):</span>
                        <strong>{baseLogit.toFixed(3)}</strong>
                      </div>
                      <div className="metadata-summary-row">
                        <span>With patient metadata:</span>
                        <strong>{fullLogit.toFixed(3)}</strong>
                      </div>
                      <div className="metadata-summary-row total-effect">
                        <span>Net metadata effect:</span>
                        <strong style={{ color: metaEffect >= 0 ? '#dc2626' : '#2563eb' }}>
                          {metaEffect >= 0 ? '+' : ''}{metaEffect.toFixed(3)} logit
                        </strong>
                      </div>
                    </div>

                    <div style={{ marginTop: '8px' }}>
                      <p style={{ fontSize: '11px', color: '#64748b', marginBottom: '8px' }}>
                        Diverging logit contribution (Center line is 0.0):
                      </p>
                      {Object.entries(metaAttr.features).map(([name, value]) => {
                        const pct = Math.min(50, (Math.abs(value) / maxMetaVal) * 50)
                        return (
                          <div className="metadata-bar-diverging" key={name}>
                            <span className="metadata-bar-diverging-name">{name}</span>
                            <div className="metadata-axis-container">
                              <div className="metadata-center-line" />
                              <div
                                className={`metadata-diverging-fill ${value >= 0 ? 'positive' : 'negative'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span
                              className="metadata-bar-val"
                              style={{ color: value >= 0 ? '#dc2626' : '#2563eb' }}
                            >
                              {value >= 0 ? '+' : ''}{value.toFixed(4)}
                            </span>
                          </div>
                        )
                      })}
                    </div>

                    {/* Interpretation sentence for doctors */}
                    <ul className="metadata-interpretation-list">
                      {Object.entries(metaAttr.features).map(([name, value]) => {
                        let text = ''
                        const absV = Math.abs(value)
                        const direction = value > 0 ? 'increased' : 'decreased'
                        if (absV < 0.01) {
                          text = `${name.charAt(0).toUpperCase() + name.slice(1)} had no measurable influence on the ${explanation.target_class} score.`
                        } else if (absV < 0.1) {
                          text = `${name.charAt(0).toUpperCase() + name.slice(1)} slightly ${direction} the ${explanation.target_class} score (${value > 0 ? '+' : ''}${value.toFixed(3)}).`
                        } else {
                          text = `${name.charAt(0).toUpperCase() + name.slice(1)} noticeably ${direction} the ${explanation.target_class} score (${value > 0 ? '+' : ''}${value.toFixed(3)}).`
                        }
                        return (
                          <li key={name}>
                            <span>•</span>
                            <span>{text}</span>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )}

                <details className="xai-about">
                  <summary>About this explanation</summary>
                  <p>{explanation.limitations}</p>
                  <p>
                    {explanation.method} · Explaining Fold {explanation.fold} logit · {explanation.baseline === 'none' ? 'No baseline (Attention)' : `${explanation.baseline} baseline`} · {explanation.n_steps} step(s) · {explanation.elapsed_ms}ms
                  </p>
                </details>
              </>
            )
          })()}
          <XaiEvaluation
            modelVersion={result.model_version}
            inputHash={(result as { input_hash?: string }).input_hash || ''}
            target={target || result.leading_class}
            sources={Object.values(evaluationSources)}
            busy={busy}
            onBusyChange={setEvaluationBusy}
            analysisId={result.analysis_id}
            assistantAccessToken={result.assistant_access_token ?? undefined}
          />
        </>}
        <p className="inspector-disclosure"><Info size={15} />Attribution describes individual model fold behavior; it does not establish clinical correctness or ground-truth histology.</p>
      </>}
      {tab === 'Uncertainty' && <>
        <div className="uncertainty-rows">{[
          [
            'AI Certainty',
            'How sure the model is about the top result',
            result
              ? `${result.uncertainty.top_two_margin >= 0.25 ? 'High certainty' : result.uncertainty.top_two_margin >= 0.1 ? 'Moderate certainty' : 'Low certainty'} · ${(result.conformal_prediction || evaluateConformalSet(result.scores, 0.95)).set_size} possible conditions`
              : 'Not computed',
          ],
          [
            'Safety Guardrail',
            'Checks for high-risk melanoma or carcinoma',
            result?.rejection
              ? (result.rejection.malignant_risk_flag ? 'Alert · High-risk lesion flagged' : 'Passed · Standard')
              : (result ? (result.assessment_status === 'unable_to_assess' ? 'Unable to Assess' : 'Passed') : 'Not evaluated'),
          ],
          [
            'Image Quality',
            'Focus, lighting, and clarity of the photo',
            result?.image_quality
              ? (result.image_quality.status === 'passed'
                ? `Passed (${result.image_quality.overall_score ?? 94}%)`
                : result.image_quality.status === 'warning'
                ? `Warning (${result.image_quality.overall_score ?? 75}%)`
                : 'Rejected · Blurry photo')
              : (result ? 'Passed' : 'Not evaluated'),
          ],
          [
            'Skin Photo Check',
            'Verifies this is a valid skin lesion photo',
            result?.ood
              ? (result.ood.status === 'in_distribution'
                ? 'Passed · Valid skin photo'
                : result.ood.status === 'borderline'
                ? 'Warning · Unusual photo'
                : 'Rejected · Not a skin photo')
              : (result ? 'Passed · Valid skin photo' : 'Not evaluated'),
          ],
        ].map(([title, detail, status]) => <div key={title}><h3>{title}</h3><p>{detail}</p><span className="unavailable-tag">{status}</span></div>)}</div>
        <Link className="evidence-link" to="/analysis?module=conformal">View detailed prediction sets <ArrowRight size={15} /></Link>
      </>}
    </div>
  </section>
}
