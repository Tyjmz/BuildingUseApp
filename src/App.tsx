import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  IonAlert, IonApp, IonButton, IonContent, IonHeader, IonInput, IonModal, IonPage,
  IonSelect, IonSelectOption, IonTitle, IonToolbar,
} from '@ionic/react';
import { analyticsOutline, arrowBackOutline, checkmarkCircleOutline, cloudDownloadOutline, gridOutline, homeOutline, layersOutline, logOutOutline, peopleOutline, saveOutline, searchOutline } from 'ionicons/icons';
import { IonIcon } from '@ionic/react';
import FloorMap from './components/FloorMap';
import {
  createSurvey, downloadSurvey, FurnitureItem, getFloors, getFurnitureTypes, getInitialFurniture,
  getRegions, getSavedLayouts, getSavedSurveys, importSurveys, saveLayout, saveSurvey, summarizeSurvey, Survey,
} from './services/spaceUseService';

type Screen = 'login' | 'home' | 'survey' | 'saved' | 'analysis' | 'layout';
const ACTIVITIES = ['Studying', 'Computer', 'Entertainment'];
const BOARD_ACTIVITIES = ['Partition', 'Writing'];

/** Provides the application shell and coordinates screen-level state without embedding data rules. */
export default function App() {
  const floors = useMemo(() => getFloors(), []);
  const furnitureTypes = useMemo(() => getFurnitureTypes(), []);
  const [screen, setScreen] = useState<Screen>('login');
  const [surveyor, setSurveyor] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [surveys, setSurveys] = useState(getSavedSurveys());
  const [floorId, setFloorId] = useState(1);
  const [activeSurvey, setActiveSurvey] = useState<Survey | null>(null);
  const [furniture, setFurniture] = useState<FurnitureItem[]>([]);
  const layoutBaselineRef = useRef<FurnitureItem[]>([]);
  const [highlightedFurnitureTypeId, setHighlightedFurnitureTypeId] = useState<number | null>(null);
  const [selectedFurnitureIds, setSelectedFurnitureIds] = useState<string[]>([]);
  const selectedFurnitureIdsRef = useRef<string[]>([]);
  const [expandedFurnitureId, setExpandedFurnitureId] = useState<string | null>(null);
  const [selectedRegion, setSelectedRegion] = useState<string>();
  const [selectedSaved, setSelectedSaved] = useState<Survey | null>(null);
  const [analysisIds, setAnalysisIds] = useState<string[]>([]);
  const [layoutType, setLayoutType] = useState(1);
  const [addMode, setAddMode] = useState(false);
  const [notice, setNotice] = useState('');
  const [pendingFloorId, setPendingFloorId] = useState<number | null>(null);
  const [pendingLayoutAction, setPendingLayoutAction] = useState<(() => void) | null>(null);
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const pendingDeleteIdsRef = useRef<string[]>([]);
  const [pendingDeleteCount, setPendingDeleteCount] = useState(0);

  const floor = floors.find((candidate) => candidate.id === floorId) ?? floors[0];
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).toUpperCase();
  const regions = useMemo(() => getRegions(floor?.name ?? ''), [floor]);
  const selectedFurnitureItems = furniture.filter((item) => selectedFurnitureIds.includes(item.id));
  const selectedFurniture = selectedFurnitureItems.length === 1 ? selectedFurnitureItems[0] : null;
  const layoutDetailsFurniture = selectedFurniture ?? selectedFurnitureItems.find((item) => item.id === expandedFurnitureId);

  function updateFurnitureSelection(ids: string[]) {
    selectedFurnitureIdsRef.current = ids;
    setSelectedFurnitureIds(ids);
    setExpandedFurnitureId(null);
  }

  /** Validates and saves the surveyor identity before opening the app dashboard. */
  function submitLogin(event: FormEvent) {
    event.preventDefault();
    const name = `${firstName.trim()} ${lastName.trim()}`.trim();
    if (!name) return;
    setSurveyor(name);
    setScreen('home');
  }

  function hasUnsavedLayoutChanges() {
    return JSON.stringify(furniture) !== JSON.stringify(layoutBaselineRef.current);
  }

  function requestLayoutAction(action: () => void) {
    if (screen === 'layout' && hasUnsavedLayoutChanges()) {
      setPendingLayoutAction(() => action);
      return;
    }
    action();
  }

  function completeLayoutAction(saveChanges: boolean) {
    const action = pendingLayoutAction;
    if (!action) return;
    if (saveChanges) persistLayout();
    action();
    setPendingLayoutAction(null);
  }

  /** Creates a new observation using the saved floor layout or the supplied starter layout. */
  function startSurvey() {
    const savedLayout = getSavedLayouts()[floor.name];
    const startingFurniture = savedLayout ?? getInitialFurniture(floor.name);
    const survey = createSurvey(surveyor, floor, startingFurniture);
    setActiveSurvey(survey);
    setFurniture(survey.furniture);
    updateFurnitureSelection([]);
    setSelectedRegion(undefined);
    setScreen('survey');
  }

  function startLayout() {
    const layout = getSavedLayouts()[floor.name] ?? getInitialFurniture(floor.name);
    layoutBaselineRef.current = structuredClone(layout);
    setFurniture(layout);
    setAddMode(false);
    setScreen('layout');
  }

  /** Saves the active survey locally and refreshes dashboard data. */
  function persistActiveSurvey() {
    if (!activeSurvey) return;
    const completed = { ...activeSurvey, furniture: structuredClone(furniture) };
    const updated = saveSurvey(completed);
    setSurveys(updated);
    setActiveSurvey(completed);
    setNotice('Survey saved to this device');
  }

  /** Saves the current floor survey locally, then returns home. */
  function finishSurvey() {
    if (!activeSurvey) return;
    persistActiveSurvey();
    setScreen('home');
  }

  function switchFloor(nextFloorId: number) {
    const nextFloor = floors.find((item) => item.id === nextFloorId) ?? floors[0];
    setFloorId(nextFloor.id);
    setHighlightedFurnitureTypeId(null);
    setAddMode(false);
    updateFurnitureSelection([]);
    setSelectedRegion(undefined);
    if (screen === 'survey') {
      const nextFurniture = getSavedLayouts()[nextFloor.name] ?? getInitialFurniture(nextFloor.name);
      const nextSurvey = createSurvey(surveyor, nextFloor, nextFurniture);
      setActiveSurvey(nextSurvey);
      setFurniture(nextSurvey.furniture);
    } else {
      const nextFurniture = getSavedLayouts()[nextFloor.name] ?? getInitialFurniture(nextFloor.name);
      layoutBaselineRef.current = structuredClone(nextFurniture);
      setFurniture(nextFurniture);
    }
  }

  function requestFloorChange(nextFloorId: number) {
    if (nextFloorId === floorId) return;
    if (screen === 'layout') {
      requestLayoutAction(() => switchFloor(nextFloorId));
      return;
    }
    if (screen === 'survey' && activeSurvey) {
      setPendingFloorId(nextFloorId);
      return;
    }
    switchFloor(nextFloorId);
  }

  /** Applies an edit to one furniture item without mutating the state held by the map. */
  function updateFurniture(itemId: string, updater: (current: FurnitureItem) => FurnitureItem) {
    setFurniture((current) => current.map((item) => item.id === itemId ? updater(item) : item));
  }

  function applyToSelectedFurniture(updater: (item: FurnitureItem) => FurnitureItem) {
    setFurniture((current) => current.map((item) => selectedFurnitureIds.includes(item.id) ? updater(item) : item));
  }

  function setSelectedOccupancy(occupied: boolean) {
    applyToSelectedFurniture((item) => ({
      ...item,
      seats: item.seats.map((seat) => ({ ...seat, occupied })),
    }));
  }

  function setSelectedActivity(activity: string, enabled: boolean) {
    applyToSelectedFurniture((item) => ({
      ...item,
      seats: item.seats.map((seat) => ({
        ...seat,
        activity: enabled
          ? seat.activity.includes(activity) ? seat.activity : [...seat.activity, activity]
          : seat.activity.filter((entry) => entry !== activity),
      })),
    }));
  }

  function setSelectedWhiteboardActivity(activity: string, enabled: boolean) {
    applyToSelectedFurniture((item) => ({
      ...item,
      whiteboard: enabled
        ? item.whiteboard.includes(activity) ? item.whiteboard : [...item.whiteboard, activity]
        : item.whiteboard.filter((entry) => entry !== activity),
    }));
  }

  function moveSelectedFurniture(delta: { x: number; y: number }) {
    setFurniture((current) => {
      const selectedItems = current.filter((item) => selectedFurnitureIds.includes(item.id));
      if (!selectedItems.length) return current;
      const minX = Math.min(...selectedItems.map((item) => item.x));
      const maxX = Math.max(...selectedItems.map((item) => item.x));
      const minY = Math.min(...selectedItems.map((item) => item.y));
      const maxY = Math.max(...selectedItems.map((item) => item.y));
      const x = Math.max(-minX, Math.min(550 - maxX, delta.x));
      const y = Math.max(-minY, Math.min(360 - maxY, delta.y));
      return current.map((item) => selectedFurnitureIds.includes(item.id) ? {
        ...item,
        x: item.x + x,
        y: item.y + y,
      } : item);
    });
  }

  function removeFurnitureItems(itemIds: string[]) {
    const removedIds = new Set(itemIds);
    setFurniture((current) => current.filter((item) => !removedIds.has(item.id)));
    updateFurnitureSelection(selectedFurnitureIdsRef.current.filter((id) => !removedIds.has(id)));
  }

  function removeFurniture(itemId: string) {
    removeFurnitureItems([itemId]);
  }

  function deleteSelectedFurniture(itemIds: string[]) {
    if (itemIds.length === 0) return;
    const selectedIds = new Set(itemIds);
    setFurniture((current) => current.filter((item) => !selectedIds.has(item.id)));
    updateFurnitureSelection([]);
    pendingDeleteIdsRef.current = [];
    setPendingDeleteCount(0);
    setConfirmDeleteSelected(false);
  }

  function requestDeleteSelectedFurniture() {
    const itemIds = [...selectedFurnitureIdsRef.current];
    if (itemIds.length > 1) {
      pendingDeleteIdsRef.current = itemIds;
      setPendingDeleteCount(itemIds.length);
      setConfirmDeleteSelected(true);
    } else {
      deleteSelectedFurniture(itemIds);
    }
  }

  /** Adds furniture at a tapped map coordinate while layout editing is active. */
  function addFurnitureAt(point: { x: number; y: number }) {
    const definition = furnitureTypes.find((type) => type.ftype === layoutType);
    if (!definition) return;
    const newItem: FurnitureItem = { id: `custom-${Date.now()}`, 
      ...point, 
      typeId: definition.ftype,
      seats: Array.from({ length: definition.seats }, () => ({ occupied: false, activity: [] })), whiteboard: [] 
    };
    setFurniture((items) => [...items, newItem]);
    setNotice(`${definition.name} added`);
  }

  /** Saves layout changes for this floor independently from collected survey data. */
  function persistLayout() {
    saveLayout(floor.name, furniture);
    layoutBaselineRef.current = structuredClone(furniture);
    setNotice(`${floor.name} layout saved`);
  }

  /** Opens an imported survey and its floor map in a read-only review panel. */
  function viewSurvey(survey: Survey) { 
    setSelectedSaved(survey); 
  }

  /** Reads a survey JSON export from disk and delegates validation and persistence to the service. */
  async function importSurveyFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const imported = importSurveys(await file.text());
      setSurveys(imported);
      setNotice('Survey file imported');
    } catch {
      setNotice('Could not import that survey file');
    }
    event.target.value = '';
  }

  /** Builds a comparable multi-survey summary using the selected observations. */
  const analyzedSurveys = surveys.filter((survey) => analysisIds.includes(survey.id));
  const analyzedOccupancy = analyzedSurveys.length
    ? Math.round(analyzedSurveys.reduce((sum, item) => sum + summarizeSurvey(item).occupancy, 0) / analyzedSurveys.length) : 0;

  return <IonApp>
    <IonPage>
    <IonHeader className="app-header">
          <IonToolbar>
            <div className="brand">
              <img src="/assets/logo.svg" alt="Cal Poly Humboldt" />
              <span>
                Building<span>UseAnalyizer</span>
              </span>
            </div>
            {screen !== 'login' && (
              <div className="header-user">
                <span className="avatar">
                  {surveyor
                    .split(' ')
                    .map((name) => name[0])
                    .join('')
                    .slice(0, 2)}
                </span>
                <span>{surveyor}</span>
                <button aria-label="Sign out" onClick={() => requestLayoutAction(() => setScreen('login'))}>
                  <IonIcon icon={logOutOutline} />
                </button>
              </div>
            )}
          </IonToolbar>
        </IonHeader>
        <IonContent fullscreen>
          <div className="app-layout">
            {screen !== 'login' && (
              <aside className="side-nav">
                <div className="nav-caption">WORKSPACE</div>
                <button
                  className={screen === 'home' ? 'nav-active' : ''}
                  onClick={() => requestLayoutAction(() => setScreen('home'))}
                >
                  <IonIcon icon={homeOutline} /> Overview
                </button>
                <button
                  className={screen === 'survey' ? 'nav-active' : ''}
                  onClick={() => requestLayoutAction(() =>
                    activeSurvey ? setScreen('survey') : startSurvey()
                  )}
                >
                  <IonIcon icon={layersOutline} /> Active survey
                </button>
                <div className="nav-caption nav-caption-spaced">DATA</div>
                <button
                  className={screen === 'saved' ? 'nav-active' : ''}
                  onClick={() => requestLayoutAction(() => {
                    setSurveys(getSavedSurveys());
                    setScreen('saved');
                  })}
                >
                  <IonIcon icon={searchOutline} /> Saved surveys
                </button>
                <button
                  className={screen === 'analysis' ? 'nav-active' : ''}
                  onClick={() => requestLayoutAction(() => setScreen('analysis'))}
                >
                  <IonIcon icon={analyticsOutline} /> Survey analysis
                </button>
                <div className="nav-caption nav-caption-spaced">TOOLS</div>
                <button
                  className={screen === 'layout' ? 'nav-active' : ''}
                  onClick={() => requestLayoutAction(startLayout)}
                >
                  <IonIcon icon={gridOutline} /> Layout builder
                </button>
                <div className="nav-help">
                  <div className="help-icon">?</div>
                  <strong>Need a hand?</strong>
                  <p>
                    Choose a tool to get started with your space observation.
                  </p>
                </div>
              </aside>
            )}
            <main
              className={`main-content ${
                screen === 'login' ? 'main-login' : ''
              }`}
            >
              {notice && (
                <button className="notice" onClick={() => setNotice('')}>
                  <IonIcon icon={checkmarkCircleOutline} />
                  {notice}
                  <span>×</span>
                </button>
              )}
              {screen === 'login' && (
                <section className="login-wrap">
                  <div className="login-copy">
                    <div className="eyebrow">SPACE OBSERVATION, SIMPLIFIED</div>
                    <h1>
                      Make every<br />
                      space <em>count.</em>
                    </h1>
                    <p>
                      Capture how people use your spaces and turn observations
                      into insight.
                    </p>
                    <div className="login-points">
                      <span>
                        <i>✓</i> Quick, in-person surveys
                      </span>
                      <span>
                        <i>✓</i> Visual floor plan mapping
                      </span>
                      <span>
                        <i>✓</i> Clear occupancy insights
                      </span>
                    </div>
                  </div>
                  <form className="login-card" onSubmit={submitLogin}>
                    <div className="form-icon">
                      <IonIcon icon={peopleOutline} />
                    </div>
                    <div className="eyebrow">WELCOME TO BUILDINGUSEANALYIZER</div>
                    <h2>Let’s get started</h2>
                    <p>Enter your name to set up this survey session.</p>
                    <label>
                      First name
                      <IonInput
                        required
                        value={firstName}
                        onIonInput={(event) =>
                          setFirstName(event.detail.value ?? '')
                        }
                        placeholder="e.g. Jordan"
                      />
                    </label>
                    <label>
                      Last name
                      <IonInput
                        required
                        value={lastName}
                        onIonInput={(event) =>
                          setLastName(event.detail.value ?? '')
                        }
                        placeholder="e.g. Lee"
                      />
                    </label>
                    <IonButton expand="block" type="submit">
                      Continue <span className="button-arrow">→</span>
                    </IonButton>
                    <small>Your surveys are stored on this device.</small>
                  </form>
                </section>
              )}

