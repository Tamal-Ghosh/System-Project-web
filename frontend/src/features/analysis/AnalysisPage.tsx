import { Crop, Activity, Layers } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { CropSensitivityPanel } from './CropSensitivityPanel'
import { ConformalPredictionPanel } from './ConformalPredictionPanel'
import { StabilityModuleView } from './StabilityModuleView'

const modules = [
  { id: 'crop', label: 'Crop sensitivity', icon: Crop, scope: 'Case-level experiment', description: 'Compare the selected-region prediction with the full-image prediction.', requirement: 'Requires a selected region and a completed classification for that region.' },
  { id: 'stability', label: 'Prediction stability', icon: Activity, scope: 'Case-level experiment', description: 'Inspect output changes across explicitly tested image variations.', requirement: 'Requires a connected inference service and a defined transformation protocol.' },
  { id: 'conformal', label: 'Prediction sets', icon: Layers, scope: 'Case-level experiment', description: '', requirement: 'Requires an evaluated conformal method and appropriate calibration data.' },
] as const

export function AnalysisPage() {
  const [params, setParams] = useSearchParams()
  const module = modules.find(item => item.id === params.get('module')) ?? modules[0]
  return (
    <div className="advanced-analysis-page" style={{ padding: '24px 28px', maxWidth: '1280px', margin: '0 auto' }}>
      <div
        className="evidence-tabs-shell"
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '10px',
          overflow: 'hidden',
          boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
        }}
      >
        <nav
          aria-label="Advanced analysis modules"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-start',
            gap: '32px',
            background: '#ffffff',
            borderBottom: '1px solid #e2e8f0',
            padding: '0 24px',
          }}
        >
          {modules.map(({ id, label, icon: Icon }) => {
            const isSelected = module.id === id
            return (
              <button
                type="button"
                key={id}
                aria-pressed={isSelected}
                aria-controls="advanced-content"
                onClick={() => setParams({ module: id })}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '9px',
                  padding: '16px 6px',
                  minHeight: '52px',
                  border: 'none',
                  borderBottom: isSelected ? '3px solid #008d80' : '3px solid transparent',
                  background: 'none',
                  fontSize: '16.5px',
                  fontWeight: isSelected ? 700 : 550,
                  color: isSelected ? '#007d72' : '#59708b',
                  cursor: 'pointer',
                  flex: 'none',
                  transition: 'color 0.15s ease, border-color 0.15s ease',
                }}
              >
                <Icon size={17} strokeWidth={1.8} />
                <span>{label}</span>
              </button>
            )
          })}
        </nav>
        <section id="advanced-content" className="advanced-content" aria-label={module.label} style={{ padding: '24px' }}>
          {module.id === 'crop' ? <CropSensitivityPanel /> : module.id === 'stability' ? <StabilityModuleView /> : <ConformalPredictionPanel />}
        </section>
      </div>
    </div>
  )
}
