import { useState } from 'react'
import './probable-next-step.css'
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  ShieldAlert,
  Zap,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { ClassificationResult } from '../../services/classification'
import type { NextAction } from '../../services/assessments'

export function ProbableNextStepCard({ result }: { result: ClassificationResult }) {
  const navigate = useNavigate()
  const step = result.probable_next_step || result.clinical_next_step

  // Selected clinical checkboxes
  const [selectedChecks, setSelectedChecks] = useState<string[]>([])

  if (!step) return null

  // Check if any high-risk flag has been checked by clinician
  const hasCheckedHighRisk = selectedChecks.some(id => {
    const item = step.required_clinical_checks?.find(c => c.id === id)
    return item?.risk_weight === 'high'
  })

  // Dynamic clinical escalation
  const isEscalated = hasCheckedHighRisk && step.triage_urgency !== 'Urgent (2-Week Wait)'

  // Determine current active triage and action
  const currentTriage = isEscalated ? 'Urgent (2-Week Wait)' : step.triage_urgency
  const currentAction = isEscalated
    ? 'Urgent Dermatology Referral / Excision Biopsy (Escalated via Clinical Symptoms)'
    : step.action_label

  const mappedNextAction: NextAction = isEscalated
    ? 'biopsy_consideration'
    : (step.prefill_mapping?.next_action as NextAction) || 'dermatology_referral'

  const mappedTriage: 'Routine' | 'Priority' | 'Urgent' = isEscalated
    ? 'Urgent'
    : (step.prefill_mapping?.triage as 'Routine' | 'Priority' | 'Urgent') || 'Routine'

  function toggleCheck(id: string) {
    setSelectedChecks(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    )
  }

  function handleApplyToReport() {
    if (!step) return
    // Map selected check labels to ABCDE flags for report prefill
    const mappedAbcdeFlags = selectedChecks.map(id => {
      const item = step.required_clinical_checks?.find(c => c.id === id)
      return item ? item.label : id
    })

    const rationaleNote = [
      ...step.clinical_rationale,
      ...(isEscalated
        ? ['Clinician flagged high-risk symptoms: ' + mappedAbcdeFlags.join(', ')]
        : []),
    ].join('\n• ')

    navigate('/reports/new', {
      state: {
        prefill: {
          triage: mappedTriage,
          nextAction: mappedNextAction,
          abcdeFlags: mappedAbcdeFlags,
          followUpPlan: `${currentAction} (Guideline: ${step.guideline_citation})\n• ${rationaleNote}`,
          safetyNetAdvice: step.safety_net_advice,
        },
      },
    })
  }

  return (
    <div className="probable-next-step-card" aria-labelledby="probable-next-step-title">
      <div className="next-step-header">
        <div className="next-step-title-area">
          <div className="next-step-badge-row">
            <span className="next-step-eyebrow">
              <Zap size={14} className="accent-icon" />
              Clinical Decision Support (CDS)
            </span>
            <span
              className={`triage-badge triage-badge--${
                currentTriage.includes('Urgent')
                  ? 'urgent'
                  : currentTriage.includes('Priority')
                  ? 'priority'
                  : currentTriage.includes('Technical')
                  ? 'recheck'
                  : 'routine'
              }`}
            >
              {currentTriage.includes('Urgent') && <AlertTriangle size={13} />}
              {currentTriage.includes('Priority') && <Clock size={13} />}
              {currentTriage.includes('Technical') && <Camera size={13} />}
              {currentTriage.includes('Routine') && <CheckCircle2 size={13} />}
              {currentTriage}
            </span>
          </div>
          <h3 id="probable-next-step-title">{currentAction}</h3>
        </div>

        <button
          type="button"
          className="button button--primary next-step-apply-btn"
          onClick={handleApplyToReport}
          title="Apply this recommended next action to Doctor Report"
        >
          <FileText size={15} />
          <span>Apply to Report</span>
          <ArrowRight size={14} />
        </button>
      </div>

      {/* Dynamic escalation banner when doctor checks high-risk symptoms */}
      {isEscalated && (
        <div className="next-step-escalation-banner" role="alert">
          <ShieldAlert size={16} />
          <div>
            <strong>Dynamic Clinical Escalation Active</strong>
            <p>
              Reported clinical evolution / symptom flags elevate this case to an urgent 2-week wait referral or biopsy consideration.
            </p>
          </div>
        </div>
      )}

      {/* Rationale and Evidence Section */}
      <div className="next-step-body">
        <div className="next-step-section">
          <h4>Clinical Rationale & Model Evidence</h4>
          <ul className="next-step-rationale-list">
            {step.clinical_rationale.map((reason, index) => (
              <li key={index}>
                <span className="bullet-point">•</span>
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Interactive Clinical History / ABCDE Checklist */}
        <div className="next-step-section next-step-checklist-section">
          <div className="checklist-heading">
            <h4>Missing Clinical Information Checklist</h4>
            <span className="checklist-subtext">Check observed signs to dynamically refine triage</span>
          </div>

          <div className="next-step-checklist-grid">
            {step.required_clinical_checks.map(check => {
              const isChecked = selectedChecks.includes(check.id)
              return (
                <label
                  key={check.id}
                  className={`next-step-check-item ${isChecked ? 'is-checked' : ''} ${
                    check.risk_weight === 'high' ? 'is-high-risk' : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleCheck(check.id)}
                  />
                  <span className="check-label">{check.label}</span>
                  {check.risk_weight === 'high' && (
                    <span className="risk-weight-tag" title="High clinical concern">
                      High Risk
                    </span>
                  )}
                </label>
              )
            })}
          </div>
        </div>
      </div>

      {/* Guideline Citation Footer */}
      <div className="next-step-footer">
        <div className="next-step-guideline">
          <BookOpen size={14} />
          <span>
            <strong>Guideline Reference:</strong> {step.guideline_citation}
          </span>
        </div>
        <div className="next-step-disclaimer">
          Decision support guidance only. Qualified clinician judgment and local referral protocols govern care.
        </div>
      </div>
    </div>
  )
}
