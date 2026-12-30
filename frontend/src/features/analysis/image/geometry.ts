export interface Point { x: number; y: number }
export interface Region { kind: 'rectangle' | 'freehand'; points: Point[]; source?: 'manual' | 'segmentation' }
export interface Bounds { x: number; y: number; width: number; height: number }

export interface ModelInputGeometry {
  x: number
  y: number
  w: number
  h: number
  retainedPercentage: number
  clippedPercentage: number
  clippedOrientation: 'none' | 'horizontal' | 'vertical'
}

export function regionBounds(region: Region, width: number, height: number): Bounds {
  const xs = region.points.map(point => Math.max(0, Math.min(width, point.x)))
  const ys = region.points.map(point => Math.max(0, Math.min(height, point.y)))
  const x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys))
  return { x, y, width: Math.min(width, Math.ceil(Math.max(...xs))) - x, height: Math.min(height, Math.ceil(Math.max(...ys))) - y }
}

export function clampPoint(point: Point, width: number, height: number): Point {
  return { x: Math.max(0, Math.min(width, point.x)), y: Math.max(0, Math.min(height, point.y)) }
}

export function computeModelInputGeometry(width: number, height: number): ModelInputGeometry {
  if (width <= 0 || height <= 0) {
    return { x: 0, y: 0, w: 0, h: 0, retainedPercentage: 100, clippedPercentage: 0, clippedOrientation: 'none' }
  }
  if (width >= height) {
    const x = Math.round((width - height) / 2)
    const retained = (height / width) * 100
    const clipped = 100 - retained
    return {
      x,
      y: 0,
      w: height,
      h: height,
      retainedPercentage: Math.round(retained * 10) / 10,
      clippedPercentage: Math.round(clipped * 10) / 10,
      clippedOrientation: clipped > 0.5 ? 'horizontal' : 'none',
    }
  } else {
    const y = Math.round((height - width) / 2)
    const retained = (width / height) * 100
    const clipped = 100 - retained
    return {
      x: 0,
      y,
      w: width,
      h: width,
      retainedPercentage: Math.round(retained * 10) / 10,
      clippedPercentage: Math.round(clipped * 10) / 10,
      clippedOrientation: clipped > 0.5 ? 'vertical' : 'none',
    }
  }
}

export function snapRegionToSquare(region: Region, imageWidth: number, imageHeight: number): Region {
  const bounds = regionBounds(region, imageWidth, imageHeight)
  const maxDim = Math.max(bounds.width, bounds.height)
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2

  let x1 = cx - maxDim / 2
  let y1 = cy - maxDim / 2
  let x2 = cx + maxDim / 2
  let y2 = cy + maxDim / 2

  if (x1 < 0) { x2 = Math.min(imageWidth, x2 - x1); x1 = 0 }
  if (y1 < 0) { y2 = Math.min(imageHeight, y2 - y1); y1 = 0 }
  if (x2 > imageWidth) { x1 = Math.max(0, x1 - (x2 - imageWidth)); x2 = imageWidth }
  if (y2 > imageHeight) { y1 = Math.max(0, y1 - (y2 - imageHeight)); y2 = imageHeight }

  const finalDim = Math.min(x2 - x1, y2 - y1)
  const finalX1 = Math.round(Math.max(0, cx - finalDim / 2))
  const finalY1 = Math.round(Math.max(0, cy - finalDim / 2))
  const finalX2 = finalX1 + finalDim
  const finalY2 = finalY1 + finalDim

  return {
    kind: 'rectangle',
    points: [
      { x: finalX1, y: finalY1 },
      { x: finalX2, y: finalY2 }
    ]
  }
}
