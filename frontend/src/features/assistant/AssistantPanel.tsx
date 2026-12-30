import { useEffect, useRef, useState } from 'react'
import { Send, X, Bot, Maximize2, Minimize2, RotateCcw, BookOpen, ThumbsUp, ThumbsDown, Copy, Check, Reply, Square, Trash2 } from 'lucide-react'
import { useAnalysisSession } from '../analysis/AnalysisSession'
import { askAssistant, assistantHistory, rateAssistant, citationLinks } from '../../services/assistant'
import type { AssistantMessage, AssistantCitation } from '../../services/assistant'
import type { ClassificationResult } from '../../services/classification'

function Sources({ citations }: { citations: AssistantCitation[] }) {
  const unique = new Map<string, { title: string; heading: string }>()
  for (const citation of citations) for (const url of citationLinks(citation)) {
    if (!unique.has(url)) unique.set(url, { title: citation.source?.title || citation.heading || 'Reference', heading: citation.heading })
  }
  if (!unique.size) return null
  return <details className="assistant-sources"><summary><BookOpen size={14} />Sources ({unique.size})</summary><ol>{[...unique].map(([url, source]) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{source.title}</a>{source.heading !== source.title && <small>{source.heading}</small>}</li>)}</ol></details>
}

function Feedback({ result, messageId, text, onQuote }: { result: ClassificationResult; messageId: string; text: string; onQuote: (selected?: string) => void }) {
  const [rating, setRating] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [copied, setCopied] = useState(false)
  async function rate(value: 'helpful' | 'unhelpful') {
    if (busy || rating) return
    setBusy(true); setError('')
    try { await rateAssistant(result, messageId, value); setRating(value) }
    catch { setError('Feedback was not saved. Try again.') }
    finally { setBusy(false) }
  }
  async function copyText() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch { /* ignore clipboard errors */ }
  }
  function handleQuote() {
    const selected = window.getSelection()?.toString().trim() || ''
    onQuote(selected && text.includes(selected) ? selected : undefined)
  }
  return <div className="assistant-feedback">{rating ? <span className="assistant-feedback-saved">Feedback saved</span> : <>
    <button type="button" aria-label="Mark answer helpful" disabled={busy} onClick={() => rate('helpful')}><ThumbsUp size={13} />Helpful</button>
    <button type="button" aria-label="Mark answer not helpful" disabled={busy} onClick={() => rate('unhelpful')}><ThumbsDown size={13} />Not helpful</button>
  </>}
  <button type="button" aria-label="Quote and reply" onClick={handleQuote}><Reply size={13} />Quote</button>
  <button type="button" aria-label="Copy answer" onClick={copyText}>{copied ? <><Check size={13} />Copied</> : <><Copy size={13} />Copy</>}</button>
  {error && <span role="alert">{error}</span>}</div>
}

const XAI_STAGE_LABELS: Record<string, string> = {
  queued: 'Waiting in queue',
  attnlrp: 'Computing AttnLRP (Attention + Gradient)',
  vit_cx: 'Computing ViT-CX (Feature-Mask Perturbation)',
  integrated_gradients: 'Computing Integrated Gradients',
}

