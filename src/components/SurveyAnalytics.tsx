import { useMemo, useState } from 'react';
import type { Survey, Region } from '../services/spaceUseService';
import { getRegions } from '../services/spaceUseService';
import { buildAnalytics, exportAnalyticsCSV, type Usage } from '../services/analyticsService';
import './surveyAnalytics.css';

type Props = { surveys: Survey[]; onStartSurvey?: () => void };
const percent = (u: Usage) => u.rate === null ? 'No data yet' : `${u.rate}%`;
export default function SurveyAnalytics({ surveys, onStartSurvey }: Props) {
  const [floor, setFloor] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selectedArea, setSelectedArea] = useState<string | null>(null);
  const [heatmap, setHeatmap] = useState(true);
  const floorNames = useMemo(() => [...new Set(surveys.map(s => s.floorName))].sort(), [surveys]);
  const filtered = useMemo(() => surveys.filter(s => {
    const day = s.createdAt.slice(0,10);
    return (floor === 'all' || s.floorName === floor) && (!from || day >= from) && (!to || day <= to);
  }), [surveys, floor, from, to]);
  const stats = useMemo(() => buildAnalytics(filtered, getRegions), [filtered]);
  const mapFloor = floor === 'all' ? (stats.floors[0]?.floor ?? floorNames[0]) : floor;
  const mapSurveys = filtered.filter(s => s.floorName === mapFloor);
  const mapRegions: Region[] = mapSurveys.find(s => s.regions?.length)?.regions ?? (mapFloor ? getRegions(mapFloor) : []);
  const mapStats = useMemo(() => buildAnalytics(mapSurveys, getRegions), [mapSurveys]);
  const regionRate = new Map(mapStats.areas.map(u => [u.id.split('|').slice(1).join('|'),u]));
  const color = (rate: number) => rate >= 75 ? '#c65e46' : rate >= 50 ? '#e4a24b' : rate >= 25 ? '#b6b95b' : '#4b9a7e';
  function rankings(title: string, values: Usage[], limit = 8) {
    return <section className="analytics-panel"><h3>{title}</h3>{!values.length ? <p className="analytics-muted">No matching observations.</p> : values.slice(0,limit).map(u => <div className="analytics-rank" key={u.id}><div className="analytics-rank-head"><span title={u.id}>{u.floor !== mapFloor ? `${u.floor} · ` : ''}{u.name}</span><strong>{percent(u)}</strong></div><div className="analytics-track"><span style={{width:`${u.rate ?? 0}%`}}/></div><small>{u.occupied} occupied · {u.observed} observed · {u.unobserved} not observed · {u.samples} records</small></div>)}</section>;
  }
  if (!surveys.length) return <section className="analytics-empty"><h2>No surveys to analyze</h2><p>Complete and save a survey to see floor comparisons, seat usage, and heatmaps.</p>{onStartSurvey && <button onClick={onStartSurvey}>Start survey</button>}</section>;
  return <div className="analytics-dashboard">
    <header className="analytics-heading"><div><h1>Survey analytics</h1><p>Observed seat occupancy across saved survey snapshots.</p></div><button onClick={() => exportAnalyticsCSV(stats)} disabled={!filtered.length}>Export CSV</button></header>
    <div className="analytics-filters"><label>Floor<select value={floor} onChange={e => {setFloor(e.target.value);setSelectedArea(null);}}><option value="all">All floors</option>{floorNames.map(n => <option key={n} value={n}>{n}</option>)}</select></label><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><button onClick={() => {setFloor('all');setFrom('');setTo('');setSelectedArea(null);}}>Reset filters</button></div>
    <div className="analytics-kpis"><div><span>Surveys</span><strong>{stats.surveyCount}</strong></div><div><span>Observed occupancy</span><strong>{percent(stats.total)}</strong></div><div><span>Occupied seat observations</span><strong>{stats.total.occupied}</strong></div><div><span>Seats observed / total</span><strong>{stats.total.observed} / {stats.total.seats}</strong></div></div>
    <p className="analytics-muted">Rates are occupied seat observations ÷ observed seats. Older surveys treat saved seats as observed based on their occupied value. Rankings compare stable furniture IDs and seat positions within each floor.</p>
    <div className="analytics-columns">{rankings('Floor comparison',stats.floors,20)}{rankings('Most-used sections',stats.areas,12)}</div>
    <section className="analytics-panel"><div className="analytics-panel-head"><h3>Interactive occupancy heatmap · {mapFloor ?? 'No floor'}</h3><label><input type="checkbox" checked={heatmap} onChange={e=>setHeatmap(e.target.checked)}/> Heatmap colors</label></div>
      {mapFloor && <svg className="analytics-map" viewBox="0 0 550 360" role="img" aria-label={`Occupancy heatmap for ${mapFloor}`}>
        <image href={`/assets/floorplans/libraryfloor${mapFloor.replace('Floor ','')}.svg`} x="0" y="0" width="550" height="360" preserveAspectRatio="none"/>
        {mapRegions.map(r => {const u=regionRate.get(r.id);const active=selectedArea===r.id;const hasData=u?.rate!==null&&u!==undefined;return <polygon key={r.id} points={r.points.map(p=>`${p.x},${360-p.y}`).join(' ')} fill={heatmap && hasData ? color(u.rate ?? 0) : '#4b9a7e'} fillOpacity={hasData ? (active ? .72 : .40) : .08} stroke={active?'#173d37':'#176b5e'} strokeWidth={active?3:1.2} vectorEffect="non-scaling-stroke" tabIndex={0} role="button" aria-label={`${r.name}: ${hasData ? `${u.rate}% occupancy` : 'no observations'}`} onClick={()=>setSelectedArea(active?null:r.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedArea(active?null:r.id);}}}><title>{r.name}: {hasData ? `${u.rate}% (${u.occupied}/${u.observed})` : 'No observations'}</title></polygon>;})}
      </svg>}
      <div className="analytics-legend"><span>Low</span>{['#4b9a7e','#b6b95b','#e4a24b','#c65e46'].map(c=><i key={c} style={{background:c}}/>)}<span>High</span><small>Unobserved areas appear faint.</small></div>
      {selectedArea && <p className="analytics-selection">{mapRegions.find(r=>r.id===selectedArea)?.name}: {regionRate.get(selectedArea)?.rate == null ? 'No data yet' : `${regionRate.get(selectedArea)?.rate}% occupancy`}</p>}
    </section>
    <div className="analytics-columns">{rankings('Most-used furniture',stats.furniture,10)}{rankings('Most-used individual seats',stats.seats,10)}</div>
    <section className="analytics-panel"><h3>Recorded activities (occupied seats)</h3>{stats.activities.length ? stats.activities.map(a=><div className="analytics-activity" key={a.name}><span>{a.name}</span><strong>{a.count}</strong></div>):<p className="analytics-muted">No activities recorded.</p>}</section>
  </div>;
}
