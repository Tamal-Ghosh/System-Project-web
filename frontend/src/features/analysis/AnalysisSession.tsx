import { forgetAssistantCase, rememberAssistantCase, restoreAssistantCase } from '../../services/assistant'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocalImage } from './image/useLocalImage'
import {
  analyzeStability,
  classify,
  requestCurrentXaiEvaluation,
  requestExplanation,
  type ClassificationResult,
  type ExplanationResponse,
  type StabilityResult,
} from '../../services/classification'
import { segmentLesion, segmentationStatus, type SegmentationStatus } from '../../services/segmentation'
import { regionBounds, type Region } from './image/geometry'

const SESSION_STORAGE_KEY = 'dermascope_active_session_v1'

interface SavedSessionData {
  patientName?: string
  patientId?: string
  age?: string
  sex?: string
  site?: string
  region?: Region | null
  result?: ClassificationResult | null
  reportImageSnapshot?: string | null
  stabilityResult?: StabilityResult | null
  inspectorTab?: string
  xaiExplanation?: ExplanationResponse | null
  xaiTarget?: string
  xaiOpacity?: number
  xaiView?: 'overlay' | 'signed' | 'abs' | 'original'
  xaiEvaluationSources?: Record<string, ExplanationResponse>
  xaiEvalData?: unknown | null
  cropFullImageResult?: ClassificationResult | null
  imageDataUrl?: string
  imageName?: string
  imageType?: string
  analysisImageDataUrl?: string
  segMaskDataUrl?: string
  segVisible?: boolean
}

function readSavedSession(): SavedSessionData | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as SavedSessionData) : null
  } catch {
    return null
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Failed to read blob'))
    reader.readAsDataURL(blob)
  })
}

