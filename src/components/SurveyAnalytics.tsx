import { useEffect, useMemo, useState } from 'react';
import { IonButton } from '@ionic/react';
import PageToolbar from './PageToolbar';
import FurnitureGlyph, { getFurnitureGlyphBounds } from './FurnitureGlyph';
import type { Survey, Region } from '../services/spaceUseService';
import { getFurnitureTypes, getRegions } from '../services/spaceUseService';
import {
  DEFAULT_BUILDING_ID,
  getBuildingFloors,
  resolveFloorPlan
} from '../services/buildingStore';
import {
  buildAnalytics,
  buildAreaReadings,
  buildFurnitureHeatmap,
  buildOutletProximity,
  exportAnalyticsCSV,
  filterSurveys,
  getSurveyFloorLabel,
  getSurveyFloorScopeKey,
  type FurnitureHeatSpot,
  type Usage
} from '../services/analyticsService';
import './surveyAnalytics.css';

type Props = { surveys: Survey[]; onStartSurvey?: () => void };
type FurnitureFlag = 'occupied-excess' | 'extra-seats';

const percent = (usage: Usage) =>
  usage.rate === null ? 'No data yet' : `${usage.rate}%`;

function recordedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Unknown time'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function getAreaColor(rate: number): string {
  if (rate >= 75) return '#c65e46';
  if (rate >= 50) return '#e4a24b';
  if (rate >= 25) return '#b6b95b';
  return '#4b9a7e';
}

function getFurnitureColor(item: FurnitureHeatSpot): string {
  if (item.occupiedExcess > 0) return '#c65e46';
  if (item.extraSeats > 0) return '#e4a24b';
  return '#4b9a7e';
}

