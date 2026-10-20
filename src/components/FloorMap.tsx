/**
 * Renders a floor plan with selectable survey regions and furniture markers.
 * In edit mode, clicking the map reports the clicked point in floor coordinates.
 */
import type { MouseEvent } from 'react';
import type { FurnitureItem, FurnitureType, Region } from '../services/spaceUseService';

type Props = {
  floorName: string;
  regions: Region[];
  furniture: FurnitureItem[];
  types: FurnitureType[];
  selectedRegion?: string;
  selectedFurniture?: string;
  editMode?: boolean;
  onRegionSelect: (region: Region) => void;
  onFurnitureSelect: (item: FurnitureItem) => void;
  onMapPlace?: (point: { x: number; y: number }) => void;
};

export default function FloorMap(props: Props) {
  const polygonPoints = (region: Region) =>
    region.points.map(({ x, y }) => `${x},${360 - y}`).join(' ');

  const placeFurniture = (event: MouseEvent<SVGSVGElement>) => {
    if (!props.editMode || !props.onMapPlace) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    props.onMapPlace({
      x: Math.round(((event.clientX - bounds.left) / bounds.width) * 550),
      // Floor coordinates use an upward-positive vertical axis; SVG coordinates do not.
      y: Math.round(360 - ((event.clientY - bounds.top) / bounds.height) * 360),
    });
  };

  return (
    <div className="floor-map" aria-label={`${props.floorName} floor map`}>
      <img
        className="floor-image"
        src={`/assets/floorplans/libraryfloor${props.floorName.replace('Floor ', '')}.svg`}
        alt={`${props.floorName} floor plan`}
      />
      <svg
        className={`map-overlay ${props.editMode ? 'map-overlay-edit' : ''}`}
        viewBox="0 0 550 360"
        role="presentation"
        onClick={placeFurniture}
      >
        {props.regions.map((region) => (
          <polygon
            key={region.id}
            points={polygonPoints(region)}
            className={`region-shape ${props.selectedRegion === region.id ? 'region-selected' : ''}`}
            onClick={(event) => {
              event.stopPropagation();
              props.onRegionSelect(region);
            }}
          />
        ))}
        {props.furniture.map((item) => {
          const type = props.types.find((candidate) => candidate.ftype === item.typeId);
          const occupiedSeats = item.seats.filter((seat) => seat.occupied).length;

          return (
            <g
              key={item.id}
              className={`furniture-marker ${props.selectedFurniture === item.id ? 'marker-selected' : ''}`}
              transform={`translate(${item.x} ${360 - item.y})`}
              onClick={(event) => {
                event.stopPropagation();
                props.onFurnitureSelect(item);
              }}
            >
              <circle r="10" />
              <text y="3.5" textAnchor="middle">{occupiedSeats}</text>
              <title>
                {type?.name ?? 'Furniture'} · {occupiedSeats}/{item.seats.length} occupied
              </title>
            </g>
          );
        })}
        {props.editMode && (
          <g className="map-edit-hint">
            <circle cx="24" cy="24" r="15" />
            <text x="24" y="30" textAnchor="middle">+</text>
          </g>
        )}
      </svg>
      <div className="map-caption">
        <span><i className="legend-region" /> Survey area</span>
        <span><i className="legend-furniture" /> Furniture</span>
      </div>
    </div>
  );
}
