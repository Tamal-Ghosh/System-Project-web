import { forgetAssistantCase, rememberAssistantCase, restoreAssistantCase } from '../../services/assistant'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocalImage } from './image/useLocalImage'
import { analyzeStability, type ClassificationResult, type StabilityResult } from '../../services/classification'
import { regionBounds, type Region } from './image/geometry'

function useSessionState() {
  const source = useLocalImage()
  const [patientName, setPatientName] = useState('')
  const [patientId, setPatientId] = useState('')
  const [age, setAge] = useState('')
  const [sex, setSex] = useState('')
  const [site, setSite] = useState('unknown')
  const [result, setResult] = useState<ClassificationResult | null>(null)
  const [analysisImage, setAnalysisImage] = useState<Blob | undefined>()
  const [reportImageSnapshot, setReportImageSnapshot] = useState<string | null>(null)
  const [stabilityResult, setStabilityResult] = useState<StabilityResult | null>(null)
  const [stabilityBusy, setStabilityBusy] = useState(false)
  const [stabilityError, setStabilityError] = useState('')
  const [stabilityMode, setStabilityMode] = useState<'fast' | 'ensemble'>('fast')
  const [stabilityStartedAt, setStabilityStartedAt] = useState<number | null>(null)
  const stabilityController = useRef<AbortController | null>(null)
  const [classificationStage, setClassificationStage] = useState<'idle' | 'preparing' | 'classifying'>('idle')
  const [xaiStage, setXaiStage] = useState('')
  const [hasXai, setHasXai] = useState(false)
  const [assistantCase, setAssistantCase] = useState<ClassificationResult | null>(null)
  const [assistantRestoring, setAssistantRestoring] = useState(false)
  const [assistantRestoreError, setAssistantRestoreError] = useState('')
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const assistantRestore = useRef<AbortController | null>(null)
  const inputVersion = useRef(0)
  const [tool, setTool] = useState<'rectangle' | 'freehand'>('rectangle')
  const [region, setRegion] = useState<Region | null>(null)
  const [history, setHistory] = useState<(Region | null)[]>([])
  const [zoom, setZoom] = useState(1)
  const [view, setView] = useState<'original' | 'crop' | 'model'>('original')
  useEffect(() => {
    stabilityController.current?.abort()
    stabilityController.current = null
    setRegion(null); setHistory([]); setZoom(1); setView('original')
    setStabilityResult(null); setStabilityBusy(false); setStabilityError(''); setStabilityStartedAt(null)
  }, [source.image])
  const previousInput = useRef([source.image, region, patientName, patientId, age, sex, site])
  useEffect(() => {
    const next = [source.image, region, patientName, patientId, age, sex, site]
    if (next.every((value, index) => value === previousInput.current[index])) return
    previousInput.current = next
    inputVersion.current++
    assistantRestore.current?.abort()
    setAssistantCase(null); setAssistantRestoreError(''); setAssistantRestoring(false); setResult(null); setAnalysisImage(undefined); setReportImageSnapshot(null); setClassificationStage('idle'); setXaiStage(''); setHasXai(false)
    forgetAssistantCase()
  }, [source.image, region, patientName, patientId, age, sex, site])
  useEffect(() => {
    if (!result) return
    inputVersion.current++
    assistantRestore.current?.abort(); setAssistantRestoring(false)
    setHasXai(Boolean((result as { xai?: unknown }).xai))
    setAssistantCase(result); setAssistantRestoreError(''); rememberAssistantCase(result)
  }, [result])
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

  return {
    ...source,
    assistantCase, assistantRestoring, assistantRestoreError,
    retryAssistantRestore: () => setRestoreAttempt(value => value + 1),
    patientName, setPatientName, patientId, setPatientId, age, setAge, sex, setSex, site, setSite,
    result, setResult, analysisImage, setAnalysisImage, reportImageSnapshot, setReportImageSnapshot,
    classificationStage, setClassificationStage, xaiStage, setXaiStage, hasXai, setHasXai,
    stabilityResult, setStabilityResult,
    stabilityBusy, stabilityError,
    stabilityMode, setStabilityMode,
    stabilityStartedAt,
    runStabilityAudit,
    tool, setTool, region, setRegion, history, setHistory, zoom, setZoom, view, setView,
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
