import { ScanLine, Download, MousePointer2, Paintbrush, Eraser, Undo2, RotateCcw, Layers, Contrast, Eye, EyeOff, ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import './segmentation.css'
import type { LocalImage } from './image/useLocalImage'
import { useAnalysisSession } from './AnalysisSession'

export function SegmentationPanel({ image }: { image: LocalImage }) {
  const {
    result,
    segStatus: status, segHasMask: hasMask, segVisible: visible, setSegVisible: setVisible,
    segBusy: busy, segMessage: message, segDisplay: display, setSegDisplay: setDisplay,
    segTool: tool, setSegTool: setTool, segBrush: brush, setSegBrush: setBrush,
    segOpacity: opacity, setSegOpacity: setOpacity, segRevision: revision, setSegRevision: setRevision,
    segMaskCanvas: mask, segOriginalMask: originalMask, segUndo: undo, runSegmentation,
  } = useAnalysisSession()
  const [expanded,setExpanded]=useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const painting=useRef<{x:number;y:number}|null>(null)
  const preview=useRef<HTMLDivElement>(null)
  const oversized = image.width * image.height > 4_000_000
  useEffect(()=>{
    if(canvas.current){
      canvas.current.width=image.width;canvas.current.height=image.height
      const context=canvas.current.getContext('2d')!
      if(display==='overlay')context.drawImage(mask.current,0,0)
      else {const pixels=mask.current.getContext('2d')!.getImageData(0,0,image.width,image.height);for(let i=0;i<pixels.data.length;i+=4){const value=pixels.data[i+3]>127?255:0;pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;pixels.data[i+3]=255}context.putImageData(pixels,0,0)}
    }
    if(hasMask && result?.analysis_id){
      try{
        const maxEdge=480,scale=Math.min(1,maxEdge/Math.max(image.width,image.height))
        const composite=document.createElement('canvas');composite.width=Math.max(1,Math.round(image.width*scale));composite.height=Math.max(1,Math.round(image.height*scale))
        const cctx=composite.getContext('2d')
        if(cctx){
          cctx.drawImage(image.element,0,0,composite.width,composite.height)
          cctx.globalAlpha=opacity/100
          cctx.drawImage(mask.current,0,0,composite.width,composite.height)
          cctx.globalAlpha=1
          localStorage.setItem(`seg_evidence_${result.analysis_id}`,JSON.stringify({status:'Valid',corrected:undo.current.length>0?'Yes':'No',overlayDataUrl:composite.toDataURL('image/jpeg',0.88)}))
        }
      }catch{ /* Ignore storage quota errors */ }
    }
  },[image,hasMask,visible,revision,display,opacity,result?.analysis_id])
  async function run(){
    const created=await runSegmentation()
    if(created)requestAnimationFrame(()=>preview.current?.scrollIntoView({block:'center',behavior:'smooth'}))
  }
  function draw(event:PointerEvent<HTMLCanvasElement>,start=false){
    if(!visible || tool==='view' || !hasMask || busy || (!start && !painting.current))return
    event.stopPropagation()
    const rect=event.currentTarget.getBoundingClientRect(),x=(event.clientX-rect.left)*image.width/rect.width,y=(event.clientY-rect.top)*image.height/rect.height
    const context=mask.current.getContext('2d')!
    if(start){undo.current.push(context.getImageData(0,0,image.width,image.height));if(undo.current.length>10)undo.current.shift();painting.current={x,y};event.currentTarget.setPointerCapture(event.pointerId)}
    context.globalCompositeOperation=tool==='erase'?'destination-out':'source-over';context.strokeStyle=context.fillStyle='rgb(0,166,145)';context.lineWidth=brush;context.lineCap='round'
    context.beginPath();context.moveTo(painting.current!.x,painting.current!.y);context.lineTo(x,y);context.stroke();context.beginPath();context.arc(x,y,brush/2,0,Math.PI*2);context.fill();context.globalCompositeOperation='source-over';painting.current={x,y};setRevision(n=>n+1)
  }
  function downloadMask(){
    const exported=document.createElement('canvas');exported.width=image.width;exported.height=image.height
    const context=exported.getContext('2d')!,pixels=mask.current.getContext('2d')!.getImageData(0,0,image.width,image.height)
    for(let i=0;i<pixels.data.length;i+=4){const value=pixels.data[i+3]>127?255:0;pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;pixels.data[i+3]=255}
    context.putImageData(pixels,0,0);exported.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='lesion-mask.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)},'image/png')
  }

  const reason=oversized?'Segmentation supports up to 4 million pixels.':status?.status==='unavailable'?status.reason:message
  return <section className="segmentation-panel segmentation-workbench" aria-label="Lesion segmentation">
    <header className="seg-workbench-header">
      <div className="seg-workbench-title"><span className="seg-workbench-icon"><ScanLine size={21} /></span><div><h2>Lesion segmentation</h2><p>Generate a mask, then refine the boundary in your own workspace.</p></div></div>
      <div className="seg-header-actions">
        <button type="button" className={`seg-action ${hasMask?'seg-action--secondary':'seg-action--primary'}`} onClick={run} disabled={busy || oversized || !status || status.status==='unavailable'} aria-busy={busy} aria-pressed={hasMask && visible} title={reason || 'Research mask; review the boundary before use.'}>
          {busy?<span className="button-spinner" aria-hidden="true" />:hasMask?(visible?<EyeOff size={16} />:<Eye size={16} />):<ScanLine size={16} />}
          <span>{busy?'Segmenting...':hasMask && visible?'Hide segmentation':hasMask?'Show segmentation':'Generate mask'}</span>
        </button>
        {hasMask && <button type="button" className="seg-action seg-action--primary" disabled={busy} onClick={downloadMask}><Download size={16} />Download mask</button>}
        <button type="button" className="seg-collapse-toggle" aria-label={expanded?'Collapse segmentation':'Expand segmentation'} aria-expanded={expanded} aria-controls="segmentation-workbench-body" onClick={()=>setExpanded(value=>!value)}><ChevronDown size={20} style={{transform:expanded?'rotate(180deg)':'none',transition:'transform .18s'}} /></button>
      </div>
    </header>
    <div id="segmentation-workbench-body" hidden={!expanded}>
    {reason && <p className="seg-workbench-message" role="status">{reason}</p>}
    {hasMask && <div className="seg-workbench-content">
      <div className="seg-toolbar">
        <div className="seg-toolbar-left">
          <div className="seg-edit-group segmentation-tools" role="group" aria-label="Mask editing tools">
            {(['view','paint','erase'] as const).map(value=>{const Icon=value==='view'?MousePointer2:value==='paint'?Paintbrush:Eraser;return <button key={value} type="button" disabled={busy || !visible} aria-pressed={tool===value} onClick={()=>setTool(value)}><Icon size={16} />{value==='view'?'View':value==='paint'?'Add to mask':'Erase'}</button>})}
          </div>
          <div className="seg-display-toggle segmentation-tools" role="group" aria-label="Mask display">
            <button type="button" aria-pressed={display==='overlay'} onClick={()=>{setDisplay('overlay');setVisible(true)}}><Layers size={15} />Overlay</button>
            <button type="button" aria-pressed={display==='binary'} onClick={()=>{setDisplay('binary');setVisible(true)}}><Contrast size={15} />Black &amp; white mask</button>
          </div>
        </div>
        <div className="seg-history-group segmentation-tools" role="group" aria-label="Mask edit history">
          <button type="button" disabled={busy || !undo.current.length} onClick={()=>{const previous=undo.current.pop();if(previous){mask.current.getContext('2d')!.putImageData(previous,0,0);setRevision(n=>n+1)}}}><Undo2 size={16} />Undo</button>
          <button type="button" disabled={busy} onClick={()=>{if(originalMask.current){mask.current.getContext('2d')!.putImageData(originalMask.current,0,0);undo.current=[];setRevision(n=>n+1)}}}><RotateCcw size={16} />Reset model mask</button>
        </div>
      </div>
      <div className="seg-display-row">
        <span className="seg-mask-legend">{display==='binary'?<><i className="seg-swatch-white" />Masked region<i className="seg-swatch-black" />Background</>:<><i className="seg-swatch-teal" />Mask overlay</>}</span>
      </div>
      <div className="seg-adjustments">
        <label className={tool==='view'?'is-inactive':''}><span>Brush size<strong>{brush}<small>px</small></strong></span><input disabled={tool==='view' || !visible} aria-label="Segmentation brush size" type="range" min="2" max="100" value={brush} onChange={e=>setBrush(Number(e.target.value))} /></label>
        <label className={display==='binary'?'is-inactive':''}><span>Mask opacity<strong>{opacity}<small>%</small></strong></span><input disabled={display==='binary'} aria-label="Segmentation mask opacity" type="range" min="0" max="100" value={opacity} onChange={e=>setOpacity(Number(e.target.value))} /></label>
      </div>
      <div ref={preview} className="segmentation-preview" aria-label="Independent segmentation preview">
        <img src={image.element.src} alt="Uploaded image for segmentation review" />
        <canvas ref={canvas} aria-label="Segmentation mask editor" onPointerDown={event=>draw(event,true)} onPointerMove={event=>draw(event)} onPointerUp={()=>{painting.current=null}} onPointerCancel={()=>{painting.current=null}} style={{visibility:visible?'visible':'hidden',opacity:display==='binary'?1:opacity/100,touchAction:tool==='view'?'auto':'none',cursor:tool==='view'?'default':'crosshair',pointerEvents:tool==='view'?'none':'auto'}} />
      </div>
      <p className="seg-edit-hint">{!visible?'Mask hidden. Show segmentation to continue editing.':tool==='view'?'Choose Add to mask or Erase to refine the boundary.':tool==='paint'?'Draw on the image to add to the mask. Undo restores your previous stroke.':'Draw on the image to remove from the mask. Undo restores your previous stroke.'}</p>
    </div>}
    </div>
  </section>
}