function useSessionState() {
  const initialSaved = useRef<SavedSessionData | null | undefined>(undefined)
  if (initialSaved.current === undefined) initialSaved.current = readSavedSession()
  const saved = initialSaved.current

  const source = useLocalImage()
  const restoringImageRef = useRef(Boolean(saved?.imageDataUrl))
  const [imageDataUrl, setImageDataUrl] = useState<string>(saved?.imageDataUrl || '')
  const [analysisImageDataUrl, setAnalysisImageDataUrl] = useState<string>(saved?.analysisImageDataUrl || '')
  const [segMaskDataUrl, setSegMaskDataUrl] = useState<string>(saved?.segMaskDataUrl || '')
  const [patientName, setPatientName] = useState(saved?.patientName || '')
  const [patientId, setPatientId] = useState(saved?.patientId || '')
  const [age, setAge] = useState(saved?.age || '')
  const [sex, setSex] = useState(saved?.sex || '')
  const [site, setSite] = useState(saved?.site || 'unknown')
  const [result, setResult] = useState<ClassificationResult | null>(saved?.result ?? null)
  const [analysisImage, setAnalysisImage] = useState<Blob | undefined>()
  const [reportImageSnapshot, setReportImageSnapshot] = useState<string | null>(saved?.reportImageSnapshot ?? null)
  const [stabilityResult, setStabilityResult] = useState<StabilityResult | null>(saved?.stabilityResult ?? null)
  const [stabilityBusy, setStabilityBusy] = useState(false)
  const [stabilityError, setStabilityError] = useState('')
  const [stabilityMode, setStabilityMode] = useState<'fast' | 'ensemble'>('fast')
  const [stabilityStartedAt, setStabilityStartedAt] = useState<number | null>(null)
  const stabilityController = useRef<AbortController | null>(null)
  const [classificationStage, setClassificationStage] = useState<'idle' | 'preparing' | 'classifying'>('idle')
  const [isClassifying, setIsClassifying] = useState(false)
  const [classificationError, setClassificationError] = useState('')
  const classificationController = useRef<AbortController | null>(null)
  const [cropFullImageResult, setCropFullImageResult] = useState<ClassificationResult | null>(saved?.cropFullImageResult ?? null)
  const [cropWorking, setCropWorking] = useState(false)
  const [cropError, setCropError] = useState('')
  const cropController = useRef<AbortController | null>(null)
  const [xaiStage, setXaiStage] = useState('')
  const [hasXai, setHasXai] = useState(Boolean(saved?.xaiExplanation))
  const [inspectorTab, setInspectorTab] = useState(saved?.inspectorTab || 'Classification')
  const [xaiExplanation, setXaiExplanation] = useState<ExplanationResponse | null>(saved?.xaiExplanation ?? null)
  const [xaiBusy, setXaiBusy] = useState(false)
  const [xaiMessage, setXaiMessage] = useState('')
  const [xaiTarget, setXaiTarget] = useState(saved?.xaiTarget || '')
  const [xaiFold, setXaiFold] = useState('0')
  const [xaiOpacity, setXaiOpacity] = useState(saved?.xaiOpacity ?? 65)
  const [xaiView, setXaiView] = useState<'overlay' | 'signed' | 'abs' | 'original'>(saved?.xaiView || 'overlay')
  const [xaiStartedAt, setXaiStartedAt] = useState(0)
  const [xaiEvaluationSources, setXaiEvaluationSources] = useState<Record<string, ExplanationResponse>>(saved?.xaiEvaluationSources ?? {})
  const xaiController = useRef<AbortController | null>(null)
  const [xaiEvalData, setXaiEvalData] = useState<unknown | null>(saved?.xaiEvalData ?? null)
  const [xaiEvalBusy, setXaiEvalBusy] = useState(false)
  const [xaiEvalStage, setXaiEvalStage] = useState('')
  const [xaiEvalError, setXaiEvalError] = useState('')
  const [xaiEvalBaseline, setXaiEvalBaseline] = useState('blur')
  const xaiEvalController = useRef<AbortController | null>(null)
  const [segStatus, setSegStatus] = useState<SegmentationStatus | null>(null)
  const [segHasMask, setSegHasMask] = useState(false)
  const [segVisible, setSegVisible] = useState(false)
  const [segBusy, setSegBusy] = useState(false)
  const [segMessage, setSegMessage] = useState('')
  const [segDisplay, setSegDisplay] = useState<'overlay' | 'binary'>('overlay')
  const [segTool, setSegTool] = useState<'view' | 'paint' | 'erase'>('view')
  const [segBrush, setSegBrush] = useState(24)
  const [segOpacity, setSegOpacity] = useState(45)
  const [segRevision, setSegRevision] = useState(0)
  const segMaskCanvas = useRef<HTMLCanvasElement>(document.createElement('canvas'))
  const segOriginalMask = useRef<ImageData | null>(null)
  const segUndo = useRef<ImageData[]>([])
  const segController = useRef<AbortController | null>(null)
  const segGeneration = useRef(0)
  const [assistantCase, setAssistantCase] = useState<ClassificationResult | null>(null)
  const [assistantRestoring, setAssistantRestoring] = useState(false)
  const [assistantRestoreError, setAssistantRestoreError] = useState('')
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const assistantRestore = useRef<AbortController | null>(null)
  const inputVersion = useRef(0)
  const [tool, setTool] = useState<'rectangle' | 'freehand'>('rectangle')
  const [region, setRegion] = useState<Region | null>(saved?.region ?? null)
  const [roiSource, setRoiSource] = useState<'manual' | 'segmentation'>('manual')
  const [history, setHistory] = useState<(Region | null)[]>([])
  const [zoom, setZoom] = useState(1)
  const [view, setView] = useState<'original' | 'crop' | 'model'>('original')

  useEffect(() => {
    const s = initialSaved.current
    if (!s?.imageDataUrl) return
    fetch(s.imageDataUrl)
      .then(r => r.blob())
      .then(blob => {
        source.load(new File([blob], s.imageName || 'lesion.png', { type: s.imageType || blob.type || 'image/png' }))
      })
      .catch(() => { restoringImageRef.current = false })
    if (s.analysisImageDataUrl) {
      fetch(s.analysisImageDataUrl)
        .then(r => r.blob())
        .then(blob => setAnalysisImage(blob))
        .catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (restoringImageRef.current) {
      if (!source.image) return
      restoringImageRef.current = false
      previousInput.current = [source.image, region, patientName, patientId, age, sex, site]
      const check = new AbortController()
      segMaskCanvas.current.width = source.image.width
      segMaskCanvas.current.height = source.image.height
      segmentationStatus(check.signal).then(setSegStatus).catch(() => {
        if (!check.signal.aborted) setSegMessage('Segmentation runtime is unavailable.')
      })
      const savedMask = initialSaved.current?.segMaskDataUrl
      if (savedMask) {
        const img = new Image()
        img.onload = () => {
          const ctx = segMaskCanvas.current.getContext('2d')
          if (ctx) {
            ctx.clearRect(0, 0, source.image!.width, source.image!.height)
            ctx.drawImage(img, 0, 0, source.image!.width, source.image!.height)
            segOriginalMask.current = ctx.getImageData(0, 0, source.image!.width, source.image!.height)
            setSegHasMask(true)
            setSegVisible(initialSaved.current?.segVisible ?? true)
            setSegRevision(n => n + 1)
          }
        }
        img.src = savedMask
      }
      return () => { check.abort() }
    }
    stabilityController.current?.abort()
    stabilityController.current = null
    setRegion(null); setHistory([]); setZoom(1); setView('original')
    setStabilityResult(null); setStabilityBusy(false); setStabilityError(''); setStabilityStartedAt(null)
    const check = new AbortController(); segController.current?.abort(); segGeneration.current++
    segUndo.current = []; segOriginalMask.current = null
    setSegDisplay('overlay'); setSegTool('view'); setSegStatus(null); setSegBusy(false); setSegMessage(''); setSegVisible(false); setSegHasMask(false); setSegMaskDataUrl('')
    if (source.image) {
      blobToDataUrl(source.image.file).then(setImageDataUrl).catch(() => {})
      segMaskCanvas.current.width = source.image.width
      segMaskCanvas.current.height = source.image.height
      segmentationStatus(check.signal).then(setSegStatus).catch(() => {
        if (!check.signal.aborted) setSegMessage('Segmentation runtime is unavailable.')
      })
    } else {
      setImageDataUrl('')
    }
    return () => { check.abort() }
  }, [source.image])

  const previousInput = useRef([source.image, region, patientName, patientId, age, sex, site])
  useEffect(() => {
    if (restoringImageRef.current) return
    const next = [source.image, region, patientName, patientId, age, sex, site]
    if (next.every((value, index) => value === previousInput.current[index])) return
    previousInput.current = next
    inputVersion.current++
    assistantRestore.current?.abort()
    classificationController.current?.abort()
    cropController.current?.abort()
    xaiController.current?.abort()
    xaiEvalController.current?.abort()
    setAssistantCase(null); setAssistantRestoreError(''); setAssistantRestoring(false); setResult(null); setAnalysisImage(undefined); setReportImageSnapshot(null); setClassificationStage('idle'); setIsClassifying(false); setClassificationError(''); setXaiStage(''); setHasXai(false)
    setCropFullImageResult(null); setCropWorking(false); setCropError('')
    setXaiExplanation(null); setXaiBusy(false); setXaiMessage(''); setXaiEvaluationSources({}); setXaiTarget('')
    setXaiEvalData(null); setXaiEvalBusy(false); setXaiEvalStage(''); setXaiEvalError('')
    forgetAssistantCase()
  }, [source.image, region, patientName, patientId, age, sex, site])

  useEffect(() => {
    if (!result) return
    inputVersion.current++
    assistantRestore.current?.abort(); setAssistantRestoring(false)
    setHasXai(Boolean((result as { xai?: unknown }).xai))
    setXaiTarget(prev => prev || result.leading_class)
    setAssistantCase(result); setAssistantRestoreError(''); rememberAssistantCase(result)
  }, [result])

  useEffect(() => {
    if (!source.image && !result) return
    const payload: SavedSessionData = {
      patientName, patientId, age, sex, site, region, result, reportImageSnapshot,
      stabilityResult, inspectorTab, xaiExplanation, xaiTarget, xaiOpacity, xaiView,
      xaiEvaluationSources, xaiEvalData, cropFullImageResult,
      imageDataUrl, imageName: source.image?.name, imageType: source.image?.file.type,
      analysisImageDataUrl, segMaskDataUrl, segVisible,
    }
    try { sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload)) } catch { /* Ignore quota errors */ }
  }, [
    source.image, imageDataUrl, analysisImageDataUrl, segMaskDataUrl, segVisible,
    patientName, patientId, age, sex, site, region, result, reportImageSnapshot,
    stabilityResult, inspectorTab, xaiExplanation, xaiTarget, xaiOpacity, xaiView,
    xaiEvaluationSources, xaiEvalData, cropFullImageResult,
  ])

  useEffect(() => {
    if (!analysisImage) { setAnalysisImageDataUrl(''); return }
    blobToDataUrl(analysisImage).then(setAnalysisImageDataUrl).catch(() => {})
  }, [analysisImage])

  useEffect(() => {
    if (!segHasMask) { setSegMaskDataUrl(''); return }
    try { setSegMaskDataUrl(segMaskCanvas.current.toDataURL('image/png')) } catch { /* Ignore */ }
  }, [segHasMask, segRevision])

  function clearSession() {
    restoringImageRef.current = false
    try { sessionStorage.removeItem(SESSION_STORAGE_KEY) } catch { /* Ignore */ }
    setImageDataUrl(''); setAnalysisImageDataUrl(''); setSegMaskDataUrl('')
    source.clear()
  }

  useEffect(() => {
    const controller = new AbortController(), version = inputVersion.current
    assistantRestore.current = controller
    setAssistantRestoring(true); setAssistantRestoreError('')
    restoreAssistantCase(controller.signal).then(saved => {
      if (!controller.signal.aborted && version === inputVersion.current) setAssistantCase(saved)
    }).catch(() => {
      if (!controller.signal.aborted) setAssistantRestoreError('The saved conversation could not be restored. Please retry.')
    }).finally(() => { if (!controller.signal.aborted) setAssistantRestoring(false) })
    return () => controller.abort()
  }, [restoreAttempt])

  async function runStabilityAudit() {
    if (!source.image || stabilityBusy) return
    const activeAge = age.trim() !== '' ? Number(age) : 45
    const activeSex = sex || 'female'
    const activeSite = site || 'trunk'

    const activeController = new AbortController()
    stabilityController.current?.abort()
    stabilityController.current = activeController

    setStabilityBusy(true)
    setStabilityError('')
    setStabilityStartedAt(Date.now())

    try {
      const bounds = region
        ? regionBounds(region, source.image.width, source.image.height)
        : { x: 0, y: 0, width: source.image.width, height: source.image.height }
      const canvas = document.createElement('canvas')
      canvas.width = bounds.width
      canvas.height = bounds.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Could not initialize canvas.')
      ctx.drawImage(source.image.element, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Failed to create image blob.'))), 'image/png')
      })

      if (activeController.signal.aborted) return

      const response = await analyzeStability(
        blob,
        activeAge,
        activeSex,
        activeSite,
        stabilityMode,
        activeController.signal
      )

      if (activeController.signal.aborted) return
      setStabilityResult(response)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setStabilityError(err instanceof Error ? err.message : 'Diagnostic stress-test failed.')
    } finally {
      if (stabilityController.current === activeController) {
        setStabilityBusy(false)
        setStabilityStartedAt(null)
      }
    }
  }

  async function startClassification(): Promise<boolean> {
    const img = source.image
    if (!img || isClassifying) return false
    const missingFields: string[] = []
    if (patientName.trim() === '') missingFields.push('Patient name')
    if (patientId.trim() === '') missingFields.push('Patient ID')
    if (age.trim() === '') missingFields.push('Age')
    if (!sex) missingFields.push('Gender')
    if (missingFields.length > 0) {
      setClassificationError(`Please fill in: ${missingFields.join(', ')}.`); return false
    }
    if (patientName.trim().length < 2) {
      setClassificationError('Enter the patient name using at least 2 characters.'); return false
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(patientId.trim())) {
      setClassificationError('Enter a patient ID using 3–40 letters, numbers, hyphens or underscores.'); return false
    }
    const effectiveAge = Number(age)
    if (!Number.isFinite(effectiveAge) || effectiveAge < 0 || effectiveAge > 120) {
      setClassificationError('Enter an age between 0 and 120.'); return false
    }
    const effectiveSex = sex
    const effectiveSite = site || 'unknown'
    const active = new AbortController()
    classificationController.current?.abort(); classificationController.current = active
    setIsClassifying(true); setClassificationStage('preparing'); setClassificationError(''); setResult(null); setAnalysisImage(undefined)
    try {
      const bounds = region ? regionBounds(region, img.width, img.height) : { x: 0, y: 0, width: img.width, height: img.height }
      const canvas = document.createElement('canvas')
      canvas.width = bounds.width; canvas.height = bounds.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Could not prepare the selected image.')
      context.drawImage(img.element, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not prepare image.')), 'image/png'))
      if (active.signal.aborted) return false
      setClassificationStage('classifying')
      const response = await classify(blob, effectiveAge, effectiveSex, effectiveSite, active.signal)
      if (active.signal.aborted) return false
      const maxEdge = 720, scale = Math.min(1, maxEdge / Math.max(canvas.width, canvas.height))
      const snapshot = document.createElement('canvas')
      snapshot.width = Math.max(1, Math.round(canvas.width * scale)); snapshot.height = Math.max(1, Math.round(canvas.height * scale))
      const sctx = snapshot.getContext('2d')
      if (sctx) { sctx.drawImage(canvas, 0, 0, snapshot.width, snapshot.height); setReportImageSnapshot(snapshot.toDataURL('image/jpeg', .82)) }
      setAnalysisImage(blob); setResult(response)
      return true
    } catch (failure) {
      if (!active.signal.aborted) setClassificationError(failure instanceof Error ? failure.message : 'Classification failed. Please retry.')
      return false
    } finally {
      if (classificationController.current === active) { setIsClassifying(false); setClassificationStage('idle') }
    }
  }

  function cancelClassification() {
    classificationController.current?.abort()
    setIsClassifying(false)
    setClassificationStage('idle')
  }

  async function runCropComparison() {
    const img = source.image
    if (!img || !region || !result || cropWorking) return
    const active = new AbortController()
    cropController.current?.abort(); cropController.current = active
    setCropWorking(true); setCropError(''); setCropFullImageResult(null)
    try {
      const effectiveAge = age.trim() === '' ? 50 : Number(age)
      const response = await classify(img.file, effectiveAge, sex || 'female', site || 'unknown', active.signal)
      if (!active.signal.aborted) setCropFullImageResult(response)
    } catch (failure) {
      if (!active.signal.aborted) setCropError(failure instanceof Error ? failure.message : 'The comparison could not be completed. Please retry.')
    } finally {
      if (cropController.current === active) { cropController.current = null; setCropWorking(false) }
    }
  }

  async function runXaiExplanation() {
    if (!analysisImage || !result || xaiBusy || xaiEvalBusy) return
    const controller = new AbortController()
    xaiController.current?.abort()
    xaiController.current = controller
    setXaiBusy(true); setXaiMessage(''); setXaiExplanation(null); setXaiStartedAt(Date.now()); setXaiStage('queued')
    try {
      const targetClass = xaiTarget || result.leading_class
      setXaiStage('attnlrp')
      const res = await requestExplanation({
        image: analysisImage,
        age: age.trim() ? Number(age) : result.metadata.age,
        sex: sex || result.metadata.sex || 'unknown',
        site: site || result.metadata.site || 'unknown',
        targetClass,
        fold: Number(xaiFold),
        method: 'attnlrp',
        baseline: 'blur',
        nSteps: 6,
        includeMetadata: true,
        signal: controller.signal,
        analysisId: result.analysis_id,
        assistantAccessToken: result.assistant_access_token ?? undefined,
      }, (s) => setXaiStage(s))
      if (res.status === 'unavailable') {
        setXaiMessage(res.reason === 'busy' ? 'Explanation service is busy. Please try again.' : `Explanation unavailable: ${res.reason ?? 'unknown reason'}`)
        return
      }
      if (res.input_hash !== result.input_hash) {
        setXaiMessage('Explanation does not match current analysis.')
        return
      }
      setXaiExplanation(res)
      setXaiEvaluationSources(prev => ({ ...prev, attnlrp: res }))
      setXaiFold(String(res.fold ?? xaiFold))
      if (res.status === 'ok' && res.image_map?.data) {
        setHasXai(true)
        try {
          localStorage.setItem(
            `xai_evidence_${result.analysis_id}`,
            JSON.stringify({
              method: res.method || 'attnlrp',
              targetClass: res.target_class || targetClass,
              maskData: res.image_map.data,
            })
          )
        } catch { /* Ignore storage quota errors */ }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setXaiMessage(err instanceof Error ? err.message : 'Explanation request failed.')
    } finally {
      if (xaiController.current === controller) {
        setXaiBusy(false)
        setXaiStage('')
      }
    }
  }

  function cancelXaiExplanation() {
    xaiController.current?.abort()
    setXaiBusy(false)
    setXaiStage('')
  }

  async function runXaiEvaluation(sourceJobIds: string[], modelVersion: string, inputHash: string, targetClass: string) {
    if (!sourceJobIds.length || xaiEvalBusy || xaiBusy) return
    const control = new AbortController()
    xaiEvalController.current?.abort()
    xaiEvalController.current = control
    setXaiEvalData(null); setXaiEvalError(''); setXaiEvalBusy(true); setXaiEvalStage('Waiting for model')
    try {
      const value = await requestCurrentXaiEvaluation({
        sourceJobIds,
        modelVersion,
        inputHash,
        target: targetClass,
        signal: control.signal,
        analysisId: result?.analysis_id,
        assistantAccessToken: result?.assistant_access_token ?? undefined,
      }, setXaiEvalStage) as { model_version?: string; input_hash?: string; target_class?: string; status?: string }
      if (control.signal.aborted) return
      if (value.model_version !== modelVersion || value.input_hash !== inputHash || value.target_class !== targetClass || value.status !== 'complete') {
        throw new Error('Numerical results do not match this image, metadata or target.')
      }
      setXaiEvalData(value)
    } catch (reason) {
      if (!control.signal.aborted) setXaiEvalError(reason instanceof Error ? reason.message : 'Evaluation failed.')
    } finally {
      if (xaiEvalController.current === control) setXaiEvalBusy(false)
    }
  }

  function cancelXaiEvaluation() {
    xaiEvalController.current?.abort()
    setXaiEvalBusy(false)
    setXaiEvalStage('Cancelled')
  }

  async function runSegmentation(): Promise<boolean> {
    const img = source.image
    if (!img || segBusy || img.width * img.height > 4_000_000 || !segStatus || segStatus.status === 'unavailable') return false
    if (segHasMask) { setSegVisible(value => !value); return false }
    const current = ++segGeneration.current
    const controller = new AbortController()
    segController.current = controller
    setSegBusy(true); setSegMessage('')
    try {
      const input = document.createElement('canvas')
      input.width = img.width; input.height = img.height
      input.getContext('2d')!.drawImage(img.element, 0, 0)
      const blob = await new Promise<Blob>((resolve, reject) => input.toBlob(value => value ? resolve(value) : reject(Error('Cannot prepare image.')), 'image/png'))
      if (controller.signal.aborted) return false
      const response = await segmentLesion(blob, controller.signal, { site, analysisId: result?.analysis_id, assistantAccessToken: result?.assistant_access_token ?? undefined })
      if (controller.signal.aborted || current !== segGeneration.current) return false
      if (response.width !== img.width || response.height !== img.height) throw Error('Mask dimensions do not match the input image.')
      if (response.status !== 'ok') { setSegMessage(response.reason); return false }
      const decoded = new Image(); decoded.src = `data:image/png;base64,${response.mask_png}`; await decoded.decode()
      if (controller.signal.aborted || current !== segGeneration.current) return false
      const context = segMaskCanvas.current.getContext('2d')!
      context.clearRect(0, 0, img.width, img.height); context.drawImage(decoded, 0, 0)
      const pixels = context.getImageData(0, 0, img.width, img.height)
      let area = 0
      for (let i = 0; i < pixels.data.length; i += 4) {
        const inside = pixels.data[i] > 127 && pixels.data[i + 3] > 0
        pixels.data[i] = 0; pixels.data[i + 1] = 166; pixels.data[i + 2] = 145; pixels.data[i + 3] = inside ? 255 : 0
        if (inside) area++
      }
      context.putImageData(pixels, 0, 0)
      segOriginalMask.current = context.getImageData(0, 0, img.width, img.height)
      segUndo.current = []
      setSegHasMask(true); setSegVisible(true); setSegRevision(n => n + 1)
      if (!area) setSegMessage('No mask pixels were proposed. This does not rule out a skin condition.')
      return true
    } catch (err) {
      if (!controller.signal.aborted) setSegMessage(err instanceof Error ? err.message : 'Segmentation failed.')
      return false
    } finally {
      if (current === segGeneration.current) setSegBusy(false)
    }
  }

  return {
    ...source,
    clear: clearSession,
    assistantCase, assistantRestoring, assistantRestoreError,
    retryAssistantRestore: () => setRestoreAttempt(value => value + 1),
    patientName, setPatientName, patientId, setPatientId, age, setAge, sex, setSex, site, setSite,
    result, setResult, analysisImage, setAnalysisImage, reportImageSnapshot, setReportImageSnapshot,
    classificationStage, setClassificationStage, isClassifying, classificationError, startClassification, cancelClassification,
    cropFullImageResult, cropWorking, cropError, runCropComparison,
    xaiStage, setXaiStage, hasXai, setHasXai,
    inspectorTab, setInspectorTab,
    xaiExplanation, xaiBusy, xaiMessage, xaiTarget, setXaiTarget, xaiFold, xaiOpacity, setXaiOpacity, xaiView, setXaiView, xaiStartedAt,
    xaiEvaluationSources, runXaiExplanation, cancelXaiExplanation,
    xaiEvalData, setXaiEvalData, xaiEvalBusy, xaiEvalStage, xaiEvalError, setXaiEvalError, xaiEvalBaseline, setXaiEvalBaseline,
    runXaiEvaluation, cancelXaiEvaluation,
    segStatus, segHasMask, segVisible, setSegVisible, segBusy, segMessage, segDisplay, setSegDisplay,
    segTool, setSegTool, segBrush, setSegBrush, segOpacity, setSegOpacity, segRevision, setSegRevision,
    segMaskCanvas, segOriginalMask, segUndo, runSegmentation,
    stabilityResult, setStabilityResult,
    stabilityBusy, stabilityError,
    stabilityMode, setStabilityMode,
    stabilityStartedAt,
    runStabilityAudit,
    tool, setTool, region, setRegion, roiSource, setRoiSource, history, setHistory, zoom, setZoom, view, setView,
  }
}

const AnalysisSessionContext = createContext<ReturnType<typeof useSessionState> | null>(null)
export function AnalysisSessionProvider({ children }: { children: ReactNode }) {
  const session = useSessionState()
  return <AnalysisSessionContext.Provider value={session}>{children}</AnalysisSessionContext.Provider>
}
export function useAnalysisSession() {
  const session = useContext(AnalysisSessionContext)
  if (!session) throw new Error('AnalysisSessionProvider is required.')
  return session
}
