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
  'half-circle': { width: 20, height: 10 },
  oval: { width: 20, height: 12 },
  'half-oval': { width: 20, height: 6 },
  triangle: { width: 20, height: 18 },
  'L-shape': { width: 20, height: 16 },
  'U-shape': { width: 20, height: 18 },
  arc: { width: 20, height: 10 },
  bench: { width: 20, height: 16 },
  'workstation-cluster': { width: 20, height: 20 },
  cog: { width: 22, height: 20 },
  star: { width: 20, height: 20 }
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
    case 'half-circle':
      return <path d="M-10 5A10 10 0 0 1 10 5Z" {...attributes} />;
    case 'half-oval':
      return <path d="M-10 3A10 6 0 0 1 10 3Z" {...attributes} />;
    case 'triangle':
      return <polygon points="0,-10 10,8 -10,8" {...attributes} />;
    case 'L-shape':
      return <path d="M-10 -8H10V-2H-3V8H-10Z" {...attributes} />;
    case 'U-shape':
      return <path d="M-10 -9H-4V3H4V-9H10V9H-10Z" {...attributes} />;
    case 'arc':
      return <path d="M-10 5A10 10 0 0 1 10 5H5A5 5 0 0 0 -5 5Z" {...attributes} />;
    case 'bench':
      return <path d="M-10 -8H10V0H8V8H5V0H-5V8H-8V0H-10Z" {...attributes} />;
    case 'workstation-cluster':
      return (
        <g>
          <rect x={-10} y={-10} width={20} height={20} rx={1} {...attributes} />
          <path d="M0 -10V10M-10 0H10" fill="none" stroke={stroke} strokeWidth={strokeWidth}
            vectorEffect="non-scaling-stroke" pointerEvents="none" />
        </g>
      );
    case 'cog':
      return <path d="M-3 -10H3L4 -7 7 -6 9 -7 11 -3 8 -1 8 2 10 4 7 8 4 7 3 10H-3L-4 7 -7 8 -10 4 -8 2 -8 -1 -11 -3 -9 -7 -7 -6 -4 -7Z" {...attributes} />;
    case 'star':
      return <path d="M0 -10 3 -3 10 -3 5 1 7 9 0 5 -7 9 -5 1 -10 -3 -3 -3Z" {...attributes} />;
    case 'circle':
      return <circle r={10} {...attributes} />;
  }
}
