import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import {
  ImagePlus,
  Upload,
  Square,
  Pencil,
  Undo2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Maximize,
  Trash2,
  ScanLine,
  Crop,
  AlertTriangle,
  CheckCircle2,
  Info,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import type { LocalImage } from './useLocalImage'
import { createRegionPreview, createExactModelPreview } from './useLocalImage'
import { clampPoint, regionBounds, computeModelInputGeometry, snapRegionToSquare } from './geometry'
import type { Point, Region } from './geometry'
import { useAnalysisSession } from '../AnalysisSession'
import { lesionLocations } from '../metadata'

interface Props {
  image: LocalImage | null
  loading: boolean
  error: string
  onFile: (file: File) => void
  onClear: () => void
  onStartClassification?: () => void
  isClassifying?: boolean
  hasStartedClassification?: boolean
}

export function ImageWorkspace({
  image,
  loading,
  error,
  onFile,
  onClear,
  onStartClassification,
  isClassifying = false,
  hasStartedClassification = false,
}: Props) {
  const input = useRef<HTMLInputElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const { patientName, setPatientName, patientId, setPatientId, age, setAge, sex, setSex, site, setSite, tool, setTool, region, setRegion, history, setHistory, zoom, setZoom, view, setView } = useAnalysisSession()
  const [draft, setDraft] = useState<Region | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [exactPreview, setExactPreview] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [modelScale, setModelScale] = useState<'fit' | 'native'>('fit')
  const [modelFilter, setModelFilter] = useState<'smooth' | 'pixelated'>('smooth')
  const [showClinicalGuide, setShowClinicalGuide] = useState(false)

  useEffect(() => { setDraft(null); setPreview(null); setExactPreview(null); setPreviewError('') }, [image])

  useEffect(() => {
    setPreviewError('')
    if (!image || !region) { setPreview(null); return }
    try { setPreview(createRegionPreview(image, region)) }
    catch { setPreview(null); setPreviewError('The selected input preview could not be created. Reset the region and try again.') }
  }, [image, region])

  useEffect(() => {
    if (!image) { setExactPreview(null); return }
    try {
      setExactPreview(createExactModelPreview(image, region))
    } catch {
      setExactPreview(null)
    }
  }, [image, region])

  function point(event: PointerEvent<SVGSVGElement>): Point | null {
    const matrix = svg.current?.getScreenCTM()
    if (!matrix || !image) return null
    const location = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return clampPoint(location, image.width, image.height)
  }
  function start(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || !image || view !== 'original') return
    const p = point(event); if (!p) return
    event.currentTarget.setPointerCapture(event.pointerId)
    setDraft({ kind: tool, points: [p, p] })
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    if (!draft) return
    const p = point(event); if (!p) return
    setDraft(previous => previous ? { ...previous, points: previous.kind === 'rectangle' ? [previous.points[0], p] : [...previous.points, p] } : null)
  }
  function end(event: PointerEvent<SVGSVGElement>) {
    if (!draft || !image) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    const p = point(event)
    const next = p ? { ...draft, points: draft.kind === 'rectangle' ? [draft.points[0], p] : [...draft.points, p] } : draft
    const bounds = regionBounds(next, image.width, image.height)
    if (bounds.width >= 2 && bounds.height >= 2) { setHistory(previous => [...previous, region]); setRegion(next) }
    setDraft(null)
  }
  function reset() { setHistory(previous => [...previous, region]); setRegion(null); setView('original'); setZoom(1) }
  const active = draft ?? region
  const bounds = image && active ? regionBounds(active, image.width, image.height) : null
  const path = active?.points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ') + (draft ? '' : ' Z')

  // Geometry calculation for Center-Crop preview
  const effectiveW = bounds ? bounds.width : (image?.width ?? 0)
  const effectiveH = bounds ? bounds.height : (image?.height ?? 0)
  const effectiveX = bounds ? bounds.x : 0
  const effectiveY = bounds ? bounds.y : 0
  const geom = computeModelInputGeometry(effectiveW, effectiveH)

  // Snap action helper
  const handleSnapToSquare = () => {
    if (!image) return
    const baseRegion: Region = region ?? {
      kind: 'rectangle',
      points: [{ x: 0, y: 0 }, { x: image.width, y: image.height }]
    }
    const snapped = snapRegionToSquare(baseRegion, image.width, image.height)
    setHistory(prev => [...prev, region])
    setRegion(snapped)
  }

  return <section className="clinical-image-panel" aria-label="Image workspace">
    <header className="clinical-panel-heading"><div><h2>Lesion image</h2></div></header>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose dermoscopic image" onChange={event => { const file = event.target.files?.[0]; if (file) onFile(file); event.target.value = '' }} />
    <div className="clinical-toolbar" aria-label="Image tools">
      <div className="tool-group"><button disabled={!image || view !== 'original'} aria-pressed={tool === 'rectangle'} className={tool === 'rectangle' ? 'selected' : ''} onClick={() => setTool('rectangle')}><Square size={16} />Rectangle</button><button disabled={!image || view !== 'original'} aria-pressed={tool === 'freehand'} className={tool === 'freehand' ? 'selected' : ''} onClick={() => setTool('freehand')}><Pencil size={16} />Freehand</button></div>
      <div className="tool-group compact"><button disabled={!history.length} aria-label="Undo region selection" title="Undo" onClick={() => { setRegion(history.at(-1) ?? null); setHistory(previous => previous.slice(0, -1)); setView('original') }}><Undo2 size={16} /></button><button disabled={!image} onClick={reset} aria-label="Reset selection and zoom" title="Reset"><RotateCcw size={16} /></button><span className="tool-divider" /><button disabled={!image || zoom <= 1 || view !== 'original'} aria-label="Zoom out" onClick={() => setZoom(value => Math.max(1, value - .5))}><ZoomOut size={16} /></button><button disabled={!image || zoom >= 4 || view !== 'original'} aria-label="Zoom in" onClick={() => setZoom(value => Math.min(4, value + .5))}><ZoomIn size={16} /></button><button disabled={!image || view !== 'original'} aria-label="Fit image" title="Fit image" onClick={() => setZoom(1)}><Maximize size={16} /></button></div>
    </div>
    <div className={`clinical-viewport ${dragOver ? 'is-dragging' : ''}`} onDragOver={event => { event.preventDefault(); setDragOver(true) }} onDragLeave={() => setDragOver(false)} onDrop={event => { event.preventDefault(); setDragOver(false); const file = event.dataTransfer.files[0]; if (file) onFile(file) }}>
      {image ? (
        <div className="clinical-viewport-inner">
          <div className="viewport-stage" style={view === 'model' ? { overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', padding: '16px', gap: '16px', width: '100%' } : undefined}>
            {view === 'model' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%', maxWidth: '820px' }}>
                {/* Hero Status Banner */}
                <div style={{
                  width: '100%',
                  background: geom.clippedPercentage > 0.5 ? '#fffbeb' : '#f0fdf4',
                  border: geom.clippedPercentage > 0.5 ? '1.5px solid #fde68a' : '1.5px solid #bbf7d0',
                  borderLeft: geom.clippedPercentage > 0.5 ? '5px solid #f59e0b' : '5px solid #16a34a',
                  borderRadius: '10px',
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    {geom.clippedPercentage > 0.5 ? (
                      <AlertTriangle size={22} style={{ color: '#d97706', flexShrink: 0 }} />
                    ) : (
                      <CheckCircle2 size={22} style={{ color: '#16a34a', flexShrink: 0 }} />
                    )}
                    <span style={{ fontSize: '16.5px', fontWeight: 700, color: geom.clippedPercentage > 0.5 ? '#9a3412' : '#14532d' }}>
                      {geom.clippedPercentage > 0.5
                        ? `Attention: ${geom.clippedPercentage}% of Selection Excluded by Window`
                        : 'Full Lesion Preserved · 100% Captured'}
                    </span>
                  </div>

                  <p style={{ margin: 0, fontSize: '14px', color: '#1e293b', lineHeight: 1.55 }}>
                    {geom.clippedPercentage > 0.5
                      ? `The vision model analyzes a fixed square frame. The margins (${geom.clippedPercentage}% of area) are cut off. Peripheral border structures in those excluded edges will NOT be seen by the model.`
                      : 'Your selection has a 1:1 square aspect ratio. The entire lesion and all peripheral margins enter the model without any edge loss.'}
                  </p>

                  {geom.clippedPercentage > 0.5 && (
                    <button
                      type="button"
                      onClick={handleSnapToSquare}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        marginTop: '4px',
                        background: '#008579',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '8px',
                        fontSize: '14.5px',
                        fontWeight: 650,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        boxShadow: '0 2px 4px rgba(0,133,121,0.2)',
                      }}
                    >
                      <Crop size={17} />
                      Auto-Fit Selection to Square (100% Coverage)
                    </button>
                  )}
                </div>

                {/* Two Columns: Exact Image Processed by Model & Diagnostic Framing Telemetry */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                  gap: '16px',
                  alignItems: 'start',
                  width: '100%',
                }}>
                  {/* Left Column: Exact Image Processed by Model */}
                  <div style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                  }}>
                    <h4 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, color: '#0f172a' }}>
                      Exact Image Processed by Model
                    </h4>

                    {/* Scale and Filter Button Group */}
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}>
                      <div className="image-view-switch" style={{ padding: '2px' }}>
                        <button
                          type="button"
                          className={modelScale === 'fit' ? 'selected' : ''}
                          onClick={() => setModelScale('fit')}
                          style={{ fontSize: '12.5px', padding: '4px 10px', fontWeight: modelScale === 'fit' ? 700 : 500 }}
                        >
                          Enlarge (300px)
                        </button>
                        <button
                          type="button"
                          className={modelScale === 'native' ? 'selected' : ''}
                          onClick={() => setModelScale('native')}
                          style={{ fontSize: '12.5px', padding: '4px 10px', fontWeight: modelScale === 'native' ? 700 : 500 }}
                        >
                          Actual 224px (1:1)
                        </button>
                      </div>

                      <div className="image-view-switch" style={{ padding: '2px' }}>
                        <button
                          type="button"
                          className={modelFilter === 'smooth' ? 'selected' : ''}
                          onClick={() => setModelFilter('smooth')}
                          style={{ fontSize: '12.5px', padding: '4px 10px', fontWeight: modelFilter === 'smooth' ? 700 : 500 }}
                        >
                          Smooth
                        </button>
                        <button
                          type="button"
                          className={modelFilter === 'pixelated' ? 'selected' : ''}
                          onClick={() => setModelFilter('pixelated')}
                          style={{ fontSize: '12.5px', padding: '4px 10px', fontWeight: modelFilter === 'pixelated' ? 700 : 500 }}
                        >
                          Raw Pixels
                        </button>
                      </div>
                    </div>

                    {/* Image positioned under the Size and Filter buttons */}
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '12px',
                      background: '#f8fafc',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                    }}>
                      <div style={{
                        width: modelScale === 'fit' ? '300px' : '224px',
                        height: modelScale === 'fit' ? '300px' : '224px',
                        minWidth: modelScale === 'fit' ? '300px' : '224px',
                        minHeight: modelScale === 'fit' ? '300px' : '224px',
                        maxWidth: modelScale === 'fit' ? '300px' : '224px',
                        maxHeight: modelScale === 'fit' ? '300px' : '224px',
                        flexShrink: 0,
                        background: '#090d16',
                        borderRadius: '8px',
                        overflow: 'hidden',
                        boxShadow: '0 3px 12px rgba(0,0,0,0.2)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1.5px solid #334155',
                        transition: 'width 0.2s, height 0.2s',
                      }}>
                        <img
                          src={exactPreview ?? image.src}
                          alt="Exact 224x224 Model Input"
                          style={{
                            width: '100%',
                            height: '100%',
                            imageRendering: modelFilter === 'pixelated' ? 'pixelated' : 'auto',
                            display: 'block',
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Diagnostic Framing Telemetry */}
                  <div style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                  }}>
                    <h4 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, color: '#0f172a' }}>
                      Diagnostic Framing Telemetry
                    </h4>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, 1fr)',
                      gap: '10px',
                    }}>
                      <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #edf2f7' }}>
                        <span style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#64748b', marginBottom: '4px' }}>Frame Size</span>
                        <strong style={{ fontSize: '16px', color: '#0f172a' }}>224 × 224 px</strong>
                      </div>
                      <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #edf2f7' }}>
                        <span style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#64748b', marginBottom: '4px' }}>Your Selection</span>
                        <strong style={{ fontSize: '16px', color: '#0f172a' }}>{effectiveW} × {effectiveH} px</strong>
                      </div>
                      <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #edf2f7' }}>
                        <span style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#64748b', marginBottom: '4px' }}>Lesion Covered</span>
                        <strong style={{ fontSize: '16px', color: geom.retainedPercentage >= 99 ? '#16a34a' : '#0f172a' }}>
                          {geom.retainedPercentage}%
                        </strong>
                      </div>
                      <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #edf2f7' }}>
                        <span style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#64748b', marginBottom: '4px' }}>Excluded Margins</span>
                        <strong style={{ fontSize: '15px', color: geom.clippedPercentage > 0.5 ? '#d97706' : '#16a34a' }}>
                          {geom.clippedPercentage}%
                        </strong>
                      </div>
                    </div>

                    {geom.clippedPercentage > 0.5 && (
                      <button
                        type="button"
                        onClick={handleSnapToSquare}
                        style={{
                          width: '100%',
                          padding: '10px 14px',
                          marginTop: '4px',
                          background: '#008579',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '8px',
                          fontSize: '14px',
                          fontWeight: 650,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          boxShadow: '0 2px 4px rgba(0,133,121,0.15)',
                        }}
                      >
                        <Crop size={16} />
                        Auto-Fit Selection to Square (100% Coverage)
                      </button>
                    )}
                  </div>
                </div>

                {/* Collapsible Clinical Explanation Note */}
                <div style={{
                  width: '100%',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  overflow: 'hidden',
                }}>
                  <button
                    type="button"
                    onClick={() => setShowClinicalGuide(prev => !prev)}
                    style={{
                      width: '100%',
                      padding: '12px 16px',
                      background: 'none',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      fontSize: '14px',
                      fontWeight: 650,
                      color: '#0f172a',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Info size={16} style={{ color: '#008579' }} />
                      Why should a doctor check this AI view?
                    </span>
                    {showClinicalGuide ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>

                  {showClinicalGuide && (
                    <div style={{ padding: '0 16px 14px 16px', fontSize: '13.5px', color: '#334155', lineHeight: 1.6, borderTop: '1px solid #f1f5f9' }}>
                      <p style={{ margin: '8px 0 0 0' }}>
                        Dermatological diagnosis relies heavily on <strong>Border Asymmetry</strong> and peripheral pigment structures (the <strong>ABCD rule</strong>). Preprocessing automatically center-crops inputs to a square frame. Checking this view ensures that center-crop preprocessing does not truncate critical lesion borders before running classification.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : view === 'crop' ? (
              <img className="region-preview" src={preview ?? image.src} alt="Selected region crop before model preprocessing" />
            ) : (
              <svg className="image-selection-canvas" ref={svg} viewBox={`${image.width * (1 - 1 / zoom) / 2} ${image.height * (1 - 1 / zoom) / 2} ${image.width / zoom} ${image.height / zoom}`} preserveAspectRatio="xMidYMid meet" aria-label="Image region selection canvas" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={() => setDraft(null)}>
                <image href={image.src} width={image.width} height={image.height} />
                {active && bounds && (active.kind === 'rectangle' ? <rect x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height} fill="#00968818" stroke="#009688" strokeWidth={2} vectorEffect="non-scaling-stroke" /> : <path d={path} fill="#00968818" stroke="#009688" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
                {/* Excluded Margins Shading & Model FOV guidelines (when clipping occurs) */}
                {geom.clippedPercentage > 0.5 && (
                  <>
                    {/* Orange-shaded excluded areas */}
                    {geom.clippedOrientation === 'horizontal' && (
                      <>
                        <rect x={effectiveX} y={effectiveY} width={geom.x} height={effectiveH} fill="#f59e0b30" stroke="none" />
                        <rect x={effectiveX + geom.x + geom.w} y={effectiveY} width={effectiveW - (geom.x + geom.w)} height={effectiveH} fill="#f59e0b30" stroke="none" />
                      </>
                    )}
                    {geom.clippedOrientation === 'vertical' && (
                      <>
                        <rect x={effectiveX} y={effectiveY} width={effectiveW} height={geom.y} fill="#f59e0b30" stroke="none" />
                        <rect x={effectiveX} y={effectiveY + geom.y + geom.h} width={effectiveW} height={effectiveH - (geom.y + geom.h)} fill="#f59e0b30" stroke="none" />
                      </>
                    )}
                    <rect
                      x={effectiveX + geom.x}
                      y={effectiveY + geom.y}
                      width={geom.w}
                      height={geom.h}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={2.5}
                      strokeDasharray="5 5"
                      vectorEffect="non-scaling-stroke"
                    />
                  </>
                )}
              </svg>
            )}
          </div>

          {/* Image size indicator row (Stacked vertically for clear clinical reading) */}
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '8px 14px',
            background: '#f8fafc',
            borderTop: '1px solid #e2e8f0',
            gap: '6px',
            width: '100%',
          }}>
            <div style={{ fontSize: '13px', color: '#475569', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span>Photo: {image.width} × {image.height} px</span>
              {bounds && <span style={{ color: '#008579' }}>· Selection: {bounds.width} × {bounds.height} px</span>}
            </div>
            {view === 'original' && geom.clippedPercentage > 0.5 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
                <span style={{ fontSize: '12.5px', color: '#b45309', fontWeight: 650, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <AlertTriangle size={14} />
                  {geom.clippedPercentage}% excluded
                </span>
                <button
                  type="button"
                  onClick={handleSnapToSquare}
                  style={{
                    fontSize: '12px',
                    fontWeight: 650,
                    padding: '3px 10px',
                    borderRadius: '6px',
                    background: '#fff7ed',
                    color: '#c2410c',
                    border: '1px solid #fdba74',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Crop size={13} />
                  Auto-Fit Square (1:1)
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="clinical-upload-empty">
          <div className="upload-icon"><ImagePlus size={29} strokeWidth={1.4} /></div>
          <h3>Your image, in focus.</h3>
          <p>Drop an image here, or choose a file.</p>
          <button className="button button--primary" onClick={() => input.current?.click()} disabled={loading}>
            <Upload size={16} />{loading ? 'Opening image…' : 'Choose image'}
          </button>
          <span>JPG, PNG or WebP · up to 20 MB</span>
        </div>
      )}
      {loading && image && <div className="image-loading" role="status">Opening image…</div>}
    </div>
    {(error || previewError) && <p role="alert" className="image-error">{error || previewError}</p>}
    <div className="clinical-viewer-footer">
      <div className="viewer-mode-actions">
        <div className="image-view-switch">
          <button className={view === 'original' ? 'selected' : ''} aria-pressed={view === 'original'} onClick={() => setView('original')}>
            Original photo
          </button>
          <button disabled={!image || (!!region && !preview)} className={view === 'crop' ? 'selected' : ''} aria-pressed={view === 'crop'} onClick={() => setView('crop')}>
            Selected crop
          </button>
          <button disabled={!image} className={view === 'model' ? 'selected' : ''} aria-pressed={view === 'model'} onClick={() => setView('model')} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span>AI View (224 × 224)</span>
            {geom.clippedPercentage > 0.5 && (
              <span style={{ fontSize: '11px', background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d', padding: '1px 6px', borderRadius: '999px', fontWeight: 700 }}>
                ⚠️ Margin alert
              </span>
            )}
          </button>
        </div>
        <button type="button" className="button button--secondary" onClick={onClear} disabled={!image && !loading}>
          <RotateCcw size={15} /> New analysis
        </button>
      </div>

      {image && (
        <div className="viewport-overlay-controls" role="region" aria-label="Image analysis actions">
          <button
            type="button"
            className="viewport-action-btn viewport-action-btn--secondary"
            onClick={() => input.current?.click()}
            disabled={loading}
            title="Upload another dermoscopic image"
          >
            <Upload size={15} />
            <span>Upload image</span>
          </button>

          <div className="patient-inputs patient-inputs--inline" role="group" aria-label="Patient details for classification">
            <label>Patient name<input name="patientName" type="text" maxLength={120} value={patientName} onChange={event => setPatientName(event.target.value)} placeholder="Full name" autoComplete="off" /></label>
            <label>Patient ID<input name="patientId" type="text" maxLength={40} value={patientId} onChange={event => setPatientId(event.target.value)} placeholder="PT-000123" autoComplete="off" /></label>
            <label>Age (years)<input type="number" min="0" max="120" step="1" value={age} onChange={event => setAge(event.target.value)} /></label>
            <label>Gender<select value={sex} onChange={event => setSex(event.target.value)}><option value="">Select gender</option><option value="male">Male</option><option value="female">Female</option></select></label>
            <label>Lesion location<select name="site" value={site} onChange={event => setSite(event.target.value)}>{lesionLocations.map(location => <option key={location.value} value={location.value}>{location.label}</option>)}</select></label>
          </div>

          <button
            type="button"
            className="viewport-action-btn viewport-action-btn--danger"
            onClick={onClear}
            title="Remove current image"
          >
            <Trash2 size={15} />
            <span>Remove</span>
          </button>

          <button
            type="button"
            className={`viewport-action-btn viewport-action-btn--primary ${isClassifying ? 'is-loading' : ''}`}
            onClick={onStartClassification}
            disabled={isClassifying}
            title={hasStartedClassification ? 'Re-run classification analysis' : 'Start classification analysis'}
          >
            {isClassifying ? (
              <>
                <span className="button-spinner" aria-hidden="true" />
                <span>Classifying…</span>
              </>
            ) : (
              <>
                <ScanLine size={15} />
                <span>{hasStartedClassification ? 'Re-run classification' : 'Start classification'}</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  </section>
}
