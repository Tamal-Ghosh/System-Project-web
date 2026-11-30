import { useState, useEffect } from 'react'
import {
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  Activity,
  Info,
  ArrowRight,
  ShieldCheck,
  Stethoscope,
  Camera,
  RotateCw,
  Sliders,
  UserCheck,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Sparkles
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAnalysisSession } from './AnalysisSession'

export function StabilityModuleView() {
  const {
    image,
    result: sessionResult,
    age, setAge,
    sex, setSex,
    site, setSite,
    stabilityResult,
    stabilityBusy: busy,
    stabilityError: error,
    stabilityMode: mode, setStabilityMode: setMode,
    stabilityStartedAt,
    runStabilityAudit: handleRunAudit,
  } = useAnalysisSession()

  const [elapsed, setElapsed] = useState(() =>
    busy && stabilityStartedAt ? Math.max(0, Math.floor((Date.now() - stabilityStartedAt) / 1000)) : 0
  )
  const [showGuide, setShowGuide] = useState(false)
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<'all' | 'photometric' | 'geometric' | 'noise' | 'metadata'>('all')

  useEffect(() => {
    if (!busy || !stabilityStartedAt) {
      setElapsed(0)
      return
    }
    setElapsed(Math.max(0, Math.floor((Date.now() - stabilityStartedAt) / 1000)))
    const timer = window.setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - stabilityStartedAt) / 1000)))
    }, 200)
    return () => window.clearInterval(timer)
  }, [busy, stabilityStartedAt])

  if (!image) {
    return (
      <>
        <h2 style={{ margin: 0 }}>Prediction stability</h2>
        <div className="advanced-unavailable" style={{ marginTop: 18 }}>
          <h3>No lesion image loaded in this session</h3>
          <p>Please upload a dermoscopic image in the Dashboard before running diagnostic prediction stability analysis.</p>
          <Link to="/dashboard" className="button button--primary" style={{ marginTop: 14 }}>
            Go to Dashboard <ArrowRight size={15} />
          </Link>
        </div>
      </>
    )
  }

  const domainConfig: Record<string, { label: string; icon: React.ReactNode; desc: string }> = {
    photometric: {
      label: 'Lighting & Exposure',
      icon: <Camera size={16} />,
      desc: 'Simulates darker room, bright flash, and high contrast conditions.'
    },
    geometric: {
      label: 'Camera Angle & Tilt',
      icon: <RotateCw size={16} />,
      desc: 'Simulates ±10° dermatoscope orientation and hand rotation.'
    },
    noise: {
      label: 'Focus & Sensor Clarity',
      icon: <Sliders size={16} />,
      desc: 'Simulates minor hand tremor blur and low-light sensor noise.'
    },
    metadata: {
      label: 'Patient Demographics Context',
      icon: <UserCheck size={16} />,
      desc: 'Checks if AI diagnosis is overly influenced by age or body site.'
    }
  }

  const filteredTests = stabilityResult?.perturbation_details.filter(t => {
    if (activeCategoryFilter === 'all') return true
    return t.category === activeCategoryFilter
  }) ?? []

  function getClinicalRecommendation(flips: number, score: number) {
    if (flips === 0 && score >= 85) {
      return 'Diagnostic prediction is highly robust. The AI diagnosis remained identical across all simulated photography conditions. Low likelihood of artifact-induced misclassification.'
    }
    if (flips === 0 && score >= 70) {
      return 'Diagnostic prediction shows moderate stability. While the primary diagnosis did not flip, minor confidence variations were observed under lighting or angle changes. Correlation with physical dermoscopy recommended.'
    }
    return 'Caution: Prediction shows sensitivity to photographic variations. Under one or more simulated changes, the model shifted diagnosis. Do NOT rely solely on this output; physical examination or biopsy advised.'
  }

  return (
    <div className="stability-container" style={{ marginTop: 0 }}>
      {/* Title + Compact Clinician Guide Toggle on Right */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>Prediction stability</h2>
        <button
          type="button"
          onClick={() => setShowGuide(!showGuide)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 12px',
            borderRadius: 9999,
            border: `1px solid ${showGuide ? '#99f6e4' : '#cbd5e1'}`,
            background: showGuide ? '#f0fdf9' : '#f8fafc',
            color: '#008579',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <HelpCircle size={14} />
          <span>Clinician Guide</span>
          {showGuide ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {showGuide && (
        <div className="stability-guide-box">
          <div className="stability-guide-content" style={{ marginTop: 0, paddingTop: 0, borderTop: 'none' }}>
            <div className="stability-guide-col">
              <strong style={{ color: '#047857', display: 'flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle2 size={14} /> Robust (Score &ge; 85%)
              </strong>
              <span>The AI diagnosis is firmly based on true lesion pathology. It does not waver when lighting or angle changes.</span>
            </div>
            <div className="stability-guide-col">
              <strong style={{ color: '#b45309', display: 'flex', alignItems: 'center', gap: 5 }}>
                <AlertTriangle size={14} /> Moderate (70% - 84%)
              </strong>
              <span>Minor probability fluctuations observed. Verify image focus and check lesion borders manually with a dermatoscope.</span>
            </div>
            <div className="stability-guide-col">
              <strong style={{ color: '#b91c1c', display: 'flex', alignItems: 'center', gap: 5 }}>
                <AlertOctagon size={14} /> Fragile (Diagnosis Flips)
              </strong>
              <span>Warning: The AI changed diagnosis (e.g. Malignant to Benign) under minor variation. Unsafe for autonomous reliance.</span>
            </div>
          </div>
        </div>
      )}

      {/* Active Diagnosis Pill */}
      {sessionResult && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 9,
            width: 'fit-content',
            padding: '8px 16px',
            borderRadius: 9999,
            background: 'linear-gradient(180deg, #f0fdf9 0%, #e6f6f3 100%)',
            border: '1px solid #99f6e4',
            color: '#065f46',
            fontSize: 13.5,
            fontWeight: 650,
            boxShadow: '0 1px 2px rgba(0, 133, 121, 0.08)',
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: '#008579',
              display: 'inline-block',
              flexShrink: 0,
            }}
          />
          <span>
            {sessionResult.leading_class}{' '}
            <span style={{ fontWeight: 500, color: '#047857' }}>
              ({((sessionResult.scores.find(s => s.label === sessionResult.leading_class)?.score ?? 0) * 100).toFixed(1)}% confidence)
            </span>
          </span>
        </div>
      )}

      {/* Interactive Controls Bar */}
      <div className="patient-inputs patient-inputs--inline" style={{ marginBottom: 4 }}>
        <label>
          Patient Age
          <input
            type="number"
            min="0"
            max="120"
            placeholder="45"
            value={age}
            onChange={e => setAge(e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          Sex
          <select value={sex || 'female'} onChange={e => setSex(e.target.value)} disabled={busy}>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </select>
        </label>
        <label>
          Lesion Site
          <select value={site || 'trunk'} onChange={e => setSite(e.target.value)} disabled={busy} name="site">
            <option value="trunk">Trunk / Torso</option>
            <option value="head_neck_face">Head / Neck / Face</option>
            <option value="upper_extremity">Upper extremity</option>
            <option value="lower_extremity">Lower extremity</option>
            <option value="hand">Hand</option>
            <option value="foot">Foot</option>
            <option value="genital">Genital</option>
            <option value="unknown">Unknown</option>
          </select>
        </label>
        <label>
          Test Protocol
          <select value={mode} onChange={e => setMode(e.target.value as 'fast' | 'ensemble')} disabled={busy}>
            <option value="fast">Standard (10 Tests · ~1s)</option>
            <option value="ensemble">Deep Ensemble (10 Tests · ~4s)</option>
          </select>
        </label>
        <button
          type="button"
          className="button button--primary"
          style={{ minHeight: 40, alignSelf: 'flex-end', display: 'flex', alignItems: 'center', gap: 6 }}
          onClick={handleRunAudit}
          disabled={busy}
        >
          {busy ? (
            <>
              <Activity size={16} className="spin-slow" />
              <span>Testing ({elapsed}s)…</span>
            </>
          ) : stabilityResult ? (
            <>
              <RotateCw size={15} />
              <span>Re-run Stress-Test</span>
            </>
          ) : (
            <>
              <ShieldCheck size={16} />
              <span>Run Diagnostic Stress-Test</span>
            </>
          )}
        </button>
      </div>

      {busy && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '8px 0', color: '#00796d', fontSize: 13 }}>
          <Activity size={18} className="spin-slow" />
          <span>Executing 10 clinical photography stress-tests on CPU ({mode} protocol)…</span>
        </div>
      )}

      {error && (
        <div className="inspector-disclosure text-red" style={{ margin: '8px 0' }}>
          <AlertOctagon size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Stability Results Presentation */}
      {stabilityResult && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Hero Diagnostic Card */}
          <div className={`stability-hero-card ${stabilityResult.status_tag}`}>
            <div className="stability-hero-header">
              <div>
                <span className="stability-hero-eyebrow">Diagnostic Reliability Score</span>
                <h3 className="stability-hero-score">{stabilityResult.overall_stability_score}%</h3>
              </div>
              <div className={`stability-verdict-badge ${stabilityResult.status_tag}`}>
                {stabilityResult.status_tag === 'robust' && <CheckCircle2 size={16} />}
                {stabilityResult.status_tag === 'moderate' && <AlertTriangle size={16} />}
                {stabilityResult.status_tag === 'fragile' && <AlertOctagon size={16} />}
                <span>
                  {stabilityResult.status_tag === 'robust' && 'HIGH CLINICAL RELIABILITY'}
                  {stabilityResult.status_tag === 'moderate' && 'MODERATE SENSITIVITY'}
                  {stabilityResult.status_tag === 'fragile' && 'FRAGILE - CAUTION ADVISED'}
                </span>
              </div>
            </div>

            {/* Clinician Recommendation Box */}
            <div className="stability-clinical-rec">
              <Stethoscope size={20} style={{ color: '#008579', flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Clinical Takeaway: </strong>
                {getClinicalRecommendation(stabilityResult.total_flips, stabilityResult.overall_stability_score)}
              </div>
            </div>

            {/* Quick Metrics Strip */}
            <div className="stability-stat-strip">
              <div>
                <span>Baseline Diagnosis</span>
                <strong>{stabilityResult.leading_class}</strong>
              </div>
              <div>
                <span>Original Confidence</span>
                <strong>{(stabilityResult.baseline_confidence * 100).toFixed(1)}%</strong>
              </div>
              <div>
                <span>Diagnostic Agreement</span>
                <strong style={{ color: stabilityResult.total_flips === 0 ? '#047857' : '#b91c1c' }}>
                  {stabilityResult.total_tests - stabilityResult.total_flips} / {stabilityResult.total_tests} Tests ({(((stabilityResult.total_tests - stabilityResult.total_flips) / stabilityResult.total_tests) * 100).toFixed(0)}%)
                </strong>
              </div>
              <div>
                <span>Diagnosis Flips</span>
                <strong style={{ color: stabilityResult.total_flips === 0 ? '#047857' : '#b91c1c' }}>
                  {stabilityResult.total_flips}
                </strong>
              </div>
              <div>
                <span>Execution Speed</span>
                <strong>{(stabilityResult.elapsed_ms / 1000).toFixed(2)}s (CPU)</strong>
              </div>
            </div>
          </div>

          {/* Clinical Testing Domains */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <h4 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: '#1e293b' }}>Clinical Testing Domains</h4>
              <span style={{ fontSize: 12, color: '#64748b' }}>Assesses resilience across 4 practical clinical challenges</span>
            </div>

            <div className="stability-cat-grid">
              {Object.entries(stabilityResult.category_breakdown).map(([catKey, cat]) => {
                const conf = domainConfig[catKey] || { label: catKey, icon: <Sparkles size={16} />, desc: '' }
                return (
                  <div className="stability-cat-card" key={catKey}>
                    <div className="stability-cat-top">
                      <div className="stability-cat-title">
                        <span style={{ color: '#008579' }}>{conf.icon}</span>
                        <span>{conf.label}</span>
                      </div>
                      <span className="stability-cat-score">{cat.score_pct}%</span>
                    </div>

                    <div className="stability-cat-desc">{conf.desc}</div>

                    <div className="stability-progress-bar">
                      <div
                        className={`stability-progress-fill ${cat.score_pct >= 85 ? 'good' : cat.score_pct >= 70 ? 'warn' : 'bad'}`}
                        style={{ width: `${Math.min(100, Math.max(0, cat.score_pct))}%` }}
                      />
                    </div>

                    <div className="stability-cat-footer">
                      <span>{cat.flip_count === 0 ? 'Consistent Diagnosis' : `${cat.flip_count} Flip${cat.flip_count > 1 ? 's' : ''}`}</span>
                      <span className={cat.is_robust ? 'tag-stable' : 'tag-alert'}>
                        {cat.is_robust ? 'Resilient' : 'Sensitive'}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Stress-Test Details Section */}
          <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 10, padding: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h4 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: '#1e293b' }}>
                  Individual Stress-Test Breakdown ({stabilityResult.perturbation_details.length} Tests)
                </h4>
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  Examine how the model responded to each specific image alteration
                </span>
              </div>

              {/* Filter Chips */}
              <div className="stability-filter-row" style={{ margin: 0 }}>
                <button
                  type="button"
                  className={`stability-filter-btn ${activeCategoryFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setActiveCategoryFilter('all')}
                >
                  All Tests ({stabilityResult.perturbation_details.length})
                </button>
                <button
                  type="button"
                  className={`stability-filter-btn ${activeCategoryFilter === 'photometric' ? 'active' : ''}`}
                  onClick={() => setActiveCategoryFilter('photometric')}
                >
                  Lighting (3)
                </button>
                <button
                  type="button"
                  className={`stability-filter-btn ${activeCategoryFilter === 'geometric' ? 'active' : ''}`}
                  onClick={() => setActiveCategoryFilter('geometric')}
                >
                  Angle & Tilt (2)
                </button>
                <button
                  type="button"
                  className={`stability-filter-btn ${activeCategoryFilter === 'noise' ? 'active' : ''}`}
                  onClick={() => setActiveCategoryFilter('noise')}
                >
                  Blur & Grain (2)
                </button>
                <button
                  type="button"
                  className={`stability-filter-btn ${activeCategoryFilter === 'metadata' ? 'active' : ''}`}
                  onClick={() => setActiveCategoryFilter('metadata')}
                >
                  Demographics (3)
                </button>
              </div>
            </div>

            <div className="stability-test-list" style={{ marginTop: 14 }}>
              {filteredTests.map(t => {
                const shiftPct = (t.confidence_shift * 100).toFixed(1)
                const isPositive = t.confidence_shift > 0
                const pertProb = t.top_prob_pert ?? t.orig_class_score_pert
                return (
                  <div className={`stability-test-row ${t.is_flipped ? 'flipped' : ''}`} key={t.id}>
                    <div className="stability-test-info">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong>{t.label}</strong>
                        {t.is_flipped && (
                          <span style={{ background: '#fee2e2', color: '#991b1b', fontSize: 11, fontWeight: 700, padding: '2px 6px', borderRadius: 4 }}>
                            DIAGNOSIS FLIPPED
                          </span>
                        )}
                      </div>
                      <span className="stability-test-desc">{t.description}</span>
                    </div>

                    <div className="stability-test-metrics">
                      <div className="stability-metric-col" style={{ alignItems: 'flex-start' }}>
                        <span>Predicted Class</span>
                        <strong style={{ color: t.is_flipped ? '#dc2626' : '#0f172a' }}>
                          {t.top_class_pert} ({(pertProb * 100).toFixed(1)}%)
                        </strong>
                      </div>

                      <div className="stability-metric-col">
                        <span>Confidence Change</span>
                        <strong
                          style={{
                            color: t.confidence_shift < -0.05 ? '#dc2626' : isPositive ? '#047857' : '#334155'
                          }}
                        >
                          {isPositive ? '+' : ''}{shiftPct}%
                        </strong>
                      </div>

                      <div className="stability-metric-col">
                        <span>Feature Match</span>
                        <strong>{(t.cosine_similarity * 100).toFixed(1)}%</strong>
                      </div>

                      <div className="stability-metric-col">
                        <span className={t.is_flipped ? 'pill-flipped' : 'pill-stable'}>
                          {t.is_flipped ? (
                            <>
                              <AlertOctagon size={13} />
                              <span>Shifted to {t.top_class_pert}</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 size={13} />
                              <span>Stable</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Clinical Disclosures */}
          <div style={{ marginTop: 4 }}>
            {stabilityResult.limitations.map(lim => (
              <p className="inspector-disclosure" key={lim} style={{ margin: '6px 0' }}>
                <Info size={15} style={{ flexShrink: 0 }} />
                <span>{lim}</span>
              </p>
            ))}
            <p className="inspector-disclosure" style={{ margin: '6px 0', color: '#64748b' }}>
              <Stethoscope size={15} style={{ flexShrink: 0 }} />
              <span>
                <strong>Clinical Safety Notice:</strong> Stress-testing evaluates computational invariance under simulated photographic variations. It does not replace pathology, dermoscopy biopsy, or clinical judgment.
              </span>
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