export default function SurveyAnalytics({ surveys, onStartSurvey }: Props) {
  const [floor, setFloor] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [fromTime, setFromTime] = useState('');
  const [toTime, setToTime] = useState('');
  const [selectedArea, setSelectedArea] = useState<string | null>(null);
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string | null>(null);
  const [heatmapView, setHeatmapView] = useState<'area' | 'furniture'>('area');
  const [areaHeatmap, setAreaHeatmap] = useState(true);
  const [mapPlanSrc, setMapPlanSrc] = useState('');
  const [mapPlanError, setMapPlanError] = useState('');

  const furnitureTypes = useMemo(() => getFurnitureTypes(), []);
  const floorOptions = useMemo(
    () => [...new Map(surveys.map(survey => [
      getSurveyFloorScopeKey(survey),
      { id: getSurveyFloorScopeKey(survey), label: getSurveyFloorLabel(survey) }
    ])).values()].sort((first, second) => first.label.localeCompare(second.label)),
    [surveys]
  );
  const filtered = useMemo(
    () => filterSurveys(surveys, {
      floor: floor === 'all' ? null : floor,
      fromDate,
      toDate,
      fromTime,
      toTime
    }),
    [surveys, floor, fromDate, toDate, fromTime, toTime]
  );
  const stats = useMemo(
    () => buildAnalytics(filtered, getRegions, furnitureTypes),
    [filtered, furnitureTypes]
  );
  const mapScopeKey = floor === 'all'
    ? stats.floors[0]?.id ?? floorOptions[0]?.id
    : floor;
  const mapFloor = floorOptions.find(option => option.id === mapScopeKey)?.label
    ?? stats.floors.find(item => item.id === mapScopeKey)?.floor;
  const mapSurveys = useMemo(
    () => filtered.filter(survey => getSurveyFloorScopeKey(survey) === mapScopeKey),
    [filtered, mapScopeKey]
  );
  const mapSurvey = mapSurveys[0];
  const mapRegions: Region[] = mapSurveys.find(survey => survey.regions?.length)?.regions ??
    (mapSurvey ? getRegions(mapSurvey.floorName) : []);
  useEffect(() => {
    let active = true;
    let resolvedUrl = '';
    setMapPlanSrc('');
    setMapPlanError('');
    if (!mapSurvey) return;
    const buildingId = mapSurvey.buildingId ?? DEFAULT_BUILDING_ID;
    const floorStableId = mapSurvey.floorStableId ??
      (typeof mapSurvey.floorId === 'number' ? `library-floor-${mapSurvey.floorId}` : undefined);
    const storedFloor = floorStableId
      ? getBuildingFloors(buildingId).find(item => item.stableId === floorStableId)
      : undefined;
    if (!storedFloor) {
      setMapPlanError('The floor plan for this survey is not available in this browser.');
      return;
    }
    resolveFloorPlan(storedFloor).then(url => {
      resolvedUrl = url;
      if (active) setMapPlanSrc(url);
      else if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    }).catch(error => {
      if (active) setMapPlanError(error instanceof Error ? error.message : 'Could not load this floor plan.');
    });
    return () => {
      active = false;
      if (resolvedUrl.startsWith('blob:')) URL.revokeObjectURL(resolvedUrl);
    };
  }, [mapSurvey?.buildingId, mapSurvey?.floorId, mapSurvey?.floorStableId, mapSurvey?.id]);
  const mapStats = useMemo(
    () => buildAnalytics(mapSurveys, getRegions, furnitureTypes),
    [mapSurveys, furnitureTypes]
  );
  const furnitureHeatmap = useMemo(
    () => buildFurnitureHeatmap(mapSurveys, furnitureTypes),
    [mapSurveys, furnitureTypes]
  );
  const outletProximity = useMemo(
    () => buildOutletProximity(mapSurveys),
    [mapSurveys]
  );
  const heatmapItems = new Map(
    (furnitureHeatmap.referenceSurvey?.furniture ?? []).map(item => [item.id, item])
  );
  const typesById = new Map(furnitureTypes.map(type => [type.ftype, type]));
  const flaggedFurniture = useMemo(() => {
    const flags = new Map<string, FurnitureFlag>();
    for (const surveyFloor of new Set(filtered.map(getSurveyFloorScopeKey))) {
      const heatmap = buildFurnitureHeatmap(
        filtered.filter(survey => getSurveyFloorScopeKey(survey) === surveyFloor),
        furnitureTypes
      );
      if (!heatmap.referenceSurvey) continue;

      for (const item of heatmap.furniture) {
        if (item.occupiedExcess === 0 && item.extraSeats === 0) continue;
        const status = item.occupiedExcess > 0 ? 'occupied-excess' : 'extra-seats';
        flags.set(`${surveyFloor}|${item.id}`, status);
      }
    }
    return flags;
  }, [filtered, furnitureTypes]);

  const regionRate = new Map(
    mapStats.areas.map(usage => [usage.id.split('|').slice(1).join('|'), usage])
  );
  const selectedAreaRegion = mapRegions.find(region => region.id === selectedArea);
  const selectedAreaUsage = selectedArea ? regionRate.get(selectedArea) : undefined;
  const selectedAreaReadings = useMemo(
    () => selectedArea
      ? buildAreaReadings(mapSurveys, selectedArea, getRegions, furnitureTypes)
      : [],
    [mapSurveys, selectedArea, furnitureTypes]
  );
  const selectedFurniture = furnitureHeatmap.furniture.find(
    item => item.id === selectedFurnitureId
  ) ?? furnitureHeatmap.furniture.find(
    item => item.extraSeats > 0 || item.occupiedExcess > 0
  ) ?? furnitureHeatmap.furniture[0];

  function rankings(
    title: string,
    values: Usage[],
    limit = 8,
    flagMap?: Map<string, FurnitureFlag>
  ) {
    return (
      <section className="analytics-panel">
        <h3>{title}</h3>
        {!values.length ? (
          <p className="analytics-muted">No matching observations.</p>
        ) : values.slice(0, limit).map(usage => {
          const flag = flagMap?.get(usage.id);
          const flagLabel = flag === 'occupied-excess'
            ? 'Occupied beyond capacity'
            : flag === 'extra-seats'
              ? 'Extra seats recorded'
              : null;

          return (
            <div
              className={`analytics-rank${flag ? ` analytics-rank-flagged analytics-rank-${flag}` : ''}`}
              key={usage.id}
            >
              <div className="analytics-rank-head">
                <span title={usage.name}>
                  {usage.floor !== mapFloor ? `${usage.floor} · ` : ''}{usage.name}
                </span>
                <strong>
                  {flagLabel && <span className="analytics-flag-label">{flagLabel}</span>}
                  {' '}{percent(usage)}
                </strong>
              </div>
              <div className="analytics-track">
                <span style={{ width: `${Math.min(usage.rate ?? 0, 100)}%` }} />
              </div>
              <small>
                {usage.occupied} occupants · {usage.seats} available seats ·{' '}
                {usage.observed} observed · {usage.unobserved} not observed ·{' '}
                {usage.samples} records
              </small>
            </div>
          );
        })}
      </section>
    );
  }

  function noDataPanel(title: string, values: Usage[]) {
    return (
      <section className="analytics-panel">
        <h3>{title}</h3>
        {values.length ? (
          <div className="analytics-no-data-list">
            {values.map(usage => (
              <div className="analytics-no-data-row" key={usage.id}>
                <div>
                  <strong>{usage.name}</strong>
                  <small>{usage.floor}</small>
                </div>
                <span>
                  {usage.seats
                    ? `${usage.observed} / ${usage.seats} seats observed`
                    : 'No seats recorded'}
                </span>
              </div>
            ))}
          </div>
        ) : <p className="analytics-muted">No items found.</p>}
      </section>
    );
  }

  if (!surveys.length) {
    return (
      <><PageToolbar title="Survey analytics" /><section className="analytics-empty">
        <h2>No surveys to analyze</h2>
        <p>Complete and save a survey to see floor comparisons, seat usage, and heatmaps.</p>
        {onStartSurvey && <button onClick={onStartSurvey}>Start survey</button>}
      </section></>
    );
  }

  return (
    <div className="analytics-dashboard">
      <PageToolbar title="Survey analytics" actions={
        <IonButton fill="outline" onClick={() => exportAnalyticsCSV(stats)} disabled={!filtered.length}>
          Export CSV
        </IonButton>
      } />
      <p className="analytics-muted">Recorded occupants as a share of available seats across saved survey snapshots.</p>

      <div className="analytics-filters">
        <label>
          Floor
          <select
            value={floor}
            onChange={event => {
              setFloor(event.target.value);
              setSelectedArea(null);
              setSelectedFurnitureId(null);
            }}
          >
            <option value="all">All floors</option>
            {floorOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <label>
          From date
          <input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} />
        </label>
        <label>
          To date
          <input type="date" value={toDate} onChange={event => setToDate(event.target.value)} />
        </label>
        <label>
          Time from
          <input type="time" value={fromTime} onChange={event => setFromTime(event.target.value)} />
        </label>
        <label>
          Time to
          <input type="time" value={toTime} onChange={event => setToTime(event.target.value)} />
        </label>
        <button
          onClick={() => {
            setFloor('all');
            setFromDate('');
            setToDate('');
            setFromTime('');
            setToTime('');
            setSelectedArea(null);
            setSelectedFurnitureId(null);
          }}
        >
          Reset filters
        </button>
        <small className="analytics-filter-hint">
          Times use your local time and apply each day.
        </small>
      </div>

      <div className="analytics-kpis">
        <div><span>Surveys</span><strong>{stats.surveyCount}</strong></div>
        <div><span>Occupancy / available seats</span><strong>{percent(stats.total)}</strong></div>
        <div><span>Recorded occupants</span><strong>{stats.total.occupied}</strong></div>
        <div><span>Seats observed / total</span><strong>{stats.total.observed} / {stats.total.seats}</strong></div>
      </div>
      <p className="analytics-muted">
        Rates divide recorded occupants by total available seats, including seats not observed.
        They may exceed 100% when an item is overcrowded. Surveys with no observed seats show no rate.
      </p>

      <section className="analytics-panel outlet-proximity-panel">
        <h3>Outlet proximity · {mapFloor ?? 'No floor'}</h3>
        <p className="analytics-muted">
          Survey coverage: {outletProximity.totalSurveys} total · {outletProximity.eligibleSurveys} eligible ·{' '}
          {outletProximity.missingSnapshotSurveys} missing outlet snapshot ·{' '}
          {outletProximity.knownEmptySurveys} known-empty snapshot ·{' '}
          {outletProximity.noUsableOutletSurveys} with no usable outlets ·{' '}
          {outletProximity.malformedOutletSurveys} malformed snapshots ({outletProximity.malformedOutlets} invalid outlet records).
        </p>
        {outletProximity.availability === 'no-surveys' ? (
          <p className="analytics-muted">No filtered survey snapshots are available for this floor.</p>
        ) : outletProximity.availability === 'unavailable' ? (
          <p className="analytics-muted">
            Outlet data is unavailable in every filtered survey snapshot.
          </p>
        ) : outletProximity.availability === 'none' ? (
          <p className="analytics-muted">
            Every filtered snapshot records a known-empty outlet list.
          </p>
        ) : outletProximity.availability === 'no-usable-outlets' ? (
          <p className="analytics-muted">
            No usable outlet records could be analyzed in these filtered snapshots; proximity cannot be compared.
          </p>
        ) : outletProximity.availability === 'malformed' ? (
          <p className="analytics-muted">
            Outlet data is malformed in every filtered snapshot, so no proximity comparison is possible.
          </p>
        ) : outletProximity.availability === 'mixed' ? (
          <p className="analytics-muted">
            No snapshots are eligible for proximity analysis. The counts above distinguish unavailable,
            known-empty, no-usable-outlet, and malformed snapshots.
          </p>
        ) : (
          <>
            <p className="analytics-muted">
              Aggregates all eligible filtered surveys for this floor, using each survey’s own outlet
              snapshot and furniture positions. Bands use straight-line distance from each furniture
              marker to its nearest usable outlet: 0–50, &gt;50–100, and &gt;100 floor-map coordinate
              units (not physical units).
              Each observed seat is assigned its furniture marker’s location; unobserved seats and
              room/extra occupants are excluded. Non-finite furniture positions are excluded from
              bands. Results are descriptive associations, not evidence that outlet proximity causes
              occupancy differences.
            </p>
            <p className="outlet-proximity-counts">
              Across outlet snapshots: {outletProximity.usableOutlets} usable · {outletProximity.notWorkingOutlets} not working ·{' '}
              {outletProximity.unknownOutlets} unknown outlets · {outletProximity.observedSeats} eligible observed seats.
            </p>
            {outletProximity.malformedOutletSurveys > 0 && (
              <p className="outlet-proximity-limited" role="note">
                Incomplete outlet data: malformed snapshots/records were excluded; see coverage counts above.
              </p>
            )}
            {outletProximity.excludedObservedSeats > 0 && (
              <p className="outlet-proximity-limited" role="note">
                {outletProximity.excludedObservedSeats} observed seats excluded from bands because their furniture positions are not finite.
              </p>
            )}
            {outletProximity.observedSeats < 10 && (
              <p className="outlet-proximity-limited" role="note">
                Limited data: fewer than 10 positioned observed seats across eligible snapshots; interpret band rates cautiously.
              </p>
            )}
            <div className="outlet-proximity-bands">
              {outletProximity.bands.map(band => (
                <div className="outlet-proximity-band" key={band.id}>
                  <strong>{band.label}</strong>
                  <span>{band.occupiedSeats} / {band.observedSeats} occupied / observed</span>
                  <span>{band.rate === null ? 'No observed seats' : `${band.rate}% occupied`}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <div className="analytics-columns">
        {rankings('Floor comparison', stats.floors, 20)}
        {rankings('Most-used sections', stats.areas.filter(area => area.observed > 0), 12)}
      </div>

      <div className="analytics-view-tabs" role="tablist" aria-label="Heatmap view">
        <button
          type="button"
          role="tab"
          aria-selected={heatmapView === 'area'}
          className={heatmapView === 'area' ? 'is-active' : ''}
          onClick={() => setHeatmapView('area')}
        >
          Area Heatmap
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={heatmapView === 'furniture'}
          className={heatmapView === 'furniture' ? 'is-active' : ''}
          onClick={() => setHeatmapView('furniture')}
        >
          Furniture Heatmap
        </button>
      </div>

      {heatmapView === 'area' ? (
        <section className="analytics-panel">
          <div className="analytics-panel-head">
            <h3>Area Heatmap · {mapFloor ?? 'No floor'}</h3>
            <label>
              <input
                type="checkbox"
                checked={areaHeatmap}
                onChange={event => setAreaHeatmap(event.target.checked)}
              />
              Heatmap colors
            </label>
          </div>
          {mapPlanError && <p className="analytics-muted" role="status">{mapPlanError}</p>}
          {mapFloor && (
            <svg
              className="analytics-map"
              viewBox="0 0 550 360"
              role="img"
              aria-label={`Occupancy heatmap for ${mapFloor}`}
            >
              {mapPlanSrc && (
                <image
                  href={mapPlanSrc}
                  x="0"
                  y="0"
                  width="550"
                  height="360"
                  preserveAspectRatio="xMidYMid meet"
                />
              )}
              {mapRegions.map(region => {
                const usage = regionRate.get(region.id);
                const active = selectedArea === region.id;
                const hasData = usage?.rate !== null && usage !== undefined;
                return (
                  <polygon
                    key={region.id}
                    points={region.points.map(point => `${point.x},${360 - point.y}`).join(' ')}
                    fill={areaHeatmap && hasData ? getAreaColor(usage.rate ?? 0) : '#4b9a7e'}
                    fillOpacity={hasData ? (active ? 0.72 : 0.4) : 0.08}
                    stroke={active ? '#173d37' : '#176b5e'}
                    strokeWidth={active ? 3 : 1.2}
                    vectorEffect="non-scaling-stroke"
                    tabIndex={0}
                    role="button"
                    aria-label={`${region.name}: ${hasData ? `${usage.rate}% occupancy` : 'no observations'}`}
                    onClick={() => setSelectedArea(active ? null : region.id)}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedArea(active ? null : region.id);
                      }
                    }}
                  >
                    <title>
                      {region.name}: {hasData
                        ? `${usage.occupied}/${usage.seats} available seats`
                        : 'No observations'}
                    </title>
                  </polygon>
                );
              })}
            </svg>
          )}
          <div className="analytics-legend">
            <span>Low</span>
            {['#4b9a7e', '#b6b95b', '#e4a24b', '#c65e46'].map(color => (
              <i key={color} style={{ background: color }} />
            ))}
            <span>High</span>
            <small>Unobserved areas appear faint.</small>
          </div>

          {selectedAreaRegion && (
            <section className="analytics-selection" aria-live="polite">
              <div className="analytics-selection-heading">
                <div>
                  <h4>{selectedAreaRegion.name}</h4>
                  <p>{selectedAreaRegion.room}</p>
                </div>
                <button type="button" onClick={() => setSelectedArea(null)}>Clear focus</button>
              </div>
              <div className="analytics-area-summary">
                <div>
                  <span>Occupants / seats</span>
                  <strong>
                    {selectedAreaUsage
                      ? `${selectedAreaUsage.occupied} / ${selectedAreaUsage.seats}`
                      : 'No data yet'}
                  </strong>
                </div>
                <div>
                  <span>Seats observed</span>
                  <strong>
                    {selectedAreaUsage
                      ? `${selectedAreaUsage.observed} / ${selectedAreaUsage.seats}`
                      : 'No data yet'}
                  </strong>
                </div>
                <div>
                  <span>Occupancy rate</span>
                  <strong>{selectedAreaUsage ? percent(selectedAreaUsage) : 'No data yet'}</strong>
                </div>
                <div>
                  <span>Survey readings</span>
                  <strong>{selectedAreaUsage?.samples ?? 0}</strong>
                </div>
              </div>
              <h5>Furniture readings</h5>
              {selectedAreaReadings.length ? (
                <div className="analytics-area-readings">
                  {selectedAreaReadings.map(reading => (
                    <div className="analytics-area-reading" key={reading.id}>
                      <div><strong>{reading.name}</strong><span>{reading.floor}</span></div>
                      <strong>{reading.occupied} / {reading.seats} occupants / seats</strong>
                      <small>
                        {reading.observed} seats observed · {reading.samples} item readings
                        {reading.occupied > reading.seats ? ' · Overcrowded' : ''}
                      </small>
                    </div>
                  ))}
                </div>
              ) : <p className="analytics-muted">No furniture readings recorded in this area.</p>}
            </section>
          )}
        </section>
      ) : (
        <section className="analytics-panel">
          <div className="analytics-panel-head">
            <h3>Furniture Heatmap · {mapFloor ?? 'No floor'}</h3>
          </div>
          {!furnitureHeatmap.referenceSurvey ? (
            <p className="analytics-muted">
              No dated surveys are available for this floor and date range.
            </p>
          ) : (
            <>
              <p className="analytics-muted">
                <strong>Reference survey:</strong> {furnitureHeatmap.referenceSurvey.title}
                {' · Recorded '}{recordedAt(furnitureHeatmap.referenceSurvey.createdAt)}
              </p>
              <p className="analytics-muted">
                Red markers exceed the type’s capacity in recorded occupants. Amber markers have
                extra seats recorded. Historical comparison uses earlier same-floor surveys
                within 1 hour of this survey’s time of day.
              </p>
              <svg
                className="analytics-map furniture-heatmap-map"
                viewBox="0 0 550 360"
                role="img"
                aria-label={`Furniture heatmap for ${mapFloor}`}
              >
                <image
                  href={mapPlanSrc}
                  x="0"
                  y="0"
                  width="550"
                  height="360"
                  preserveAspectRatio="xMidYMid meet"
                />
                {furnitureHeatmap.furniture.map(item => {
                  const active = selectedFurniture?.id === item.id;
                  const placement = heatmapItems.get(item.id);
                  const type = placement ? typesById.get(placement.typeId) : undefined;
                  const bounds = getFurnitureGlyphBounds(type?.shape, type?.mapIcon);
                  const scale = 16 / Math.max(bounds.width, bounds.height);
                  return (
                    <g
                      key={item.id}
                      className="furniture-heatmap-marker"
                      transform={`translate(${item.x},${360 - item.y})`}
                      tabIndex={0}
                      role="button"
                      aria-label={`${item.name}: ${item.occupied} occupied, intended capacity ${item.capacity}`}
                      onClick={() => setSelectedFurnitureId(item.id)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedFurnitureId(item.id);
                        }
                      }}
                    >
                      {active && <circle r="13" fill="none" stroke="#173d37" strokeWidth="2" />}
                      {type?.mapIcon && <circle r="10" fill={getFurnitureColor(item)} />}
                      <g transform={`rotate(${placement?.rotation ?? 0}) scale(${scale})`}>
                        <FurnitureGlyph
                          shape={type?.shape}
                          mapIcon={type?.mapIcon}
                          fill={getFurnitureColor(item)}
                          stroke="#fff"
                          strokeWidth={2}
                        />
                      </g>
                      <circle r="12" fill="transparent" />
                      <title>
                        {item.name}: {item.occupied} occupied / {item.capacity} intended capacity;
                        {' '}{item.extraSeats} extra seats recorded
                      </title>
                    </g>
                  );
                })}
              </svg>
              <div className="analytics-legend furniture-heatmap-legend">
                <i style={{ background: '#4b9a7e' }} /><span>Within capacity</span>
                <i style={{ background: '#e4a24b' }} /><span>Extra seats recorded</span>
                <i style={{ background: '#c65e46' }} /><span>Occupied beyond capacity</span>
              </div>
              {selectedFurniture && (
                <div className="furniture-heatmap-details">
                  <h4>{selectedFurniture.name}</h4>
                  <p>
                    {selectedFurniture.occupied} occupied of {selectedFurniture.capacity} intended
                    seats · {selectedFurniture.seatCount} seats recorded
                    {selectedFurniture.extraSeats > 0 &&
                      ` · ${selectedFurniture.extraSeats} extra seat${selectedFurniture.extraSeats === 1 ? '' : 's'}`}
                    {selectedFurniture.occupiedExcess > 0 &&
                      ` · ${selectedFurniture.occupiedExcess} occupied beyond capacity`}
                  </p>
                  <p>
                    {selectedFurniture.previousAverage === null
                      ? 'No matching prior observations for this furniture item.'
                      : `Similar-time average: ${selectedFurniture.previousAverage.toFixed(1)} occupied across ${selectedFurniture.previousSamples} prior survey${selectedFurniture.previousSamples === 1 ? '' : 's'}${selectedFurniture.occupied - selectedFurniture.previousAverage >= 0 ? ' · +' : ' · '}${(selectedFurniture.occupied - selectedFurniture.previousAverage).toFixed(1)} vs. average`}
                  </p>
                </div>
              )}
              <div className="furniture-heatmap-history">
                <strong>Earlier similar-time surveys ({furnitureHeatmap.comparisonSurveys.length})</strong>
                {furnitureHeatmap.comparisonSurveys.length ? (
                  <ul>
                    {furnitureHeatmap.comparisonSurveys.map(survey => (
                      <li key={survey.id}>
                        {survey.title} · Recorded {recordedAt(survey.createdAt)}
                      </li>
                    ))}
                  </ul>
                ) : <p className="analytics-muted">No earlier surveys within 1 hour of this survey’s time of day.</p>}
              </div>
            </>
          )}
        </section>
      )}

      <p className="analytics-muted">
        Flagged items use the latest survey per floor within the selected filters. Red indicates
        occupancy beyond capacity; amber indicates extra seats recorded.
      </p>
      <div className="analytics-columns analytics-usage-columns">
        {rankings(
          'Most-used furniture',
          stats.furniture.filter(item => item.observed > 0),
          10,
          flaggedFurniture
        )}
        {noDataPanel('Furniture with no data', stats.furniture.filter(item => item.observed === 0))}
        {noDataPanel('Survey areas with no data', stats.areas.filter(area => area.observed === 0))}
      </div>
      <section className="analytics-panel">
        <h3>Recorded activities (occupied seats)</h3>
        {stats.activities.length ? (
          stats.activities.map(activity => (
            <div className="analytics-activity" key={activity.name}>
              <span>{activity.name}</span>
              <strong>{activity.count}</strong>
            </div>
          ))
        ) : <p className="analytics-muted">No activities recorded.</p>}
      </section>
    </div>
  );
}
