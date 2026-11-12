import { useMemo, useState } from 'react';
import type { Survey, Region } from '../services/spaceUseService';
import { getFurnitureTypes, getRegions } from '../services/spaceUseService';
import { buildAnalytics, buildFurnitureHeatmap, exportAnalyticsCSV, type FurnitureHeatSpot, type Usage } from '../services/analyticsService';
import './surveyAnalytics.css';

type Props = { surveys: Survey[]; onStartSurvey?: () => void };
const percent = (u: Usage) => u.rate === null ? 'No data yet' : `${u.rate}%`;
const recordedAt = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown time' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};
export default function SurveyAnalytics({ surveys, onStartSurvey }: Props) {
  const [floor, setFloor] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selectedArea, setSelectedArea] = useState<string | null>(null);
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string | null>(null);
  const [heatmapView, setHeatmapView] = useState<'area' | 'furniture'>('area');
  const [areaHeatmap, setAreaHeatmap] = useState(true);
  const floorNames = useMemo(() => [...new Set(surveys.map(s => s.floorName))].sort(), [surveys]);
  const filtered = useMemo(() => surveys.filter(s => {
    const day = s.createdAt.slice(0,10);
    return (floor === 'all' || s.floorName === floor) && (!from || day >= from) && (!to || day <= to);
  }), [surveys, floor, from, to]);
  const furnitureTypes = useMemo(() => getFurnitureTypes(), []);
  const stats = useMemo(() => buildAnalytics(filtered, getRegions, furnitureTypes), [filtered, furnitureTypes]);
  const mapFloor = floor === 'all' ? (stats.floors[0]?.floor ?? floorNames[0]) : floor;
  const mapSurveys = filtered.filter(s => s.floorName === mapFloor);
  const mapRegions: Region[] = mapSurveys.find(s => s.regions?.length)?.regions ?? (mapFloor ? getRegions(mapFloor) : []);
  const mapStats = useMemo(() => buildAnalytics(mapSurveys, getRegions, furnitureTypes), [mapSurveys, furnitureTypes]);
  const furnitureHeatmap = useMemo(() => buildFurnitureHeatmap(mapSurveys, furnitureTypes), [mapSurveys, furnitureTypes]);
  const flaggedFurniture = useMemo(() => {
    const flags = new Map<string, 'occupied-excess' | 'extra-seats'>();
    for (const surveyFloor of new Set(filtered.map(survey => survey.floorName))) {
      const heatmap = buildFurnitureHeatmap(
        filtered.filter(survey => survey.floorName === surveyFloor),
        furnitureTypes
      );
      if (!heatmap.referenceSurvey) continue;
      for (const spot of heatmap.furniture) {
        if (spot.occupiedExcess === 0 && spot.extraSeats === 0) continue;
        const status = spot.occupiedExcess > 0 ? 'occupied-excess' : 'extra-seats';
        flags.set(`${surveyFloor}|${spot.id}`, status);
        const item = heatmap.referenceSurvey.furniture.find(candidate => candidate.id === spot.id);
        item?.seats.forEach((_, index) => flags.set(`${surveyFloor}|${spot.id}|${index + 1}`, status));
      }
    }
    return flags;
  }, [filtered, furnitureTypes]);
  const regionRate = new Map(mapStats.areas.map(u => [u.id.split('|').slice(1).join('|'),u]));
  const color = (rate: number) => rate >= 75 ? '#c65e46' : rate >= 50 ? '#e4a24b' : rate >= 25 ? '#b6b95b' : '#4b9a7e';
  const selectedFurniture = furnitureHeatmap.furniture.find(item => item.id === selectedFurnitureId) ??
    furnitureHeatmap.furniture.find(item => item.extraSeats > 0 || item.occupiedExcess > 0) ??
    furnitureHeatmap.furniture[0];
  const furnitureColor = (item: FurnitureHeatSpot) =>
    item.occupiedExcess > 0 ? '#c65e46' : item.extraSeats > 0 ? '#e4a24b' : '#4b9a7e';
  function rankings(title: string, values: Usage[], limit = 8, flagMap?: Map<string, 'occupied-excess' | 'extra-seats'>) {
    return <section className="analytics-panel"><h3>{title}</h3>{!values.length ? <p className="analytics-muted">No matching observations.</p> : values.slice(0,limit).map(u => {
      const flag = flagMap?.get(u.id);
      const flagLabel = flag === 'occupied-excess' ? 'Occupied beyond capacity' : flag === 'extra-seats' ? 'Extra seats recorded' : null;
      return <div className={`analytics-rank${flag ? ` analytics-rank-flagged analytics-rank-${flag}` : ''}`} key={u.id}>
        <div className="analytics-rank-head"><span title={u.name}>{u.floor !== mapFloor ? `${u.floor} · ` : ''}{u.name}</span><strong>{flagLabel && <span className="analytics-flag-label">{flagLabel}</span>} {percent(u)}</strong></div>
        <div className="analytics-track"><span style={{width:`${u.rate ?? 0}%`}}/></div>
        <small>{u.occupied} occupied · {u.observed} observed · {u.unobserved} not observed · {u.samples} records</small>
      </div>;
    })}</section>;
  }
  if (!surveys.length) return <section className="analytics-empty"><h2>No surveys to analyze</h2><p>Complete and save a survey to see floor comparisons, seat usage, and heatmaps.</p>{onStartSurvey && <button onClick={onStartSurvey}>Start survey</button>}</section>;
  return <div className="analytics-dashboard">
    <header className="analytics-heading"><div><h1>Survey analytics</h1><p>Observed seat occupancy across saved survey snapshots.</p></div><button onClick={() => exportAnalyticsCSV(stats)} disabled={!filtered.length}>Export CSV</button></header>
    <div className="analytics-filters"><label>Floor<select value={floor} onChange={e => {setFloor(e.target.value);setSelectedArea(null);}}><option value="all">All floors</option>{floorNames.map(n => <option key={n} value={n}>{n}</option>)}</select></label><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><button onClick={() => {setFloor('all');setFrom('');setTo('');setSelectedArea(null);}}>Reset filters</button></div>
    <div className="analytics-kpis"><div><span>Surveys</span><strong>{stats.surveyCount}</strong></div><div><span>Observed occupancy</span><strong>{percent(stats.total)}</strong></div><div><span>Occupied seat observations</span><strong>{stats.total.occupied}</strong></div><div><span>Seats observed / total</span><strong>{stats.total.observed} / {stats.total.seats}</strong></div></div>
    <p className="analytics-muted">Rates are occupied seat observations ÷ observed seats. Older surveys treat saved seats as observed based on their occupied value. Furniture types are shown by name; records remain grouped by furniture item and seat position within each floor.</p>
    <div className="analytics-columns">{rankings('Floor comparison',stats.floors,20)}{rankings('Most-used sections',stats.areas,12)}</div>
    <div className="analytics-view-tabs" role="tablist" aria-label="Heatmap view">
      <button type="button" role="tab" aria-selected={heatmapView === 'area'} className={heatmapView === 'area' ? 'is-active' : ''} onClick={() => setHeatmapView('area')}>Area Heatmap</button>
      <button type="button" role="tab" aria-selected={heatmapView === 'furniture'} className={heatmapView === 'furniture' ? 'is-active' : ''} onClick={() => setHeatmapView('furniture')}>Furniture Heatmap</button>
    </div>
    {heatmapView === 'area' ? <section className="analytics-panel"><div className="analytics-panel-head"><h3>Area Heatmap · {mapFloor ?? 'No floor'}</h3><label><input type="checkbox" checked={areaHeatmap} onChange={e=>setAreaHeatmap(e.target.checked)}/> Heatmap colors</label></div>
      {mapFloor && <svg className="analytics-map" viewBox="0 0 550 360" role="img" aria-label={`Occupancy heatmap for ${mapFloor}`}>
        <image href={`/assets/floorplans/libraryfloor${mapFloor.replace('Floor ','')}.svg`} x="0" y="0" width="550" height="360" preserveAspectRatio="none"/>
        {mapRegions.map(r => {const u=regionRate.get(r.id);const active=selectedArea===r.id;const hasData=u?.rate!==null&&u!==undefined;return <polygon key={r.id} points={r.points.map(p=>`${p.x},${360-p.y}`).join(' ')} fill={areaHeatmap && hasData ? color(u.rate ?? 0) : '#4b9a7e'} fillOpacity={hasData ? (active ? .72 : .40) : .08} stroke={active?'#173d37':'#176b5e'} strokeWidth={active?3:1.2} vectorEffect="non-scaling-stroke" tabIndex={0} role="button" aria-label={`${r.name}: ${hasData ? `${u.rate}% occupancy` : 'no observations'}`} onClick={()=>setSelectedArea(active?null:r.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedArea(active?null:r.id);}}}><title>{r.name}: {hasData ? `${u.rate}% (${u.occupied}/${u.observed})` : 'No observations'}</title></polygon>;})}
      </svg>}
      <div className="analytics-legend"><span>Low</span>{['#4b9a7e','#b6b95b','#e4a24b','#c65e46'].map(c=><i key={c} style={{background:c}}/>)}<span>High</span><small>Unobserved areas appear faint.</small></div>
      {selectedArea && <p className="analytics-selection">{mapRegions.find(r=>r.id===selectedArea)?.name}: {regionRate.get(selectedArea)?.rate == null ? 'No data yet' : `${regionRate.get(selectedArea)?.rate}% occupancy`}</p>}
    </section> : <section className="analytics-panel"><div className="analytics-panel-head"><h3>Furniture Heatmap · {mapFloor ?? 'No floor'}</h3></div>
      {!furnitureHeatmap.referenceSurvey ? <p className="analytics-muted">No dated surveys are available for this floor and date range.</p> : <>
        <p className="analytics-muted"><strong>Reference survey:</strong> {furnitureHeatmap.referenceSurvey.title} · Recorded {recordedAt(furnitureHeatmap.referenceSurvey.createdAt)}</p>
        <p className="analytics-muted">Red markers exceed the type’s capacity in occupied seats. Amber markers have extra seats recorded, whether or not they are occupied. Historical comparison uses earlier same-floor surveys within 1 hour of this survey’s time of day.</p>
        <svg className="analytics-map furniture-heatmap-map" viewBox="0 0 550 360" role="img" aria-label={`Furniture heatmap for ${mapFloor}`}>
          <image href={`/assets/floorplans/libraryfloor${mapFloor.replace('Floor ','')}.svg`} x="0" y="0" width="550" height="360" preserveAspectRatio="none"/>
          {furnitureHeatmap.furniture.map(item => {
            const active = selectedFurniture?.id === item.id;
            const fill = furnitureColor(item);
            return <g key={item.id} className="furniture-heatmap-marker" transform={`translate(${item.x},${360-item.y})`} tabIndex={0} role="button" aria-label={`${item.name}: ${item.occupied} occupied, intended capacity ${item.capacity}`} onClick={() => setSelectedFurnitureId(item.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedFurnitureId(item.id); } }}>
              {active && <circle r="13" fill="none" stroke="#173d37" strokeWidth="2"/>}
              <circle r="8" fill={fill} stroke="#fff" strokeWidth="2"/>
              <title>{item.name}: {item.occupied} occupied / {item.capacity} intended capacity; {item.extraSeats} extra seats recorded</title>
            </g>;
          })}
        </svg>
        <div className="analytics-legend furniture-heatmap-legend"><i style={{background:'#4b9a7e'}}/><span>Within capacity</span><i style={{background:'#e4a24b'}}/><span>Extra seats recorded</span><i style={{background:'#c65e46'}}/><span>Occupied beyond capacity</span></div>
        {selectedFurniture && <div className="furniture-heatmap-details"><h4>{selectedFurniture.name}</h4>
          <p>{selectedFurniture.occupied} occupied of {selectedFurniture.capacity} intended seats · {selectedFurniture.seatCount} seats recorded
            {selectedFurniture.extraSeats > 0 && ` · ${selectedFurniture.extraSeats} extra seat${selectedFurniture.extraSeats === 1 ? '' : 's'}`}
            {selectedFurniture.occupiedExcess > 0 && ` · ${selectedFurniture.occupiedExcess} occupied beyond capacity`}
          </p>
          <p>{selectedFurniture.previousAverage === null ? 'No matching prior observations for this furniture item.' : `Similar-time average: ${selectedFurniture.previousAverage.toFixed(1)} occupied across ${selectedFurniture.previousSamples} prior survey${selectedFurniture.previousSamples === 1 ? '' : 's'}${selectedFurniture.occupied - selectedFurniture.previousAverage >= 0 ? ' · +' : ' · '}${(selectedFurniture.occupied - selectedFurniture.previousAverage).toFixed(1)} vs. average`}</p>
        </div>}
        <div className="furniture-heatmap-history"><strong>Earlier similar-time surveys ({furnitureHeatmap.comparisonSurveys.length})</strong>
          {furnitureHeatmap.comparisonSurveys.length ? <ul>{furnitureHeatmap.comparisonSurveys.map(survey => <li key={survey.id}>{survey.title} · Recorded {recordedAt(survey.createdAt)}</li>)}</ul> : <p className="analytics-muted">No earlier surveys within 1 hour of this survey’s time of day.</p>}
        </div>
      </>}
    </section>}
    <p className="analytics-muted">Flagged items are based on the latest survey per floor in the current date range. Red indicates occupied beyond capacity; amber indicates extra seats recorded.</p>
    <div className="analytics-columns">{rankings('Most-used furniture',stats.furniture,10,flaggedFurniture)}{rankings('Most-used individual seats',stats.seats,10,flaggedFurniture)}</div>
    <section className="analytics-panel"><h3>Recorded activities (occupied seats)</h3>{stats.activities.length ? stats.activities.map(a=><div className="analytics-activity" key={a.name}><span>{a.name}</span><strong>{a.count}</strong></div>):<p className="analytics-muted">No activities recorded.</p>}</section>
  </div>;
}
