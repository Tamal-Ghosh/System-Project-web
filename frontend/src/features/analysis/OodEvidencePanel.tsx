import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Info,
  CheckCircle2,
  XCircle,
} from 'lucide-react'
import { useAnalysisSession } from './AnalysisSession'

const SIMPLE_BADGE_TEXT: Record<string, { title: string; pass: string; warn: string; fail: string }> = {
  domain: {
    title: 'Skin Photo Check',
    pass: 'Looks like a valid skin lesion photo.',
    warn: 'Unusual lighting or skin color.',
    fail: 'Does not look like a skin lesion photo.',
  },
  energy: {
    title: 'AI Familiarity',
    pass: 'Similar to cases the AI was trained on.',
    warn: 'Looks somewhat unusual to the AI.',
    fail: 'Unfamiliar image — outside AI training.',
  },
  anchor: {
    title: 'Diagnosis Clarity',
    pass: 'AI found a clear leading condition.',
    warn: 'AI is somewhat unsure between conditions.',
    fail: 'AI could not pick a clear diagnosis.',
  },
  ensemble: {
    title: 'Model Agreement',
    pass: 'All AI sub-models agree on the result.',
    warn: 'Sub-models show minor disagreement.',
    fail: 'Sub-models strongly disagree on this case.',
  },
}

export function OodEvidencePanel() {
  const { result } = useAnalysisSession()
  const ood = result?.ood

  return (
    <div className="ood-panel">
      {ood ? (
        <section className={`ood-case-card ood-case-card--${ood.status}`} aria-label="Domain & OOD check result">
          <div className="ood-case-header">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{ marginTop: '2px' }}>
                {ood.status === 'in_distribution' ? (
                  <ShieldCheck size={28} style={{ color: '#16a34a' }} />
                ) : ood.status === 'borderline' ? (
                  <AlertTriangle size={28} style={{ color: '#ca8a04' }} />
                ) : (
                  <ShieldAlert size={28} style={{ color: '#dc2626' }} />
                )}
              </div>
              <div>
                <h3>{ood.verdict_label}</h3>
                <p className="case-summary">{ood.summary}</p>
              </div>
            </div>
          </div>

          <div className="ood-score-badge">
            <span className="score-label">Domain Fit</span>
            <span className="score-value">{(ood.confidence_score * 100).toFixed(0)}%</span>
            <span className="score-sub">OOD Risk: {(ood.ood_score * 100).toFixed(0)}%</span>
          </div>

          <div className="ood-pillars-grid">
            {ood.badges.map(badge => {
              const simple = SIMPLE_BADGE_TEXT[badge.id]
              const title = simple?.title ?? badge.label
              const message = simple ? simple[badge.status] : badge.description
              return (
                <div key={badge.id} className={`ood-pillar-item ood-pillar-item--${badge.status}`}>
                  <div className="pillar-header">
                    <span className="pillar-status-icon">
                      {badge.status === 'pass' ? (
                        <CheckCircle2 size={16} style={{ color: '#16a34a' }} />
                      ) : badge.status === 'warn' ? (
                        <AlertTriangle size={16} style={{ color: '#ca8a04' }} />
                      ) : (
                        <XCircle size={16} style={{ color: '#dc2626' }} />
                      )}
                    </span>
                    <strong>{title}</strong>
                    <span className={`status-pill status-pill--${badge.status}`}>
                      {badge.status === 'pass' ? 'Passed' : badge.status === 'warn' ? 'Warning' : 'Failed'}
                    </span>
                  </div>
                  <p className="pillar-desc">{message}</p>
                </div>
              )
            })}
          </div>
        </section>
      ) : (
        <div className="ood-no-case-card">
          <Info size={20} />
          <div>
            <strong>No image analyzed yet.</strong>
            <p>Upload an image on the dashboard to check whether it matches the dermoscopic skin lesion domain.</p>
          </div>
        </div>
      )}
    </div>
  )
}
