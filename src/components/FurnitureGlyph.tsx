import type { FurnitureMapIcon, FurnitureShape } from '../services/furnitureCatalog';
import { resolveStoredAssetUrl } from '../services/assetUrl';

type Props = {
  shape?: FurnitureShape;
  mapIcon?: FurnitureMapIcon;
  fill: string;
  stroke: string;
  strokeWidth: number;
};

const SHAPE_BOUNDS: Record<FurnitureShape, { width: number; height: number }> = {
  rectangle: { width: 20, height: 14 },
  square: { width: 20, height: 20 },
  circle: { width: 20, height: 20 },
  oval: { width: 20, height: 12 },
  triangle: { width: 20, height: 18 },
  'L-shape': { width: 20, height: 16 }
};

export function getFurnitureGlyphBounds(
  shape?: FurnitureShape,
  mapIcon?: FurnitureMapIcon
): { width: number; height: number } {
  if (mapIcon) return { width: mapIcon.width, height: mapIcon.height };
  return { ...(SHAPE_BOUNDS[shape ?? 'circle']) };
}

export function getFurnitureLabelColor(color?: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color ?? '');
  if (!match) return '#176b5e';

  const value = Number.parseInt(match[1], 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  const brightness = (red * 299 + green * 587 + blue * 114) / 1000;
  return brightness > 150 ? '#176b5e' : '#ffffff';
}

export default function FurnitureGlyph({
  shape = 'circle',
  mapIcon,
  fill,
  stroke,
  strokeWidth
}: Props) {
  if (mapIcon) {
    return (
      <image
        className="furniture-glyph"
        href={resolveStoredAssetUrl(mapIcon.src)}
        x={-mapIcon.width / 2}
        y={-mapIcon.height / 2}
        width={mapIcon.width}
        height={mapIcon.height}
        preserveAspectRatio="xMidYMid meet"
        pointerEvents="none"
      />
    );
  }

  const attributes = {
    fill,
    stroke,
    strokeWidth,
    vectorEffect: 'non-scaling-stroke' as const,
    className: 'furniture-glyph'
  };
  switch (shape) {
    case 'rectangle':
      return <rect x={-10} y={-7} width={20} height={14} rx={1} {...attributes} />;
    case 'square':
      return <rect x={-10} y={-10} width={20} height={20} {...attributes} />;
    case 'oval':
      return <ellipse rx={10} ry={6} {...attributes} />;
    case 'triangle':
      return <polygon points="0,-10 10,8 -10,8" {...attributes} />;
    case 'L-shape':
      return <path d="M-10 -8H10V-2H-3V8H-10Z" {...attributes} />;
    case 'circle':
      return <circle r={10} {...attributes} />;
  }
}
