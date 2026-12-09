import { useEffect, useMemo, useState } from 'react';
import PageToolbar from './PageToolbar';
import FurnitureGlyph, { getFurnitureGlyphBounds } from './FurnitureGlyph';
import OutletGlyph from './OutletGlyph';
import type { Survey, Region } from '../services/spaceUseService';
import { getFurnitureTypes } from '../services/spaceUseService';
import { getBuildings, getBuildingFloors, resolveFloorPlan } from '../services/buildingStore';
import {
  buildAnalytics,
  buildAreaReadings,
  buildFurnitureHeatmap,
  buildOutletProximity,
  filterSurveys,
  getSurveyFloorLabel,
  getSurveyFloorScopeKey,
  meetsMinimumSurveySessions,
  type Usage
} from '../services/analyticsService';
import './surveyAnalytics.css';

type Props = { surveys: Survey[]; onStartSurvey?: () => void };

const percent = (usage: Usage) =>
  usage.rate === null ? 'No data yet' : `${usage.rate}%`;

const HEATMAP_COLORS = [
  '#176b5e',
  '#2f806a',
  '#4b9871',
  '#70a95f',
  '#98ad4d',
  '#b9a63a',
  '#d39a35',
  '#dc7a35',
  '#d34e3f',
  '#b72f35'
];

function getHeatmapColor(rate: number): string {
  const index = Math.max(0, Math.min(9, Math.floor(rate / 10)));
  return HEATMAP_COLORS[index];
}

function recordedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Unknown time'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function getAreaColor(rate: number): string {
  return getHeatmapColor(rate);
}

function getFurnitureColor(rate: number | null, sessions: number): string {
  if (rate === null) return '#bfc7c3';
  if (sessions < 2) return '#829089';
  return getAreaColor(rate);
}

function outletConfidence(observedSeats: number): string {
  if (observedSeats >= 100) return 'Strong sample';
  if (observedSeats >= 50) return 'Moderate sample';
  return 'Limited sample';
}