export function AssistantPanel({ visible = true, wide, onToggleWide, onClose }: { visible?: boolean; wide?: boolean; onToggleWide?: () => void; onClose?: () => void }) {
  const { assistantCase: result, assistantRestoring, assistantRestoreError, retryAssistantRestore, image, classificationStage, xaiStage, hasXai } = useAnalysisSession()
  const [conversationId, setConversationId] = useState<string>()
  const [question, setQuestion] = useState(''), [messages, setMessages] = useState<AssistantMessage[]>([])
  const [quoted, setQuoted] = useState<{ role: string; text: string } | null>(null)
  const [selectionPopup, setSelectionPopup] = useState<{ text: string; top: number; left: number } | null>(null)
  const panelRef = useRef<HTMLElement>(null)
  function handleSelectionChange() {
    const sel = window.getSelection()
    const clean = sel?.toString().trim() || ''
    if (clean.length >= 2 && log.current && panelRef.current && sel?.anchorNode && log.current.contains(sel.anchorNode) && sel.rangeCount > 0) {
      const rangeRect = sel.getRangeAt(0).getBoundingClientRect()
      const panelRect = panelRef.current.getBoundingClientRect()
      setSelectionPopup({
        text: clean,
        top: Math.max(8, rangeRect.top - panelRect.top - 34),
        left: Math.min(Math.max(12, rangeRect.left - panelRect.left), Math.max(12, panelRect.width - 110)),
      })
    } else {
      setSelectionPopup(null)
    }
  }
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [copiedTranscript, setCopiedTranscript] = useState(false)
  const [loading, setLoading] = useState(false), [historyError, setHistoryError] = useState(''), [reload, setReload] = useState(0)
  const request = useRef<AbortController | null>(null), log = useRef<HTMLDivElement>(null)
  const lastQuestion = useRef(''), composing = useRef(false)
  const usable = !!result?.assistant_access_token
  const visibleMessages = conversationId === result?.analysis_id ? messages : []
  useEffect(() => {
    setConversationId(result?.analysis_id)
    request.current?.abort(); setBusy(false); setQuestion(''); setQuoted(null); setMessages([]); setError(''); setHistoryError('')
    const controller = new AbortController()
    if (!result?.assistant_access_token) { setLoading(false); return () => controller.abort() }
    setLoading(true)
    assistantHistory(result, controller.signal).then(rows => {
      if (!Array.isArray(rows)) throw new Error('Invalid conversation history.')
      if (!controller.signal.aborted) setMessages(rows.flatMap(row => [
        { role: 'Doctor' as const, text: row.question },
        { role: 'Assistant' as const, text: row.response.answer, id: row.id, citations: row.response.citations || [], notice: row.response.notice },
      ]))
    }).catch(() => { if (!controller.signal.aborted) setHistoryError('Conversation history could not be loaded.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => { controller.abort(); request.current?.abort() }
  }, [result?.analysis_id, result?.assistant_access_token, reload])
  useEffect(() => {
    if (visible && log.current) log.current.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })
  }, [visible, messages, busy, error])
  function buildLocalStatusReply(clean: string): string | null {
    const isBangla = /[\u0980-\u09FF]/.test(clean)
    if (!result?.assistant_access_token) {
      if (classificationStage === 'preparing') {
        return isBangla
          ? 'ক্লাসিফিকেশন এখন চলছে — বর্তমান ধাপ: ছবি প্রস্তুত ও ক্রপ করা হচ্ছে। ফলাফল এলেই এখানে স্বয়ংক্রিয়ভাবে সংযুক্ত হবে।'
          : 'Classification is currently running — Stage: Preparing and cropping the lesion image. Results will connect here automatically once finished.'
      }
      if (classificationStage === 'classifying') {
        return isBangla
          ? 'ক্লাসিফিকেশন এখন চলছে — বর্তমান ধাপ: DermFM মডেল ইনফারেন্স এবং ছবির মান (IQA) যাচাই চলছে। কিছুক্ষণ অপেক্ষা করুন।'
          : 'Classification is currently running — Stage: Running DermFM model inference and image quality assessment. Please wait a moment.'
      }
      if (!image) {
        return isBangla
          ? 'এখনো কোনো ছবি আপলোড বা ক্লাসিফিকেশন করা হয়নি। আগে একটি লেশন ছবি আপলোড করে Classify চাপুন।'
          : 'No lesion image is uploaded yet, and classification has not been run. Please upload a lesion image and click Classify first.'
      }
      return isBangla
        ? 'এই ছবির জন্য ক্লাসিফিকেশন এখনো চালানো হয়নি। আগে Classify বাটনে ক্লিক করুন—ফলাফল এলেই আমি প্রেডিকশন, আনসার্টেন্টি ও XAI ব্যাখ্যা দিতে পারব।'
        : 'Classification has not been run yet for this image. Click Classify first—once complete, I can explain the prediction, uncertainty, and XAI.'
    }
    const asksAboutXai = /\b(xai|attnlrp|vit[- ]?cx|heatmap|saliency|explain|explanation|eval|evaluation|deletion|insertion)\b/i.test(clean) || /এক্সএআই|হিটম্যাপ|ব্যাখ্যা/.test(clean)
    if (xaiStage && asksAboutXai) {
      const stageLabel = XAI_STAGE_LABELS[xaiStage] || xaiStage
      return isBangla
        ? `XAI বিশ্লেষণ এখন চলছে — বর্তমান ধাপ: ${stageLabel}। এটি শেষ হলেই অ্যাট্রিবিউশন ম্যাপ ও মেট্রিকস ব্যাখ্যা করতে পারব।`
        : `XAI is currently running — Stage: ${stageLabel}. Once it completes, I will be able to explain the attribution map and metrics.`
    }
    return null
  }
  function stopGenerating() {
    request.current?.abort()
    setBusy(false)
  }
  function clearChat() {
    request.current?.abort()
    setBusy(false); setMessages([]); setError(''); setQuoted(null); setSelectionPopup(null)
  }
  async function copyTranscript() {
    if (!visibleMessages.length) return
    const header = result ? `Analysis ${result.analysis_id.slice(0, 8)} (${result.leading_class})\n\n` : ''
    const body = visibleMessages.map(m => `${m.role === 'Doctor' ? 'You' : 'Assistant'}: ${m.text}`).join('\n\n')
    try {
      await navigator.clipboard.writeText(header + body)
      setCopiedTranscript(true)
      window.setTimeout(() => setCopiedTranscript(false), 1800)
    } catch { /* ignore clipboard errors */ }
  }
  async function send(text = question, retry = false) {
    const clean = text.trim()
    if (!clean || busy || loading) return
    const activeQuote = retry ? null : quoted
    const payload = activeQuote ? `Regarding this message ("${activeQuote.text.slice(0, 280)}"): ${clean}` : clean
    const displayMsg = activeQuote ? `> "${activeQuote.text.slice(0, 140)}${activeQuote.text.length > 140 ? '…' : ''}"\n\n${clean}` : clean
    const localReply = retry ? null : buildLocalStatusReply(clean)
    if (localReply) {
      setError(''); setQuestion(''); setQuoted(null)
      setMessages(previous => [...previous, { role: 'Doctor', text: displayMsg }, { role: 'Assistant', text: localReply }])
      return
    }
    if (!result?.assistant_access_token) return
    const controller = new AbortController(); request.current = controller
    lastQuestion.current = payload; setBusy(true); setError(''); setQuestion(''); setQuoted(null)
    if (!retry) setMessages(previous => [...previous, { role: 'Doctor', text: displayMsg }])
    try {
      const answer = await askAssistant(payload, result, controller.signal)
      if (!controller.signal.aborted) setMessages(previous => [...previous, { role: 'Assistant', text: answer.text, id: answer.id, citations: answer.citations, notice: answer.notice }])
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'The answer could not be completed. Please retry.') }
    finally { if (!controller.signal.aborted) setBusy(false) }
  }
  return <section ref={panelRef} className="assistant-panel" style={{ position: 'relative' }} aria-label="DermaAssist">
    {selectionPopup && (
      <button
        type="button"
        className="assistant-selection-popover"
        style={{ top: selectionPopup.top, left: selectionPopup.left }}
        onMouseDown={e => e.preventDefault()}
        onClick={() => {
          setQuoted({ role: 'Selection', text: selectionPopup.text })
          setSelectionPopup(null)
          window.getSelection()?.removeAllRanges()
        }}
      >
        <Reply size={13} /> Quote
      </button>
    )}
    <header className="assistant-heading"><div className="assistant-title"><span className="assistant-avatar"><Bot size={21} /></span><div><h2>DermaAssist</h2><p>Review the result. Explore the evidence.</p></div></div><div className="assistant-heading-actions">
      {!!visibleMessages.length && <button type="button" className="icon-button" onClick={copyTranscript} aria-label="Copy chat summary" title="Copy chat summary">{copiedTranscript ? <Check size={16} /> : <Copy size={16} />}</button>}
      {!!visibleMessages.length && <button type="button" className="icon-button" onClick={clearChat} aria-label="Clear chat" title="Clear chat"><Trash2 size={16} /></button>}
      {onToggleWide && <button type="button" className="icon-button assistant-resize" onClick={onToggleWide} aria-label={wide ? 'Compact chat' : 'Expand chat'}>{wide ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>}
      {onClose && <button type="button" className="icon-button" onClick={onClose} aria-label="Close assistant"><X size={19} /></button>}
    </div></header>
    <div className="assistant-context">{result ? <>Current analysis <code>{result.analysis_id.slice(0,8)}</code><span>{result.leading_class}</span>{(result as { xai?: unknown }).xai || hasXai ? <span className="assistant-ctx-badge">XAI ✓</span> : xaiStage ? <span className="assistant-ctx-badge">XAI: {XAI_STAGE_LABELS[xaiStage] || xaiStage}…</span> : null}{(result as { xai_evaluation?: unknown }).xai_evaluation ? <span className="assistant-ctx-badge">Eval ✓</span> : null}{(result as { segmentation?: unknown }).segmentation ? <span className="assistant-ctx-badge">Mask ✓</span> : null}</> : classificationStage !== 'idle' ? <><span>Classification running</span><span className="assistant-ctx-badge">{classificationStage === 'preparing' ? 'Preparing image…' : 'Model inference…'}</span></> : assistantRestoring ? 'Restoring your conversation…' : image ? 'Ready · Classification not run yet' : 'No active analysis'}</div>
    <div ref={log} className="assistant-messages" role="log" aria-label="Chat messages" aria-live="polite" onMouseUp={handleSelectionChange} onKeyUp={handleSelectionChange}>
      {(loading || assistantRestoring) && <p className="assistant-loading" role="status">Loading conversation…</p>}
      {assistantRestoreError && <div className="assistant-recovery" role="alert"><p>{assistantRestoreError}</p><button type="button" onClick={retryAssistantRestore}>Retry saved conversation</button></div>}
      {!result && !assistantRestoring && !assistantRestoreError && !visibleMessages.length && <div className="assistant-empty"><Bot size={30} /><h3>{classificationStage !== 'idle' ? 'Classification is running' : 'Assistant ready'}</h3><p>{classificationStage === 'preparing' ? 'Stage: Preparing and cropping the lesion image…' : classificationStage === 'classifying' ? 'Stage: Running DermFM model inference & IQA…' : image ? 'Image loaded. Click Classify to analyze, or ask about the current status.' : 'Upload a lesion image and click Classify, or ask any question here.'}</p></div>}
      {result && !usable && <p role="status">This analysis has no assistant session. Run classification again to reconnect.</p>}
      {historyError && <div className="assistant-recovery" role="alert"><p>{historyError}</p><button type="button" onClick={() => setReload(value => value+1)}>Reload conversation</button></div>}
      {usable && !loading && !messages.length && <div className="assistant-empty"><h3>How can I help with this analysis?</h3><p>Ask about the model output or the available evidence.</p><div className="assistant-suggestions">{['Why this prediction?','Explain uncertainty','Check XAI & segmentation','Summarize in Bengali'].map(text => <button key={text} type="button" disabled={busy} onClick={() => send(text)}>{text}</button>)}</div></div>}
      {visibleMessages.map((message, index) => <article className={`assistant-bubble assistant-bubble--${message.role.toLowerCase()}`} key={`${result?.analysis_id}-${message.id || index}`}>
        <strong className="assistant-role">{message.role === 'Doctor' ? 'You' : 'Assistant'}</strong>
        {message.notice && <div className="assistant-reference-notice">{message.notice}</div>}
        <div className="assistant-answer">{message.text.split(/\n\s*\n/).map((paragraph, i) => <p key={i}>{paragraph}</p>)}</div>
        {!!message.citations?.length && <Sources citations={message.citations} />}
        {message.role === 'Assistant' && message.id && result && <Feedback result={result} messageId={message.id} text={message.text} onQuote={(selected) => setQuoted({ role: 'Assistant', text: selected || message.text })} />}
      </article>)}
      {busy && <div className="assistant-thinking" role="status"><span>Preparing your answer…</span><button type="button" className="assistant-stop-btn" onClick={stopGenerating}><Square size={11} />Stop</button></div>}
      {error && <div className="assistant-error" role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={() => send(lastQuestion.current,true)}><RotateCcw size={14} />Try again</button></div>}
    </div>
    {quoted && <div className="assistant-quote-bar"><div><strong>Replying to {quoted.role}</strong><span>{quoted.text}</span></div><button type="button" aria-label="Cancel quote" onClick={() => setQuoted(null)}><X size={14} /></button></div>}
    {usable && !!visibleMessages.length && <div className="assistant-quick-chips">{['Why this prediction?','Explain uncertainty','XAI & segmentation','Summarize in Bengali'].map(text => <button key={text} type="button" disabled={busy || loading} onClick={() => send(text)}>{text}</button>)}</div>}
    <form className="assistant-composer" onSubmit={event => { event.preventDefault(); send() }}><label className="sr-only" htmlFor="assistant-message">Message</label><textarea id="assistant-message" value={question} onChange={event => setQuestion(event.target.value)} disabled={loading || assistantRestoring} maxLength={2000} placeholder={usable ? 'Ask about this analysis…' : classificationStage === 'preparing' ? 'Classification running (preparing image)… Ask anything' : classificationStage === 'classifying' ? 'Classification running (model inference)… Ask anything' : 'Ask a question or check analysis status…'} rows={2} onCompositionStart={() => {composing.current=true}} onCompositionEnd={() => {composing.current=false}} onKeyDown={event => { if (event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !composing.current) { event.preventDefault(); send() } }} /><button type="submit" className="assistant-send" disabled={loading || assistantRestoring || busy || !question.trim()} aria-label="Send message"><Send size={18} /></button></form>
    <p className="assistant-service-note">Case-grounded assistant · Verify answers with the linked sources</p>
  </section>
}
