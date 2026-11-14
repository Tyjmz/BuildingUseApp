import { useMemo, useState } from 'react';
import type { Survey, Region } from '../services/spaceUseService';
import { getFurnitureTypes, getRegions } from '../services/spaceUseService';
import { buildAnalytics, buildAreaReadings, exportAnalyticsCSV, filterSurveys, type Usage } from '../services/analyticsService';
import './surveyAnalytics.css';

type Props = { surveys: Survey[]; onStartSurvey?: () => void };
const percent = (u: Usage) => u.rate === null ? 'No data yet' : `${u.rate}%`;
export default function SurveyAnalytics({ surveys, onStartSurvey }: Props) {
  const [floor, setFloor] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [fromTime, setFromTime] = useState('');
  const [toTime, setToTime] = useState('');
  const [selectedArea, setSelectedArea] = useState<string | null>(null);
  const [heatmap, setHeatmap] = useState(true);
  const furnitureTypes = useMemo(() => getFurnitureTypes(), []);
  const floorNames = useMemo(() => [...new Set(surveys.map(s => s.floorName))].sort(), [surveys]);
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
  const mapFloor = floor === 'all' ? (stats.floors[0]?.floor ?? floorNames[0]) : floor;
  const mapSurveys = filtered.filter(s => s.floorName === mapFloor);
  const mapRegions: Region[] = mapSurveys.find(s => s.regions?.length)?.regions ?? (mapFloor ? getRegions(mapFloor) : []);
  const mapStats = useMemo(
    () => buildAnalytics(mapSurveys, getRegions, furnitureTypes),
    [mapSurveys, furnitureTypes]
  );
  const regionRate = new Map(mapStats.areas.map(u => [u.id.split('|').slice(1).join('|'),u]));
  const selectedAreaRegion = mapRegions.find(region => region.id === selectedArea);
  const selectedAreaUsage = selectedArea ? regionRate.get(selectedArea) : undefined;
  const selectedAreaReadings = useMemo(
    () => selectedArea ? buildAreaReadings(mapSurveys, selectedArea, getRegions, furnitureTypes) : [],
    [mapSurveys, selectedArea, furnitureTypes]
  );
  const color = (rate: number) => rate >= 75 ? '#c65e46' : rate >= 50 ? '#e4a24b' : rate >= 25 ? '#b6b95b' : '#4b9a7e';
  function rankings(title: string, values: Usage[], limit = 8) {
    return <section className="analytics-panel"><h3>{title}</h3>{!values.length ? <p className="analytics-muted">No matching observations.</p> : values.slice(0,limit).map(u => <div className="analytics-rank" key={u.id}><div className="analytics-rank-head"><span title={u.id}>{u.floor !== mapFloor ? `${u.floor} · ` : ''}{u.name}</span><strong>{percent(u)}</strong></div><div className="analytics-track"><span style={{width:`${Math.min(u.rate ?? 0, 100)}%`}}/></div><small>{u.occupied} occupants · {u.seats} available seats · {u.observed} observed · {u.unobserved} not observed · {u.samples} records</small></div>)}</section>;
  }
  function noDataPanel(title: string, values: Usage[]) {
    return <section className="analytics-panel">
      <h3>{title}</h3>
      {values.length ? <div className="analytics-no-data-list">
        {values.map(usage => <div className="analytics-no-data-row" key={usage.id}>
          <div><strong>{usage.name}</strong><small>{usage.floor}</small></div>
          <span>{usage.seats ? `${usage.observed} / ${usage.seats} seats observed` : 'No seats recorded'}</span>
        </div>)}
      </div> : <p className="analytics-muted">No items found.</p>}
    </section>;
  }
  if (!surveys.length) return <section className="analytics-empty"><h2>No surveys to analyze</h2><p>Complete and save a survey to see floor comparisons, seat usage, and heatmaps.</p>{onStartSurvey && <button onClick={onStartSurvey}>Start survey</button>}</section>;
  return <div className="analytics-dashboard">
    <header className="analytics-heading"><div><h1>Survey analytics</h1><p>Recorded occupants as a share of available seats across saved survey snapshots.</p></div><button onClick={() => exportAnalyticsCSV(stats)} disabled={!filtered.length}>Export CSV</button></header>
    <div className="analytics-filters">
      <label>Floor<select value={floor} onChange={e => {setFloor(e.target.value);setSelectedArea(null);}}><option value="all">All floors</option>{floorNames.map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      <label>From date<input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}/></label>
      <label>To date<input type="date" value={toDate} onChange={e => setToDate(e.target.value)}/></label>
      <label>Time from<input type="time" value={fromTime} onChange={e => setFromTime(e.target.value)}/></label>
      <label>Time to<input type="time" value={toTime} onChange={e => setToTime(e.target.value)}/></label>
      <button onClick={() => {
        setFloor('all');
        setFromDate('');
        setToDate('');
        setFromTime('');
        setToTime('');
        setSelectedArea(null);
      }}>Reset filters</button>
      <small className="analytics-filter-hint">Times use your local time and apply each day.</small>
    </div>
    <div className="analytics-kpis"><div><span>Surveys</span><strong>{stats.surveyCount}</strong></div><div><span>Occupancy / available seats</span><strong>{percent(stats.total)}</strong></div><div><span>Recorded occupants</span><strong>{stats.total.occupied}</strong></div><div><span>Seats observed / total</span><strong>{stats.total.observed} / {stats.total.seats}</strong></div></div>
    <p className="analytics-muted">Rates divide recorded occupants by total available seats, including seats not observed. They may exceed 100% when an item is overcrowded. Surveys with no observed seats show no rate.</p>
    <div className="analytics-columns">{rankings('Floor comparison',stats.floors,20)}{rankings('Most-used sections',stats.areas.filter(area => area.observed > 0),12)}</div>
    <section className="analytics-panel"><div className="analytics-panel-head"><h3>Interactive occupancy heatmap · {mapFloor ?? 'No floor'}</h3><label><input type="checkbox" checked={heatmap} onChange={e=>setHeatmap(e.target.checked)}/> Heatmap colors</label></div>
      {mapFloor && <svg className="analytics-map" viewBox="0 0 550 360" role="img" aria-label={`Occupancy heatmap for ${mapFloor}`}>
        <image href={`/assets/floorplans/libraryfloor${mapFloor.replace('Floor ','')}.svg`} x="0" y="0" width="550" height="360" preserveAspectRatio="none"/>
        {mapRegions.map(r => {const u=regionRate.get(r.id);const active=selectedArea===r.id;const hasData=u?.rate!==null&&u!==undefined;return <polygon key={r.id} points={r.points.map(p=>`${p.x},${360-p.y}`).join(' ')} fill={heatmap && hasData ? color(u.rate ?? 0) : '#4b9a7e'} fillOpacity={hasData ? (active ? .72 : .40) : .08} stroke={active?'#173d37':'#176b5e'} strokeWidth={active?3:1.2} vectorEffect="non-scaling-stroke" tabIndex={0} role="button" aria-label={`${r.name}: ${hasData ? `${u.rate}% occupancy` : 'no observations'}`} onClick={()=>setSelectedArea(active?null:r.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedArea(active?null:r.id);}}}><title>{r.name}: {hasData ? `${u.rate}% (${u.occupied}/${u.seats} available seats)` : 'No observations'}</title></polygon>;})}
      </svg>}
      <div className="analytics-legend"><span>Low</span>{['#4b9a7e','#b6b95b','#e4a24b','#c65e46'].map(c=><i key={c} style={{background:c}}/>)}<span>High</span><small>Unobserved areas appear faint.</small></div>
      {selectedAreaRegion && <section className="analytics-selection" aria-live="polite">
        <div className="analytics-selection-heading">
          <div><h4>{selectedAreaRegion.name}</h4><p>{selectedAreaRegion.room}</p></div>
          <button type="button" onClick={() => setSelectedArea(null)}>Clear focus</button>
        </div>
        <div className="analytics-area-summary">
          <div><span>Occupants / seats</span><strong>{selectedAreaUsage ? `${selectedAreaUsage.occupied} / ${selectedAreaUsage.seats}` : 'No data yet'}</strong></div>
          <div><span>Seats observed</span><strong>{selectedAreaUsage ? `${selectedAreaUsage.observed} / ${selectedAreaUsage.seats}` : 'No data yet'}</strong></div>
          <div><span>Occupancy rate</span><strong>{selectedAreaUsage ? percent(selectedAreaUsage) : 'No data yet'}</strong></div>
          <div><span>Survey readings</span><strong>{selectedAreaUsage?.samples ?? 0}</strong></div>
        </div>
        <h5>Furniture readings</h5>
        {selectedAreaReadings.length ? <div className="analytics-area-readings">
          {selectedAreaReadings.map(reading => <div className="analytics-area-reading" key={reading.id}>
            <div><strong>{reading.name}</strong><span>{reading.floor}</span></div>
            <strong>{reading.occupied} / {reading.seats} occupants / seats</strong>
            <small>{reading.observed} seats observed · {reading.samples} item readings{reading.occupied > reading.seats ? ' · Overcrowded' : ''}</small>
          </div>)}
        </div> : <p className="analytics-muted">No furniture readings recorded in this area.</p>}
      </section>}
    </section>
    <div className="analytics-columns analytics-usage-columns">
      {rankings('Most-used furniture',stats.furniture.filter(item => item.observed > 0),10)}
      {noDataPanel('Furniture with no data',stats.furniture.filter(item => item.observed === 0))}
      {noDataPanel('Survey areas with no data',stats.areas.filter(area => area.observed === 0))}
    </div>
    <section className="analytics-panel"><h3>Recorded activities (occupied seats)</h3>{stats.activities.length ? stats.activities.map(a=><div className="analytics-activity" key={a.name}><span>{a.name}</span><strong>{a.count}</strong></div>):<p className="analytics-muted">No activities recorded.</p>}</section>
  </div>;
}