function HeatmapLegend({ showOutlets }: { showOutlets: boolean }) {
  return (
    <div className="analytics-detailed-legend" aria-label="Heatmap legend">
      <div className="analytics-occupancy-scale">
        <div className="analytics-occupancy-scale-title">
          <strong>Observed-seat occupancy</strong>
          <span>0% to 100%</span>
        </div>
        <div className="analytics-occupancy-gradient" aria-hidden="true" />
        <div className="analytics-occupancy-ticks" aria-hidden="true">
          {['0%', '10%', '20%', '30%', '40%', '50%', '60%', '70%', '80%', '90%', '100%'].map(label => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <div className="analytics-occupancy-bands" aria-label="Occupancy color bands">
          {HEATMAP_COLORS.map((color, index) => (
            <span
              key={color}
              style={{ background: color }}
              title={`${index * 10}-${index === 9 ? 100 : index * 10 + 9}%`}
            >
              {index === 0 ? '0–9' : index === 9 ? '90–100' : `${index * 10}–${index * 10 + 9}`}
            </span>
          ))}
        </div>
      </div>
      <div className="analytics-state-legend">
        <span><i className="analytics-legend-insufficient" />Insufficient observations (&lt;2 sessions)</span>
        <span><i className="analytics-legend-no-data" />No observed seats</span>
        {showOutlets && (
          <>
            <span><i className="analytics-legend-outlet usable" />Usable outlet</span>
            <span><i className="analytics-legend-outlet not-working" />Not working outlet</span>
            <span><i className="analytics-legend-outlet unknown">?</i>Unknown outlet</span>
          </>
        )}
      </div>
    </div>
  );
}

export default function SurveyAnalytics({ surveys, onStartSurvey }: Props) {
  const [floor, setFloor] = useState('all');
  const [surveyId, setSurveyId] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [fromTime, setFromTime] = useState('');
  const [toTime, setToTime] = useState('');
  const [selectedArea, setSelectedArea] = useState<string | null>(null);
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string | null>(null);
  const [heatmapView, setHeatmapView] = useState<'area' | 'furniture'>('area');
  const [areaHeatmap, setAreaHeatmap] = useState(true);
  const [floorPlanSrc, setFloorPlanSrc] = useState('');
  const [minimumSessions, setMinimumSessions] = useState(1);
  const [showOutlets, setShowOutlets] = useState(false);
  const [heatmapZoom, setHeatmapZoom] = useState(1);
  const [showAdvancedSearch, setShowAdvancedSearch] = useState(false);

  const furnitureTypes = useMemo(() => getFurnitureTypes(), []);
  const floorOptions = useMemo(
    () => [...new Map(surveys.map(survey => [
      getSurveyFloorScopeKey(survey),
      { id: getSurveyFloorScopeKey(survey), label: getSurveyFloorLabel(survey) }
    ])).values()].sort((first, second) => first.label.localeCompare(second.label)),
    [surveys]
  );
  const surveyOptions = useMemo(() => {
    const baseMatches = filterSurveys(surveys, {
      floor: floor === 'all' ? null : floor,
      fromDate,
      toDate,
      fromTime,
      toTime
    });
    return [...baseMatches]
      .sort((first, second) => {
        const firstTime = new Date(first.createdAt).getTime();
        const secondTime = new Date(second.createdAt).getTime();
        return (Number.isFinite(secondTime) ? secondTime : 0) -
          (Number.isFinite(firstTime) ? firstTime : 0);
      })
      .map(survey => ({
        id: survey.id,
        label: `${survey.title} · ${getSurveyFloorLabel(survey)} · ${recordedAt(survey.createdAt)}`
      }));
  }, [surveys, floor, fromDate, toDate, fromTime, toTime]);
  const filtered = useMemo(
    () => filterSurveys(surveys, {
      floor: floor === 'all' ? null : floor,
      surveyId: surveyId === 'all' ? undefined : surveyId,
      fromDate,
      toDate,
      fromTime,
      toTime
    }),
    [surveys, floor, surveyId, fromDate, toDate, fromTime, toTime]
  );
  const stats = useMemo(
    () => buildAnalytics(filtered, furnitureTypes),
    [filtered, furnitureTypes]
  );
  const mapScopeKey = floor === 'all'
    ? [...stats.floors].sort((first, second) => second.samples - first.samples)[0]?.id
      ?? floorOptions[0]?.id
    : floor;
  const mapFloor = floorOptions.find(option => option.id === mapScopeKey)?.label
    ?? stats.floors.find(item => item.id === mapScopeKey)?.floor;
  const mapSurveys = useMemo(
    () => filtered.filter(survey => getSurveyFloorScopeKey(survey) === mapScopeKey),
    [filtered, mapScopeKey]
  );
  const mapOutlets = mapSurveys.find(survey => Array.isArray(survey.outlets))?.outlets ?? [];
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setFloorPlanSrc('');

    async function loadFloorPlan() {
      const reference = mapSurveys.find(survey =>
        survey.buildingId && survey.floorStableId
      ) ?? mapSurveys[0];
      if (!reference) return;

      for (const building of getBuildings()) {
        if (reference.buildingId && building.id !== reference.buildingId) continue;
        for (const floor of getBuildingFloors(building.id)) {
          const matches = reference.floorStableId
            ? floor.stableId === reference.floorStableId
            : String(floor.id) === String(reference.floorId) ||
              floor.name === reference.floorName;
          if (!matches) continue;

          const resolvedUrl = await resolveFloorPlan(floor);
          if (!active) {
            if (resolvedUrl.startsWith('blob:')) URL.revokeObjectURL(resolvedUrl);
            return;
          }
          objectUrl = resolvedUrl.startsWith('blob:') ? resolvedUrl : '';
          setFloorPlanSrc(resolvedUrl);
          return;
        }
      }
    }

    void loadFloorPlan();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mapSurveys]);
  const mapRegions: Region[] = mapSurveys.find(survey => survey.regions?.length)?.regions ?? [];
  const mapStats = useMemo(
    () => buildAnalytics(mapSurveys, furnitureTypes),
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

  const regionRate = new Map(
    mapStats.areas
      .filter(usage => usage.id.startsWith(`${mapScopeKey}|region:`))
      .map(usage => [usage.id.slice(`${mapScopeKey}|region:`.length), usage])
  );
  const selectedAreaRegion = mapRegions.find(region => region.id === selectedArea);
  const selectedAreaUsage = selectedArea ? regionRate.get(selectedArea) : undefined;
  const selectedAreaReadings = useMemo(
    () => selectedArea
      ? buildAreaReadings(mapSurveys, selectedArea, furnitureTypes)
      : [],
    [mapSurveys, selectedArea, furnitureTypes]
  );
  const selectedFurniture = furnitureHeatmap.furniture.find(
    item => item.id === selectedFurnitureId
  ) ?? furnitureHeatmap.furniture[0];

  function rankings(
    title: string,
    values: Usage[],
    limit = 8
  ) {
    return (
      <section className="analytics-panel analytics-ranking-panel">
        <h3>{title}</h3>
        <div
          className="analytics-ranking-list"
          role="region"
          aria-label={`${title} results`}
          tabIndex={0}
        >
          {!values.length ? (
            <p className="analytics-muted">No matching observations.</p>
          ) : values.slice(0, limit).map(usage => (
            <div className="analytics-rank" key={usage.id}>
              <div className="analytics-rank-head">
                <span title={usage.name}>
                  {usage.floor !== mapFloor ? `${usage.floor} · ` : ''}{usage.name}
                </span>
                <strong>{percent(usage)}</strong>
              </div>
              <div className="analytics-track">
                <span style={{ width: `${Math.min(usage.rate ?? 0, 100)}%` }} />
              </div>
              <small>
                {usage.occupied}/{usage.observed} seats ·{' '}
                {usage.coverage === null ? '—' : `${usage.coverage}%`} coverage ·{' '}
                {usage.samples} {usage.samples === 1 ? 'survey' : 'surveys'}
                {usage.samples < 2 && (
                  <span
                    className="analytics-sample-warning"
                    title="At least two survey sessions are needed to indicate a trend."
                  >
                    {' '}· needs 2+
                  </span>
                )}
              </small>
            </div>
          ))}
        </div>
      </section>
    );
  }

  function noDataPanel(title: string, values: Usage[]) {
    return (
      <section className="analytics-panel analytics-ranking-panel">
        <h3>{title}</h3>
        <div
          className="analytics-ranking-list"
          role="region"
          aria-label={`${title} results`}
          tabIndex={0}
        >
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
                      ? `${usage.observed}/${usage.seats} observed · ${usage.samples} ${usage.samples === 1 ? 'survey' : 'surveys'}`
                      : 'No seats recorded'}
                  </span>
                </div>
              ))}
            </div>
          ) : <p className="analytics-muted">No items found.</p>}
        </div>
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
      <PageToolbar title="Survey analytics" />
      <p className="analytics-muted">
        Occupancy = occupied ÷ observed seats. Coverage = observed ÷ total seats.
      </p>

      <div className="analytics-filters">
        <label>
          Floor
          <select
            value={floor}
            onChange={event => {
              setFloor(event.target.value);
              setSurveyId('all');
              setSelectedArea(null);
              setSelectedFurnitureId(null);
            }}
          >
            <option value="all">All floors</option>
            {floorOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <label>
          Survey
          <select
            value={surveyId}
            onChange={event => {
              setSurveyId(event.target.value);
              setSelectedArea(null);
              setSelectedFurnitureId(null);
            }}
          >
            <option value="all">All surveys</option>
            {surveyOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <button
          type="button"
          className="analytics-advanced-toggle"
          aria-expanded={showAdvancedSearch}
          aria-controls="analytics-advanced-search"
          onClick={() => setShowAdvancedSearch(open => !open)}
        >
          {showAdvancedSearch ? 'Hide advanced search' : 'Advanced search'}
        </button>
        <button
          type="button"
          onClick={() => {
            setFloor('all');
            setSurveyId('all');
            setFromDate('');
            setToDate('');
            setFromTime('');
            setToTime('');
            setShowAdvancedSearch(false);
            setSelectedArea(null);
            setSelectedFurnitureId(null);
          }}
        >
          Reset filters
        </button>
        <div
          id="analytics-advanced-search"
          className={`analytics-advanced-search${showAdvancedSearch ? ' is-open' : ''}`}
          hidden={!showAdvancedSearch}
        >
          <label>
            From date
            <input type="date" value={fromDate} onChange={event => {
              setFromDate(event.target.value);
              setSurveyId('all');
            }} />
          </label>
          <label>
            To date
            <input type="date" value={toDate} onChange={event => {
              setToDate(event.target.value);
              setSurveyId('all');
            }} />
          </label>
          <label>
            Time from
            <input type="time" value={fromTime} onChange={event => {
              setFromTime(event.target.value);
              setSurveyId('all');
            }} />
          </label>
          <label>
            Time to
            <input type="time" value={toTime} onChange={event => {
              setToTime(event.target.value);
              setSurveyId('all');
            }} />
          </label>
          <small className="analytics-filter-hint">
            Times use your local time and apply each day.
          </small>
        </div>
      </div>

      <div className="analytics-kpis">
        <div><span>Surveys</span><strong>{stats.surveyCount}</strong></div>
        <div><span>Seat occupancy</span><strong>{percent(stats.total)}</strong></div>
        <div><span>Occupied / observed</span><strong>{stats.total.occupied} / {stats.total.observed}</strong></div>
        <div>
          <span>Coverage</span>
          <strong>{stats.total.coverage === null ? 'Not available' : `${stats.total.coverage}%`}</strong>
        </div>
      </div>
      <p className="analytics-muted">
        Observed {stats.total.observed}/{stats.total.seats} seats · Room occupants {stats.total.roomOccupants} ·{' '}
        Additional occupants {stats.total.extraOccupants}.
      </p>

      <section className="analytics-panel outlet-proximity-panel">
        <h3>Outlet proximity · {mapFloor ?? 'No floor'}</h3>
        <div className="outlet-proximity-summary" aria-label="Outlet survey coverage">
          <div>
            <span>Survey layouts</span>
            <strong>{outletProximity.eligibleSurveys} of {outletProximity.totalSurveys} included</strong>
          </div>
          <div>
            <span>Usable outlet records across surveys</span>
            <strong>{outletProximity.usableOutlets}</strong>
          </div>
          <div>
            <span>Observed-seat positions</span>
            <strong>{outletProximity.observedSeats}</strong>
          </div>
        </div>
        {outletProximity.totalSurveys > outletProximity.eligibleSurveys && (
          <p className="outlet-proximity-limited" role="note">
            {outletProximity.missingSnapshotSurveys > 0 &&
              `${outletProximity.missingSnapshotSurveys} missing snapshot${outletProximity.missingSnapshotSurveys === 1 ? '' : 's'}`}
            {outletProximity.missingSnapshotSurveys > 0 &&
              outletProximity.knownEmptySurveys + outletProximity.noUsableOutletSurveys +
              outletProximity.malformedOutletSurveys > 0 && ' · '}
            {outletProximity.knownEmptySurveys > 0 &&
              `${outletProximity.knownEmptySurveys} known-empty`}
            {outletProximity.knownEmptySurveys > 0 &&
              outletProximity.noUsableOutletSurveys + outletProximity.malformedOutletSurveys > 0 && ' · '}
            {outletProximity.noUsableOutletSurveys > 0 &&
              `${outletProximity.noUsableOutletSurveys} with no usable outlets`}
            {outletProximity.noUsableOutletSurveys > 0 &&
              outletProximity.malformedOutletSurveys > 0 && ' · '}
            {outletProximity.malformedOutletSurveys > 0 &&
              `${outletProximity.malformedOutletSurveys} malformed`}
            {' excluded'}
          </p>
        )}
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
            {outletProximity.excludedObservedSeats > 0 && (
              <p className="outlet-proximity-limited" role="note">
                {outletProximity.excludedObservedSeats} observed seats excluded from bands because their furniture positions are not finite.
              </p>
            )}
            <div className="outlet-proximity-bands">
              {outletProximity.bands.map(band => (
                <div className="outlet-proximity-band" key={band.id}>
                  <strong>{band.label}</strong>
                  <span>{band.occupiedSeats} / {band.observedSeats} occupied / observed</span>
                  <span>{band.rate === null ? 'No observed seats' : `${band.rate}% occupied`}</span>
                  <small className={`outlet-confidence ${band.observedSeats < 50 ? 'is-limited' : ''}`}>
                    {outletConfidence(band.observedSeats)}
                  </small>
                </div>
              ))}
            </div>
            <p className="outlet-proximity-caution">
              Comparative floor-map distance; the floor plan has not been calibrated to physical units.
              This is a descriptive association, not evidence that proximity causes occupancy.
            </p>
            <details className="outlet-proximity-method">
              <summary>How this is calculated</summary>
              <p>
                The analysis uses each eligible survey’s own outlet snapshot and furniture positions.
                For every observed seat, it measures straight-line distance from that furniture marker
                to the nearest usable outlet: 0–50, &gt;50–100, or &gt;100 floor-map coordinate units.
                Unobserved seats, room occupants, additional occupants, and invalid furniture positions
                are excluded. Outlet statuses include {outletProximity.usableOutlets} usable,{' '}
                {outletProximity.notWorkingOutlets} not working, and {outletProximity.unknownOutlets} unknown
                records across eligible snapshots.
              </p>
            </details>
          </>
        )}
      </section>

      <div className="analytics-columns">
        {rankings('Floor usage', stats.floors, 20)}
        {rankings('Area usage', stats.areas.filter(area => area.observed > 0), 12)}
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
            <div className="analytics-map-controls">
              <label>
                <input
                  type="checkbox"
                  checked={areaHeatmap}
                  onChange={event => setAreaHeatmap(event.target.checked)}
                />
                Heatmap colors
              </label>
              <label>
                Min. surveys
                <select
                  value={minimumSessions}
                  onChange={event => setMinimumSessions(Number(event.target.value))}
                >
                  <option value="1">1+</option>
                  <option value="2">2+</option>
                  <option value="3">3+</option>
                  <option value="5">5+</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showOutlets}
                  onChange={event => setShowOutlets(event.target.checked)}
                />
                Show outlets
              </label>
              <button type="button" onClick={() => setHeatmapZoom(value => Math.min(value + 0.25, 2))}>+</button>
              <button type="button" onClick={() => setHeatmapZoom(value => Math.max(value - 0.25, 1))}>−</button>
              <button type="button" onClick={() => setHeatmapZoom(1)}>Fit</button>
            </div>
          </div>
          <p className="analytics-muted">
            The saved survey layout is overlaid on the floor plan. Area boundaries and furniture
            reflect the historical snapshot used by these surveys.
          </p>
          {mapFloor && (
            <svg
              className="analytics-map"
              viewBox={`${(550 - 550 / heatmapZoom) / 2} ${(360 - 360 / heatmapZoom) / 2} ${550 / heatmapZoom} ${360 / heatmapZoom}`}
              role="img"
              aria-label={`Occupancy heatmap for ${mapFloor}`}
            >
              {floorPlanSrc && (
                <image
                  href={floorPlanSrc}
                  x="0"
                  y="0"
                  width="550"
                  height="360"
                  preserveAspectRatio="xMidYMid meet"
                />
              )}
              {showOutlets && mapOutlets.map(outlet => (
                <g
                  key={outlet.id}
                  className="analytics-outlet-marker"
                  transform={`translate(${outlet.x} ${360 - outlet.y}) scale(2.2)`}
                  pointerEvents="none"
                >
                  <OutletGlyph status={outlet.status} />
                  <title>Outlet: {outlet.status === 'not-working' ? 'not working' : outlet.status}</title>
                </g>
              ))}
              {mapRegions.map(region => {
                const usage = regionRate.get(region.id);
                const active = selectedArea === region.id;
                const hasData = usage !== undefined && usage.rate !== null;
                const enoughObservations = meetsMinimumSurveySessions(
                  usage?.samples ?? 0,
                  minimumSessions
                );
                return (
                  <polygon
                    key={region.id}
                    points={region.points.map(point => `${point.x},${360 - point.y}`).join(' ')}
                    fill={areaHeatmap && hasData && enoughObservations
                      ? getAreaColor(usage.rate ?? 0)
                      : hasData
                        ? '#829089'
                        : '#bfc7c3'}
                    fillOpacity={hasData ? (active ? 0.72 : enoughObservations ? 0.4 : 0.2) : 0.08}
                    stroke={active ? '#173d37' : '#176b5e'}
                    strokeWidth={active ? 3 : 1.2}
                    vectorEffect="non-scaling-stroke"
                    tabIndex={0}
                    role="button"
                    aria-label={`${region.name}: ${hasData ? `${usage.rate}% observed-seat occupancy, ${usage.samples} survey sessions${enoughObservations ? '' : ', insufficient observations'}` : 'no observed seats'}`}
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
                        ? `${usage.rate}% observed-seat occupancy · ${usage.observed}/${usage.seats} seats observed · ${usage.samples} sessions${enoughObservations ? '' : ' · insufficient observations'}`
                        : 'No observed seats'}
                    </title>
                  </polygon>
                );
              })}
            </svg>
          )}
          <HeatmapLegend showOutlets={showOutlets} />

          {!mapRegions.length && (
            <p className="analytics-muted">
              No saved area layout is available for this floor. Older results remain unassigned rather than being mapped using today’s layout.
            </p>
          )}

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
                  <span>Occupied / observed seats</span>
                  <strong>
                    {selectedAreaUsage
                      ? `${selectedAreaUsage.occupied} / ${selectedAreaUsage.observed}`
                      : 'No data yet'}
                  </strong>
                </div>
                <div>
                  <span>Observation coverage</span>
                  <strong>
                    {selectedAreaUsage
                      ? selectedAreaUsage.coverage === null
                        ? 'Not available'
                        : `${selectedAreaUsage.coverage}%`
                      : 'No data yet'}
                  </strong>
                </div>
                <div>
                  <span>Observed-seat occupancy</span>
                  <strong>{selectedAreaUsage ? percent(selectedAreaUsage) : 'No data yet'}</strong>
                </div>
                <div>
                  <span>Distinct survey sessions</span>
                  <strong>
                    {selectedAreaUsage?.samples ?? 0}
                    {(selectedAreaUsage?.samples ?? 0) < 2 ? ' · Insufficient observations' : ''}
                  </strong>
                </div>
              </div>
              <h5>Furniture readings</h5>
              {selectedAreaReadings.length ? (
                <div className="analytics-area-readings">
                  {selectedAreaReadings.map(reading => (
                    <div className="analytics-area-reading" key={reading.id}>
                      <div><strong>{reading.name}</strong><span>{reading.floor}</span></div>
                      <strong>{reading.occupied} / {reading.observed} occupied / observed seats</strong>
                      <small>
                        {percent(reading)} occupancy ·{' '}
                        {reading.coverage === null ? 'Not available' : `${reading.coverage}%`} coverage ·{' '}
                        {reading.samples} survey sessions
                        {reading.samples < 2 ? ' · Insufficient observations' : ''}
                        {(reading.roomOccupants || reading.extraOccupants) > 0 &&
                          ` · ${reading.roomOccupants} room and ${reading.extraOccupants} additional occupants`}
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
            <div className="analytics-map-controls">
              <label>
                <input
                  type="checkbox"
                  checked={showOutlets}
                  onChange={event => setShowOutlets(event.target.checked)}
                />
                Show outlets
              </label>
              <button type="button" onClick={() => setHeatmapZoom(value => Math.min(value + 0.25, 2))}>+</button>
              <button type="button" onClick={() => setHeatmapZoom(value => Math.max(value - 0.25, 1))}>−</button>
              <button type="button" onClick={() => setHeatmapZoom(1)}>Fit</button>
            </div>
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
                Item trends combine only surveys with the same saved layout ID and version, floor,
                and furniture ID, within 1 hour of the reference survey’s time of day. Markers use
                the saved furniture positions over the current floor plan.
              </p>
              <svg
                className="analytics-map furniture-heatmap-map"
                viewBox={`${(550 - 550 / heatmapZoom) / 2} ${(360 - 360 / heatmapZoom) / 2} ${550 / heatmapZoom} ${360 / heatmapZoom}`}
                role="img"
                aria-label={`Furniture heatmap for ${mapFloor}`}
              >
                {floorPlanSrc && (
                  <image
                    href={floorPlanSrc}
                    x="0"
                    y="0"
                    width="550"
                    height="360"
                    preserveAspectRatio="xMidYMid meet"
                  />
                )}
                {showOutlets && furnitureHeatmap.referenceSurvey?.outlets?.map(outlet => (
                  <g
                    key={outlet.id}
                    className="analytics-outlet-marker"
                    transform={`translate(${outlet.x} ${360 - outlet.y}) scale(2.2)`}
                    pointerEvents="none"
                  >
                    <OutletGlyph status={outlet.status} />
                    <title>Outlet: {outlet.status === 'not-working' ? 'not working' : outlet.status}</title>
                  </g>
                ))}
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
                      aria-label={`${item.name}: ${item.rate === null ? 'no observed-seat rate' : `${item.rate}% observed-seat occupancy`}, ${item.sessions} survey sessions${item.sessions < 2 ? ', insufficient observations' : ''}`}
                      onClick={() => setSelectedFurnitureId(item.id)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedFurnitureId(item.id);
                        }
                      }}
                    >
                      {active && <circle r="13" fill="none" stroke="#173d37" strokeWidth="2" />}
                      {type?.mapIcon && <circle r="10" fill={getFurnitureColor(item.rate, item.sessions)} />}
                      <g transform={`rotate(${placement?.rotation ?? 0}) scale(${scale})`}>
                        <FurnitureGlyph
                          shape={type?.shape}
                          mapIcon={type?.mapIcon}
                          fill={getFurnitureColor(item.rate, item.sessions)}
                          stroke="#fff"
                          strokeWidth={2}
                        />
                      </g>
                      <circle r="12" fill="transparent" />
                      <title>
                        {item.name}: {item.rate === null ? 'no observed-seat rate' : `${item.rate}% observed-seat occupancy`};
                        {' '}{item.sessions} sessions{item.sessions < 2 ? ' · insufficient observations' : ''}
                      </title>
                    </g>
                  );
                })}
              </svg>
              <HeatmapLegend showOutlets={showOutlets} />
              <details className="analytics-marker-list">
                <summary>Choose a furniture marker</summary>
                <div>
                  {furnitureHeatmap.furniture.map(item => (
                    <button
                      type="button"
                      key={item.id}
                      className={selectedFurniture?.id === item.id ? 'is-active' : ''}
                      onClick={() => setSelectedFurnitureId(item.id)}
                    >
                      {item.name}
                      <span>{item.rate === null ? 'No observations' : `${item.rate}%`}</span>
                    </button>
                  ))}
                </div>
              </details>
              {selectedFurniture && (
                <div className="furniture-heatmap-details">
                  <h4>{selectedFurniture.name}</h4>
                  <p>
                    {selectedFurniture.occupied} / {selectedFurniture.observed} occupied / observed
                    seats · {selectedFurniture.seats} total seat observations ·{' '}
                    {selectedFurniture.rate === null ? 'No observed-seat rate' : `${selectedFurniture.rate}% occupancy`}
                    {' · '}{selectedFurniture.coverage === null
                      ? 'Coverage not available'
                      : `${selectedFurniture.coverage}% coverage`}{' · '}
                    {selectedFurniture.sessions} distinct survey sessions
                    {selectedFurniture.sessions < 2 ? ' · Insufficient observations' : ''}
                  </p>
                  <p>
                    Room occupants: {selectedFurniture.roomOccupants} · Additional occupants:{' '}
                    {selectedFurniture.extraOccupants} (excluded from seat occupancy)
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
                ) : <p className="analytics-muted">
                  No earlier survey has a matching saved layout and furniture identity within 1 hour.
                  Older surveys without that identity remain available in aggregate analytics, but are not paired as the same item.
                </p>}
              </div>
            </>
          )}
        </section>
      )}

      <div className="analytics-columns analytics-usage-columns">
        {rankings(
          'Furniture type usage',
          stats.furniture.filter(item => item.observed > 0),
          10
        )}
        {noDataPanel('Furniture types with no data', stats.furniture.filter(item => item.observed === 0))}
        {noDataPanel('Survey areas with no data', stats.areas.filter(area => area.observed === 0))}
      </div>
    </div>
  );
}