{screen === 'home' && (
  <>
    <div className="page-heading">
      <div>
        <div className="eyebrow">{today}</div>
        <h1>
          Good afternoon, {surveyor.split(' ')[0]} <span className="wave">✳</span>
        </h1>
        <p>Ready to see how your spaces are being used?</p>
      </div>
      <div className="header-date">
        Your workspace {/* Replace with the user's building name when available. */}
        <strong>Cal Poly Humboldt Library</strong>
      </div>
    </div>

    <section className="welcome-card">
      <div>
        <div className="eyebrow light">YOUR NEXT OBSERVATION</div>
        <h2>Start a new survey</h2>
        <p>Capture a snapshot of activity across a floor and see your findings come together.</p>
        <IonButton onClick={startSurvey}>
          Start a survey <span className="button-arrow">→</span>
        </IonButton>
      </div>
      <div className="welcome-art">
        <div className="art-ring ring-one" />
        <div className="art-ring ring-two" />
        <div className="art-block block-a" />
        <div className="art-block block-b" />
        <div className="art-block block-c" />
        <div className="art-person">●</div>
      </div>
    </section>

    <div className="section-title">
      <div>
        <h2>Your workspace</h2>
        <p>Tools to support your space study.</p>
      </div>
    </div>

    <div className="tool-grid">
      <button className="tool-card" onClick={startSurvey}>
        <span className="tool-icon teal">
          <IonIcon icon={layersOutline} />
        </span>
        <strong>New survey</strong>
        <span>Record a new observation</span>
        <b>
          Start now <i>→</i>
        </b>
      </button>

      <button
        className="tool-card"
        onClick={() => {
          setSurveys(getSavedSurveys());
          setScreen('saved');
        }}
      >
        <span className="tool-icon blue">
          <IonIcon icon={searchOutline} />
        </span>
        <strong>Saved surveys</strong>
        <span>Review and export your data</span>
        <b>
          {surveys.length} saved <i>→</i>
        </b>
      </button>

      <button className="tool-card" onClick={() => requestLayoutAction(() => setScreen('analysis'))}>
        <span className="tool-icon orange">
          <IonIcon icon={analyticsOutline} />
        </span>
        <strong>Survey analysis</strong>
        <span>Compare observations</span>
        <b>
          Explore data <i>→</i>
        </b>
      </button>

      <button
        className="tool-card"
        onClick={startLayout}
      >
        <span className="tool-icon purple">
          <IonIcon icon={gridOutline} />
        </span>
        <strong>Layout builder</strong>
        <span>Arrange furniture and areas</span>
        <b>
          Edit layout <i>→</i>
        </b>
      </button>
    </div>

    <div className="recent-heading">
      <div>
        <h2>Recent surveys</h2>
        <p>Your latest observations at a glance.</p>
      </div>
      <button onClick={() => setScreen('saved')}>
        View all <span>→</span>
      </button>
    </div>

    {surveys.length ? (
      <div className="survey-table">
        <div className="table-head">
          <span>Survey</span>
          <span>Surveyor</span>
          <span>Occupancy</span>
          <span>Date</span>
          <span></span>
        </div>
        {surveys.slice(0, 3).map((survey) => (
          <SurveyRow key={survey.id} survey={survey} onView={viewSurvey} />
        ))}
      </div>
    ) : (
      <div className="empty-inline">
        Your saved surveys will show here once you finish an observation.
      </div>
    )}
  </>
)}

