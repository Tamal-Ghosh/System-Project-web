import { SegmentationPanel } from './SegmentationPanel'
import { useRef } from 'react'
import { FileText } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ImageWorkspace } from './image/ImageWorkspace'
import { useAnalysisSession } from './AnalysisSession'
import { AnalysisInspector } from './AnalysisInspector'

export function ImageAnalysisWorkspace() {
  const {
    image, loading, error, load, clear, setPatientName, setPatientId, age, setAge, sex, setSex, site, setSite,
    result, analysisImage, isClassifying, classificationError: requestError, startClassification, cancelClassification,
  } = useAnalysisSession()
  const resultsRef = useRef<HTMLDivElement>(null)

  async function handleStartClassification() {
    const ok = await startClassification()
    if (ok) requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }

  return <div className="clinical-analysis-page clinical-analysis-page--stacked">
    <ImageWorkspace image={image} loading={loading} error={error} onFile={load}
      onClear={() => { clear(); setPatientName(''); setPatientId(''); setAge(''); setSex(''); setSite('unknown') }} onStartClassification={handleStartClassification}
      onCancelClassification={cancelClassification}
      isClassifying={isClassifying} hasStartedClassification={!!result} />
    {isClassifying && <p role="status">Running model analysis…</p>}
    {requestError && <p className="image-error" role="alert">{requestError}</p>}
    {result && <div ref={resultsRef} className="classification-reveal-container"><AnalysisInspector hasImage={!!image} result={result} image={analysisImage} age={age} sex={sex} site={site} /></div>}
    {image && <SegmentationPanel image={image} />}
    {result && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}><Link to="/reports/new" className="button button--primary"><FileText size={16} />Make Report</Link></div>}
  </div>
}