{(screen === 'survey' || screen === 'layout') && <>
              <div className="page-heading compact"><div><button className="back-link" onClick={() => requestLayoutAction(() => setScreen('home'))}><IonIcon icon={arrowBackOutline}/> Back to overview</button><div className="eyebrow">{screen === 'survey' ? 'FIELD OBSERVATION' : 'SPACE PLANNING'}</div><h1>{screen === 'survey' ? 'New survey' : 'Layout builder'}</h1><p>{screen === 'survey' ? 'Choose a floor, then select a space or furniture to record activity.' : 'Tap on the map to add furniture to the floor plan.'}</p></div><div className="heading-actions">{screen === 'survey' && <IonButton fill="outline" onClick={finishSurvey} disabled={!activeSurvey}><IonIcon slot="start" icon={saveOutline}/> Save survey</IonButton>}{screen === 'layout' && <IonButton onClick={persistLayout}><IonIcon slot="start" icon={saveOutline}/> Save layout</IonButton>}</div></div>
              <div className="survey-workspace"><section className="map-panel"><div className="map-toolbar"><div><strong>Floor plan</strong><span className="live-tag"><i/> {screen === 'survey' ? 'Live survey' : 'Editing layout'}</span></div><IonSelect value={floorId} aria-label="Choose floor" onIonChange={(event) => requestFloorChange(Number(event.detail.value))} interface="popover">{floors.map((option) => <IonSelectOption key={option.id} value={option.id}>{option.name}</IonSelectOption>)}</IonSelect></div>
                <FloorMap floorName={floor.name} regions={regions} furniture={furniture} types={furnitureTypes} selectedRegion={selectedRegion} selectedFurnitureIds={selectedFurnitureIds} activeFurnitureId={screen === 'layout' ? expandedFurnitureId : null} highlightedFurnitureTypeId={screen === 'layout' ? highlightedFurnitureTypeId : null} addMode={screen === 'layout' && addMode} editMode={screen === 'layout'} onAddModeToggle={() => setAddMode((enabled) => !enabled)} onRegionSelect={(region) => { setSelectedRegion(region.id); updateFurnitureSelection([]); }} onSelectionChange={(ids) => { updateFurnitureSelection(ids); if (ids.length) setSelectedRegion(undefined); }} onMapPlace={addFurnitureAt} onFurnitureMove={moveSelectedFurniture}/>
                <div className="map-foot"><span><i className="legend-region"/> Space areas <b>{regions.length}</b></span><span><i className="legend-furniture"/> Furniture <b>{furniture.length}</b></span><span><i className="legend-occupancy"/> Occupied <b>{furniture.reduce((sum, item) => sum + item.seats.filter((seat) => seat.occupied).length, 0)}</b></span></div>
              </section>
              <aside className="detail-panel">{screen === 'layout' ? <>
                <div className="panel-head"><div className="eyebrow">LAYOUT EDITOR</div><h2>Place furniture</h2><p><strong>Add:</strong> Choose a furniture type, then click an empty spot on the map.<br/><strong>Move:</strong> Select furniture and drag it.<br/><strong>Remove:</strong> Select furniture and click <strong>Delete selected</strong>.<br/>Click an empty spot to clear your selection.</p></div>
                {addMode && <label className="field-label">Furniture type<IonSelect value={layoutType} onIonChange={(event) => setLayoutType(Number(event.detail.value))} interface="popover">{furnitureTypes.map((type) => <IonSelectOption value={type.ftype} key={type.ftype}>{type.name} · {type.seats} seats</IonSelectOption>)}</IonSelect></label>}
                {selectedFurnitureIds.length > 0 && <div className="selection-toolbar"><strong>{selectedFurnitureIds.length} selected</strong><button onClick={() => updateFurnitureSelection([])}>Clear selection</button></div>}
                {selectedFurnitureItems.length > 1 && <div className={`furniture-selection-list ${selectedFurnitureItems.length >= 8 ? 'is-scrollable' : ''}`}>
                  {selectedFurnitureItems.map((item, index) => (
                    <div className="furniture-selection-row" key={item.id}>
                      <button
                        type="button"
                        className={`furniture-selection-option ${expandedFurnitureId === item.id ? 'is-expanded' : ''}`}
                        aria-expanded={expandedFurnitureId === item.id}
                        onClick={() => setExpandedFurnitureId(item.id)}
                      >
                        <span>{furnitureTypes.find((type) => type.ftype === item.typeId)?.name ?? 'Furniture'}</span>
                        <small>{index + 1}</small>
                      </button>
                      <button
                        type="button"
                        className="furniture-selection-delete"
                        aria-label={`Delete ${furnitureTypes.find((type) => type.ftype === item.typeId)?.name ?? 'furniture'}`}
                        onClick={() => removeFurniture(item.id)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>}
                {layoutDetailsFurniture && <div className="furniture-details">
                  <div><strong>Furniture type</strong><span>{furnitureTypes.find((type) => type.ftype === layoutDetailsFurniture.typeId)?.name ?? 'Furniture'}</span></div>
                  <div><strong>Seats</strong><span>{layoutDetailsFurniture.seats.length}</span></div>
                  <div><strong>Pieces of this type on floor</strong><span>{furniture.filter((item) => item.typeId === layoutDetailsFurniture.typeId).length}</span></div>
                </div>}
                {selectedFurnitureItems.length === 0 && <div className="placed-list"><strong>Placed furniture <span>{furniture.length}</span></strong>{furniture.slice(-5).reverse().map((item) => {
                  const typeName = furnitureTypes.find((type) => type.ftype === item.typeId)?.name ?? 'Furniture';
                  const isHighlighted = highlightedFurnitureTypeId === item.typeId;
                  return <div key={item.id} className="placed-item">
                    <button
                      className={`placed-item-type ${isHighlighted ? 'is-highlighted' : ''}`}
                      aria-pressed={isHighlighted}
                      onClick={() => setHighlightedFurnitureTypeId((current) => current === item.typeId ? null : item.typeId)}
                    >
                      <span className="tiny-chair"><IonIcon icon={chairIcon}/></span>
                      <span>{typeName}</span>
                    </button>
                    <button className="placed-item-delete" onClick={() => removeFurniture(item.id)}>Remove</button>
                  </div>;
                })}</div>}
              </> : <>
                <div className="panel-head"><div className="eyebrow">OBSERVATION DETAILS</div><h2>{selectedFurnitureIds.length > 1 ? `${selectedFurnitureIds.length} furniture pieces selected` : selectedFurniture ? furnitureTypes.find((type) => type.ftype === selectedFurniture.typeId)?.name : selectedRegion ? regions.find((region) => region.id === selectedRegion)?.name : 'Select a space'}</h2><p>{selectedFurnitureIds.length > 1 ? 'Apply the same occupancy, activity, or whiteboard updates to all selected furniture.' : selectedFurniture ? `Record who is using this furniture and what they are doing.` : selectedRegion ? `${regions.find((region) => region.id === selectedRegion)?.room ?? ''} · Tap a furniture marker to record occupancy.` : 'Click furniture markers to select several, or drag over the map to box-select.'}</p></div>
                {selectedRegion && !selectedFurniture && <div className="region-card"><span className="region-dot"/><div><strong>{regions.find((region) => region.id === selectedRegion)?.name}</strong><small>{regions.find((region) => region.id === selectedRegion)?.room}</small></div></div>}
                {selectedFurnitureIds.length > 1 && <div className="batch-editor">
                  <div className="batch-group"><strong>Seat occupancy</strong><div className="batch-buttons"><button onClick={() => setSelectedOccupancy(true)}>Mark occupied</button><button onClick={() => setSelectedOccupancy(false)}>Mark unoccupied</button></div></div>
                  <div className="batch-group"><strong>Activities on all seats</strong>{ACTIVITIES.map((activity) => <div className="batch-row" key={activity}><span>{activity}</span><div className="batch-buttons"><button onClick={() => setSelectedActivity(activity, true)}>Add</button><button onClick={() => setSelectedActivity(activity, false)}>Remove</button></div></div>)}</div>
                  <div className="batch-group"><strong>Whiteboard use</strong>{BOARD_ACTIVITIES.map((activity) => <div className="batch-row" key={activity}><span>{activity}</span><div className="batch-buttons"><button onClick={() => setSelectedWhiteboardActivity(activity, true)}>Add</button><button onClick={() => setSelectedWhiteboardActivity(activity, false)}>Remove</button></div></div>)}</div>
                  <button className="clear-selection" onClick={() => updateFurnitureSelection([])}>Clear selection</button>
                </div>}
                {selectedFurniture && <FurnitureEditor item={selectedFurniture} types={furnitureTypes} onUpdate={(updater) => updateFurniture(selectedFurniture.id, updater)}/>}
                {!selectedFurniture && selectedFurnitureIds.length === 0 && !selectedRegion && <div className="instruction-card"><div>↖</div><strong>Choose furniture</strong><p>Click markers to select multiple furniture pieces, or drag across the floor map to box-select them.</p></div>}
              </>}
              <div className="panel-footer">
                {screen === 'layout' && selectedFurnitureIds.length > 0 && <button className="delete-selected-button" onClick={requestDeleteSelectedFurniture}>Delete selected</button>}
                <span><i className="privacy-dot"/> Changes are saved when you finish.</span>
              </div>
              </aside></div>
            </>}

            {screen === 'saved' && <><div className="page-heading compact"><div><div className="eyebrow">YOUR OBSERVATIONS</div><h1>Saved surveys</h1><p>Review a survey or export your findings.</p></div><div className="heading-actions"><label className="import-button"><IonIcon icon={cloudDownloadOutline}/> Import JSON<input type="file" accept="application/json,.json" onChange={importSurveyFile}/></label><IonButton fill="outline" onClick={() => setSurveys(getSavedSurveys())}><IonIcon slot="start" icon={searchOutline}/> Refresh list</IonButton></div></div>
              {surveys.length ? <div className="survey-table full-table"><div className="table-head"><span>Survey</span><span>Surveyor</span><span>Occupancy</span><span>Date</span><span>Actions</span></div>{surveys.map((survey) => <SurveyRow key={survey.id} survey={survey} onView={viewSurvey} onExport={(format) => downloadSurvey(survey, format)}/>)}</div> : <div className="empty-state"><div>◷</div><h2>No saved surveys yet</h2><p>When you complete a survey, it will be saved here.</p><IonButton onClick={startSurvey}>Start a survey</IonButton></div>}
            </>}

            {screen === 'analysis' && <><div className="page-heading compact"><div><div className="eyebrow">COMPARE OBSERVATIONS</div><h1>Survey analysis</h1><p>Select surveys to compare occupancy across observations.</p></div></div>
              {!surveys.length ? <div className="empty-state"><div>▥</div><h2>Nothing to analyze yet</h2><p>Complete and save a survey to start comparing results.</p><IonButton onClick={startSurvey}>Start a survey</IonButton></div> : <div className="analysis-layout"><section className="analysis-list"><h2>Choose surveys <span>{surveys.length} available</span></h2>{surveys.map((survey) => <label className="analysis-option" key={survey.id}><input type="checkbox" checked={analysisIds.includes(survey.id)} onChange={(event) => setAnalysisIds((ids) => event.target.checked ? [...ids, survey.id] : ids.filter((id) => id !== survey.id))}/><span><strong>{survey.title}</strong><small>{survey.floorName} · {new Date(survey.createdAt).toLocaleDateString()} · {survey.surveyor}</small></span><b>{summarizeSurvey(survey).occupancy}%</b></label>)}</section>
                  <section className="analysis-results"><div className="eyebrow">SELECTED COMPARISON</div><h2>Occupancy snapshot</h2><div className="big-metric">{analyzedOccupancy}<small>%</small></div><p>Average seat occupancy across {analyzedSurveys.length} selected {analyzedSurveys.length === 1 ? 'survey' : 'surveys'}.</p><div className="compare-bars">{analyzedSurveys.map((survey) => { const value = summarizeSurvey(survey).occupancy; return <div className="bar-row" key={survey.id}><span>{survey.floorName}</span><div><i style={{ width: `${value}%` }}/></div><b>{value}%</b></div>; })}</div></section></div>}
            </>}
          </main>
        </div>
        </IonContent>
        <IonAlert
          isOpen={pendingLayoutAction !== null}
          header="Unsaved layout changes"
          message="Save your changes before leaving, discard them, or continue editing."
          onDidDismiss={() => setPendingLayoutAction(null)}
          buttons={[
            { text: 'Save changes and leave', handler: () => completeLayoutAction(true) },
            { text: 'Discard changes and leave', role: 'destructive', handler: () => completeLayoutAction(false) },
            { text: 'Continue editing', role: 'cancel' },
          ]}
        />
        <IonAlert
          isOpen={pendingFloorId !== null}
          header="Switch floors?"
          message="Save this floor's survey before switching, discard it, or cancel to stay on this floor."
          onDidDismiss={() => setPendingFloorId(null)}
          buttons={[
            {
              text: 'Save',
              handler: () => {
                if (pendingFloorId !== null) {
                  persistActiveSurvey();
                  switchFloor(pendingFloorId);
                }
              },
            },
            {
              text: 'Discard',
              role: 'destructive',
              handler: () => {
                if (pendingFloorId !== null) switchFloor(pendingFloorId);
              },
            },
            { text: 'Cancel', role: 'cancel' },
          ]}
        />
        <IonAlert
          isOpen={confirmDeleteSelected}
          header="Delete selected furniture?"
          message={`This will permanently remove ${pendingDeleteCount} selected furniture items from the current layout.`}
          onDidDismiss={() => {
            pendingDeleteIdsRef.current = [];
            setPendingDeleteCount(0);
            setConfirmDeleteSelected(false);
          }}
          buttons={[
            { text: 'Cancel', role: 'cancel' },
            { text: 'Delete', role: 'destructive', handler: () => deleteSelectedFurniture(pendingDeleteIdsRef.current) },
          ]}
        />
<SurveyModal
  survey={selectedSaved}
  onClose={() => setSelectedSaved(null)}
  types={furnitureTypes}
/>
</IonPage>
</IonApp>;
}

// Icon constant
const chairIcon = gridOutline;

/** Renders the editable occupancy fields for one selected furniture item. */
function FurnitureEditor({
  item,
  types,
  onUpdate,
}: {
  item: FurnitureItem;
  types: ReturnType<typeof getFurnitureTypes>;
  onUpdate: (updater: (item: FurnitureItem) => FurnitureItem) => void;
}) {
  const type = types.find((entry) => entry.ftype === item.typeId);
  const occupiedCount = item.seats.filter((seat) => seat.occupied).length;

  /** Updates one seat record immutably so React and saved snapshots remain in sync. */
  function editSeat(
    index: number,
    updater: (seat: FurnitureItem['seats'][number]) => FurnitureItem['seats'][number]
  ) {
    onUpdate((current) => ({
      ...current,
      seats: current.seats.map((seat, seatIndex) =>
        seatIndex === index ? updater(seat) : seat
      ),
    }));
  }

  return (
    <div className="editor-content">
      {item.seats.length === 0 ? (
        <label className="occupants-field">
          People in this room
          <IonInput
            type="number"
            min="0"
            value={item.roomOccupants ?? 0}
            onIonInput={(event) =>
              onUpdate((current) => ({
                ...current,
                roomOccupants: Math.max(0, Number(event.detail.value ?? 0)),
              }))
            }
          />
        </label>
      ) : (
        <>
          <div className="occupancy-summary">
            <div>
              <span>SEATS IN USE</span>
              <strong>
                {occupiedCount}
                <small> / {item.seats.length}</small>
              </strong>
            </div>
            <div
              className="occupancy-ring"
              style={{
                background: `conic-gradient(#4c9b84 ${
                  item.seats.length
                    ? (occupiedCount / item.seats.length) * 100
                    : 0
                }%, #eaf0ed 0)`,
              }}
            >
              <span>
                {item.seats.length
                  ? Math.round((occupiedCount / item.seats.length) * 100)
                  : 0}
                %
              </span>
            </div>
          </div>
          <div className="seat-heading">
            <strong>Seats</strong>
            <div>
              <button
                aria-label="Remove seat"
                onClick={() =>
                  onUpdate((current) => ({
                    ...current,
                    seats: current.seats.slice(0, -1),
                  }))
                }
                disabled={item.seats.length <= 1}
              >
                −
              </button>
              <button
                aria-label="Add seat"
                onClick={() =>
                  onUpdate((current) => ({
                    ...current,
                    seats: [
                      ...current.seats,
                      { occupied: false, activity: [] },
                    ],
                  }))
                }
              >
                +
              </button>
            </div>
          </div>
          <div className="seat-list">
            {item.seats.map((seat, index) => (
              <div className="seat-row" key={`${item.id}-${index}`}>
                <label>
                  <input
                    type="checkbox"
                    checked={seat.occupied}
                    onChange={(event) =>
                      editSeat(index, (current) => ({
                        ...current,
                        occupied: event.target.checked,
                      }))
                    }
                  />
                  <span className="custom-check">✓</span>
                  <span>Seat {index + 1}</span>
                </label>
                {seat.occupied && (
                  <div className="activity-options">
                    {ACTIVITIES.map((activity) => (
                      <label key={activity}>
                        <input
                          type="checkbox"
                          checked={seat.activity.includes(activity)}
                          onChange={(event) =>
                            editSeat(index, (current) => ({
                              ...current,
                              activity: event.target.checked
                                ? [...current.activity, activity]
                                : current.activity.filter(
                                    (entry) => entry !== activity
                                  ),
                            }))
                          }
                        />
                        <span>{activity}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <div className="board-activities">
        <strong>Whiteboard use</strong>
        {BOARD_ACTIVITIES.map((activity) => (
          <label key={activity}>
            <input
              type="checkbox"
              checked={item.whiteboard.includes(activity)}
              onChange={(event) =>
                onUpdate((current) => ({
                  ...current,
                  whiteboard: event.target.checked
                    ? [...current.whiteboard, activity]
                    : current.whiteboard.filter((entry) => entry !== activity),
                }))
              }
            />
            <span>{activity}</span>
          </label>
        ))}
      </div>
      <div className="editor-meta">
        <IonIcon icon={chairIcon} />
        <span>
          {type?.name ?? 'Furniture'}
          <small>Tap a seat to mark it occupied</small>
        </span>
      </div>
    </div>
  );
}

/** Displays a saved survey as a view-only detail sheet without changing its stored copy. */
function SurveyModal({
  survey,
  onClose,
  types,
}: {
  survey: Survey | null;
  onClose: () => void;
  types: ReturnType<typeof getFurnitureTypes>;
}) {
  return (
    <IonModal
      isOpen={!!survey}
      onDidDismiss={onClose}
      className="details-modal"
    >
      <IonHeader>
        <IonToolbar>
          <IonTitle>Survey details</IonTitle>
          <IonButton slot="end" fill="clear" onClick={onClose}>
            Done
          </IonButton>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        {survey && (
          <div className="modal-body">
            <div className="eyebrow">
              {survey.floorName} · {new Date(survey.createdAt).toLocaleString()}
            </div>
            <h2>{survey.title}</h2>
            <p>Surveyor: {survey.surveyor}</p>
            <div className="modal-metric">
              <strong>{summarizeSurvey(survey).occupancy}%</strong>
              <span>seat occupancy</span>
            </div>
            {survey.furniture.map((item) => (
              <div className="modal-furniture" key={item.id}>
                <strong>
                  {types.find((type) => type.ftype === item.typeId)?.name ??
                    'Furniture'}
                </strong>
                <span>
                  {item.seats.filter((seat) => seat.occupied).length} /{' '}
                  {item.seats.length} seats occupied
                </span>
                <small>
                  {[
                    ...new Set(
                      item.seats.flatMap((seat) => seat.activity)
                    ),
                  ].join(', ') || 'No activities recorded'}
                </small>
              </div>
            ))}
            <div className="export-actions">
              <IonButton
                expand="block"
                fill="outline"
                onClick={() => downloadSurvey(survey, 'json')}
              >
                <IonIcon slot="start" icon={cloudDownloadOutline} /> Export JSON
              </IonButton>
              <IonButton
                expand="block"
                onClick={() => downloadSurvey(survey, 'csv')}
              >
                <IonIcon slot="start" icon={cloudDownloadOutline} /> Export CSV
              </IonButton>
            </div>
          </div>
        )}
      </IonContent>
    </IonModal>
  );
}

/** Displays one survey row with summary metrics and optional viewing/export actions. */
function SurveyRow({
  survey,
  onView,
  onExport,
}: {
  survey: Survey;
  onView: (survey: Survey) => void;
  onExport?: (format: 'json' | 'csv') => void;
}) {
  const summary = summarizeSurvey(survey);

  return (
    <div className="survey-row">
      <button className="survey-title" onClick={() => onView(survey)}>
        <span className="survey-symbol">
          <IonIcon icon={layersOutline} />
        </span>
        <span>
          <strong>{survey.title}</strong>
          <small>
            {survey.floorName} · {summary.furnitureCount} furniture items
          </small>
        </span>
      </button>
      <span>{survey.surveyor}</span>
      <span>
        <b className="occupancy-number">{summary.occupancy}%</b>
        <small className="occupancy-track">
          <i style={{ width: `${summary.occupancy}%` }} />
        </small>
      </span>
      <span>{new Date(survey.createdAt).toLocaleDateString()}</span>
      <span className="row-actions">
        <button onClick={() => onView(survey)}>View</button>
        {onExport && (
          <>
            <button onClick={() => onExport('json')}>JSON</button>
            <button onClick={() => onExport('csv')}>CSV</button>
          </>
        )}
      </span>
    </div>
  );
 }
