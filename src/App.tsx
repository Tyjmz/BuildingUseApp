import { lazy, Suspense, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  IonAlert, IonApp, IonButton, IonContent, IonHeader, IonInput, IonModal, IonPage,
  IonSelect, IonSelectOption, IonTitle, IonToolbar,
} from '@ionic/react';
import { analyticsOutline, arrowBackOutline, checkmarkCircleOutline, cloudDownloadOutline, gridOutline, homeOutline, layersOutline, logOutOutline, peopleOutline, saveOutline, searchOutline } from 'ionicons/icons';
import { IonIcon } from '@ionic/react';
import FloorMap from './components/FloorMap';
import { loadPublishedLayout } from './services/layoutStore';
import { regionContainsFurniture } from './services/mapGeometry';
import {
  createSurvey, downloadSurvey, FurnitureItem, getFloors, getFurnitureTypes, getInitialFurniture,
  getRegions, getSavedLayouts, getSavedSurveys, importSurveys, saveSurvey, summarizeSurvey, Survey,
} from './services/spaceUseService';

const LayoutBuilder = lazy(() => import('./components/LayoutBuilder'));
const SurveyAnalytics = lazy(() => import('./components/SurveyAnalytics'));

type Screen = 'login' | 'home' | 'survey' | 'saved' | 'analysis' | 'layout';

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
  const [selectedFurnitureIds, setSelectedFurnitureIds] = useState<string[]>([]);
  const [selectedRegion, setSelectedRegion] = useState<string>();
  const [surveyProgressByFloor, setSurveyProgressByFloor] = useState<
    Record<number, { survey: Survey; furniture: FurnitureItem[] }>
  >({});
  const [surveyHasUnsavedChanges, setSurveyHasUnsavedChanges] = useState(false);
  const [hoveredSurveyFurnitureId, setHoveredSurveyFurnitureId] = useState<string | null>(null);
  const [focusedSurveyFurnitureId, setFocusedSurveyFurnitureId] = useState<string | null>(null);
  const [selectedSaved, setSelectedSaved] = useState<Survey | null>(null);
  const [notice, setNotice] = useState('');
  const [pendingExitScreen, setPendingExitScreen] = useState<Screen | null>(null);

  const floor = floors.find((candidate) => candidate.id === floorId) ?? floors[0];
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).toUpperCase();
  const regions = useMemo(() => {
    const snapshot = activeSurvey as (Survey & { regions?: ReturnType<typeof getRegions> }) | null;
    if (screen === 'survey' && snapshot?.floorName === floor.name && snapshot.regions) return snapshot.regions;
    return loadPublishedLayout(floor.name)?.regions ?? getRegions(floor.name);
  }, [floor.name, screen, activeSurvey]);
  const selectedFurnitureItems = furniture.filter((item) => selectedFurnitureIds.includes(item.id));
  const selectedFurniture = selectedFurnitureItems.length === 1 ? selectedFurnitureItems[0] : null;
  const selectedSurveyRegion = regions.find(region => region.id === selectedRegion);
  const selectedRegionFurnitureCount = selectedSurveyRegion
    ? furniture.filter(item =>
        regionContainsFurniture(selectedSurveyRegion, item)
      ).length
    : 0;
  const highlightedSurveyFurnitureId =
    hoveredSurveyFurnitureId ?? focusedSurveyFurnitureId;

  function updateFurnitureSelection(ids: string[]) {
    setSelectedFurnitureIds(ids);
  }

  /** Validates and saves the surveyor identity before opening the app dashboard. */
  function submitLogin(event: FormEvent) {
    event.preventDefault();
    const name = `${firstName.trim()} ${lastName.trim()}`.trim();
    if (!name) return;
    setSurveyor(name);
    setScreen('home');
  }

  /** Creates a new observation using the saved floor layout or the supplied starter layout. */
  function startSurvey() {
    const published = loadPublishedLayout(floor.name);
    const startingFurniture = published?.furniture ?? getSavedLayouts()[floor.name] ?? getInitialFurniture(floor.name);
    const survey = createSurvey(surveyor, floor, startingFurniture);
    setActiveSurvey(survey);
    setFurniture(survey.furniture);
    setSurveyProgressByFloor({});
    setSurveyHasUnsavedChanges(false);
    updateFurnitureSelection([]);
    setSelectedRegion(undefined);
    setScreen('survey');
  }

  /** Saves the active survey locally and refreshes dashboard data. */
  function persistActiveSurvey() {
    if (!activeSurvey) return;
    const completed = { ...activeSurvey, furniture: structuredClone(furniture) };
    let updated = getSavedSurveys();
    for (const progress of Object.values(surveyProgressByFloor)) {
      updated = saveSurvey({
        ...progress.survey,
        furniture: structuredClone(progress.furniture)
      });
    }
    updated = saveSurvey(completed);
    setSurveys(updated);
    setActiveSurvey(completed);
    setSurveyProgressByFloor({});
    setSurveyHasUnsavedChanges(false);
    setNotice('Survey saved to this device');
  }

  /** Saves the current floor survey locally, then returns home. */
  function finishSurvey() {
    if (!activeSurvey) return;
    persistActiveSurvey();
    setScreen('home');
  }

  function switchFloor(nextFloorId: number) {
    const nextFloor = floors.find(item => item.id === nextFloorId) ?? floors[0];
    if (screen === 'survey' && activeSurvey) {
      setSurveyProgressByFloor(current => ({
        ...current,
        [floorId]: {
          survey: activeSurvey,
          furniture: structuredClone(furniture)
        }
      }));
      const savedProgress = surveyProgressByFloor[nextFloor.id];
      if (savedProgress) {
        setActiveSurvey(savedProgress.survey);
        setFurniture(structuredClone(savedProgress.furniture));
      } else {
        const published = loadPublishedLayout(nextFloor.name);
        const startingFurniture = published?.furniture ?? getSavedLayouts()[nextFloor.name] ?? getInitialFurniture(nextFloor.name);
        const nextSurvey = createSurvey(surveyor, nextFloor, startingFurniture);
        setActiveSurvey(nextSurvey);
        setFurniture(nextSurvey.furniture);
      }
      updateFurnitureSelection([]);
      setSelectedRegion(undefined);
    }
    setFloorId(nextFloor.id);
  }

  function requestFloorChange(nextFloorId: number) {
    if (nextFloorId === floorId) return;
    switchFloor(nextFloorId);
  }

  function requestScreenChange(nextScreen: Screen) {
    if (
      screen === 'survey' &&
      nextScreen !== 'survey' &&
      surveyHasUnsavedChanges
    ) {
      setPendingExitScreen(nextScreen);
      return;
    }
    setScreen(nextScreen);
  }

  /** Applies an edit to one furniture item without mutating the state held by the map. */
  function updateFurniture(itemId: string, updater: (current: FurnitureItem) => FurnitureItem) {
    setFurniture((current) => current.map((item) => item.id === itemId ? updater(item) : item));
    setSurveyHasUnsavedChanges(true);
  }

  function applyToSelectedFurniture(updater: (item: FurnitureItem) => FurnitureItem) {
    setFurniture((current) => current.map((item) => selectedFurnitureIds.includes(item.id) ? updater(item) : item));
    setSurveyHasUnsavedChanges(true);
  }

  function setSelectedOccupancy(occupied: boolean) {
    applyToSelectedFurniture((item) => ({
      ...item,
      seats: item.seats.map((seat) => ({ ...seat, occupied })),
    }));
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
                <button aria-label="Sign out" onClick={() => setScreen('login')}>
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
                  onClick={() => requestScreenChange('home')}
                >
                  <IonIcon icon={homeOutline} /> Overview
                </button>
                <button
                  className={screen === 'survey' ? 'nav-active' : ''}
                  onClick={() => activeSurvey ? setScreen('survey') : startSurvey()}
                >
                  <IonIcon icon={layersOutline} /> Active survey
                </button>
                <div className="nav-caption nav-caption-spaced">DATA</div>
                <button
                  className={screen === 'saved' ? 'nav-active' : ''}
                  onClick={() => { setSurveys(getSavedSurveys()); requestScreenChange('saved'); }}
                >
                  <IonIcon icon={searchOutline} /> Saved surveys
                </button>
                <button
                  className={screen === 'analysis' ? 'nav-active' : ''}
                  onClick={() => requestScreenChange('analysis')}
                >
                  <IonIcon icon={analyticsOutline} /> Survey analysis
                </button>
                <div className="nav-caption nav-caption-spaced">TOOLS</div>
                <button
                  className={screen === 'layout' ? 'nav-active' : ''}
                  onClick={() => requestScreenChange('layout')}
                >
                  <IonIcon icon={gridOutline} /> Layout builder
                </button>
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

      <button className="tool-card" onClick={() => setScreen('analysis')}>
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
        onClick={() => setScreen('layout')}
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

{screen === 'survey' && (
              <>
                <div className="page-heading compact">
                  <div>
                    <button className="back-link" onClick={() => requestScreenChange('home')}>
                      <IonIcon icon={arrowBackOutline}/> Back to overview
                    </button>
                    <div className="eyebrow">FIELD OBSERVATION</div>
                    <h1>New survey</h1>
                    <p>Choose a floor, then select furniture to record seat occupancy.</p>
                  </div>
                  <div className="heading-actions">
                    <IonButton fill="outline" onClick={finishSurvey} disabled={!activeSurvey}>
                      <IonIcon slot="start" icon={saveOutline}/> Save survey
                    </IonButton>
                  </div>
                </div>
                <div className="survey-workspace">
                  <section className="map-panel">
                    <div className="map-toolbar">
                      <div><strong>Floor plan</strong><span className="live-tag"><i/> Live survey</span></div>
                      <IonSelect className="floor-select" value={floorId} aria-label="Choose floor" interface="popover"
                        onIonChange={event => requestFloorChange(Number(event.detail.value))}>
                        {floors.map(option => (
                          <IonSelectOption key={option.id} value={option.id}>{option.name}</IonSelectOption>
                        ))}
                      </IonSelect>
                    </div>
                    <FloorMap
                      floorName={floor.name}
                      regions={regions}
                      furniture={furniture}
                      types={furnitureTypes}
                      selectedRegion={selectedRegion}
                      selectedFurnitureIds={selectedFurnitureIds}
                      activeFurnitureId={highlightedSurveyFurnitureId}
                      editMode={false}
                      addMode={false}
                      onRegionSelect={region => {
                        setSelectedRegion(region.id);
                        updateFurnitureSelection([]);
                      }}
                      onSelectionChange={ids => {
                        updateFurnitureSelection(ids);
                        setSelectedRegion(undefined);
                      }}
                    />
                    <div className="map-foot">
                      <span><i className="legend-region"/> Space areas <b>{regions.length}</b></span>
                      <span><i className="legend-furniture"/> Furniture <b>{furniture.length}</b></span>
                      <span><i className="legend-occupancy"/> Occupied <b>{furniture.reduce((sum, item) => sum + item.seats.filter(seat => seat.occupied).length, 0)}</b></span>
                    </div>
                  </section>
                  <aside className="detail-panel">
                    <details className="survey-help">
                      <summary>Need help?</summary>
                      <ul>
                        <li><strong>Select furniture:</strong> Click a marker to record which seats are occupied. Click another marker to change the selection.</li>
                        <li><strong>Select multiple:</strong> Press and hold, then drag across markers. Batch controls apply to every selected item.</li>
                        <li><strong>Select an area:</strong> Click a shaded area to see its name and furniture count.</li>
                        <li><strong>Change floors:</strong> Use the floor selector above the map. Your work stays with its floor while switching.</li>
                        <li><strong>Navigate:</strong> Use the mouse wheel or + / − to zoom. Select Fit, or click blank map space while zoomed in, to show the whole floor.</li>
                        <li><strong>Save:</strong> Choose Save survey when you are ready to finish. Leaving with unsaved changes prompts you to save or discard.</li>
                      </ul>
                    </details>
                    <div className="panel-head">
                      <div className="eyebrow">OBSERVATION DETAILS</div>
                      {(selectedFurnitureIds.length > 0 || selectedRegion) && (
                        <h2>{selectedFurnitureIds.length > 1
                        ? `${selectedFurnitureIds.length} furniture pieces selected`
                        : selectedFurniture
                          ? furnitureTypes.find(type => type.ftype === selectedFurniture.typeId)?.name
                          : selectedRegion
                            ? regions.find(region => region.id === selectedRegion)?.name
                            : null}</h2>
                      )}
                      {(selectedFurnitureIds.length > 0 || selectedRegion) && (
                        <p>{selectedFurnitureIds.length > 1
                        ? 'Update seat occupancy for all selected furniture.'
                        : selectedFurniture
                          ? 'Mark seats as occupied or unoccupied.'
                          : selectedRegion
                            ? `${regions.find(region => region.id === selectedRegion)?.room ?? ''} · Select furniture to record occupancy.`
                            : null}</p>
                      )}
                    </div>
                    {selectedRegion && !selectedFurniture && (
                      <div className="region-card"><span className="region-dot"/>
                        <div><strong>{selectedSurveyRegion?.name}</strong>
                          <small>{selectedSurveyRegion?.room}</small>
                          <small>{selectedRegionFurnitureCount} furniture {selectedRegionFurnitureCount === 1 ? 'item' : 'items'} in this area</small>
                        </div>
                      </div>
                    )}
                    {selectedFurnitureIds.length > 1 && (
                      <div className="batch-editor">
                        <section className="survey-selected-furniture">
                          <strong>Selected furniture</strong>
                          <div className="survey-selection-list" aria-label="Selected furniture">
                            {selectedFurnitureItems.map(item => (
                              <div
                                className="survey-selection-row"
                                key={item.id}
                                onMouseEnter={() => setHoveredSurveyFurnitureId(item.id)}
                                onMouseLeave={() => setHoveredSurveyFurnitureId(null)}
                              >
                                <button
                                  type="button"
                                  className="survey-selection-name"
                                  title={furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'Furniture'}
                                  onFocus={() => setFocusedSurveyFurnitureId(item.id)}
                                  onBlur={() => setFocusedSurveyFurnitureId(null)}
                                >
                                  {furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'Furniture'}
                                </button>
                                <span className="survey-selection-seats">
                                  <span>Seats</span>{item.seats.length}
                                </span>
                              </div>
                            ))}
                          </div>
                        </section>
                        <div className="batch-group">
                          <strong>Seat occupancy</strong>
                          <div className="batch-buttons">
                            <button onClick={() => setSelectedOccupancy(true)}>Mark occupied</button>
                            <button onClick={() => setSelectedOccupancy(false)}>Mark unoccupied</button>
                          </div>
                        </div>
                        <button className="clear-selection" onClick={() => updateFurnitureSelection([])}>Clear selection</button>
                      </div>
                    )}
                    {selectedFurniture && (
                      <FurnitureEditor item={selectedFurniture} types={furnitureTypes}
                        onUpdate={updater => updateFurniture(selectedFurniture.id, updater)}/>
                    )}
                    {!selectedFurniture && selectedFurnitureIds.length === 0 && !selectedRegion && (
                      <div className="instruction-card">
                        <div>↖</div><strong>Choose furniture</strong>
                        <p>Click furniture markers on the floor map to record occupancy.</p>
                      </div>
                    )}
                    <div className="panel-footer">
                      <span><i className="privacy-dot"/> Changes are saved when you finish.</span>
                    </div>
                  </aside>
                </div>
              </>
            )}

            {screen === 'layout' && (
              <>
                <Suspense fallback={<div className="screen-loading" role="status">Loading layout builder…</div>}>
                  <LayoutBuilder
                    key={floor.name}
                    floorName={floor.name}
                    onBack={() => requestScreenChange('home')}
                    initialRegions={getRegions(floor.name)}
                    initialFurniture={getSavedLayouts()[floor.name] ?? getInitialFurniture(floor.name)}
                    furnitureTypes={furnitureTypes}
                    floorSelector={
                      <IonSelect
                        className="floor-select"
                        aria-label="Choose layout floor"
                        value={floorId}
                        interface="popover"
                        onIonChange={(event) => setFloorId(Number(event.detail.value))}
                      >
                        {floors.map((option) => (
                          <IonSelectOption key={option.id} value={option.id}>
                            {option.name}
                          </IonSelectOption>
                        ))}
                      </IonSelect>
                    }
                    onPublished={() => setNotice('Default layout published for future surveys')}
                  />
                </Suspense>
              </>
            )}

            {screen === 'saved' && <><div className="page-heading compact"><div><div className="eyebrow">YOUR OBSERVATIONS</div><h1>Saved surveys</h1><p>Review a survey or export your findings.</p></div><div className="heading-actions"><label className="import-button"><IonIcon icon={cloudDownloadOutline}/> Import JSON<input type="file" accept="application/json,.json" onChange={importSurveyFile}/></label><IonButton fill="outline" onClick={() => setSurveys(getSavedSurveys())}><IonIcon slot="start" icon={searchOutline}/> Refresh list</IonButton></div></div>
              {surveys.length ? <div className="survey-table full-table"><div className="table-head"><span>Survey</span><span>Surveyor</span><span>Occupancy</span><span>Date</span><span>Actions</span></div>{surveys.map((survey) => <SurveyRow key={survey.id} survey={survey} onView={viewSurvey} onExport={(format) => downloadSurvey(survey, format)}/>)}</div> : <div className="empty-state"><div>◷</div><h2>No saved surveys yet</h2><p>When you complete a survey, it will be saved here.</p><IonButton onClick={startSurvey}>Start a survey</IonButton></div>}
            </>}

            {screen === 'analysis' && (
              <Suspense fallback={<div className="screen-loading" role="status">Loading analytics…</div>}>
                <SurveyAnalytics surveys={surveys} onStartSurvey={startSurvey} />
              </Suspense>
            )}
          </main>
        </div>
        </IonContent>
        <IonAlert
          isOpen={pendingExitScreen !== null}
          header="Leave the active survey?"
          message="You have unsaved observations. Save them before leaving, discard them, or stay on the survey."
          onDidDismiss={() => setPendingExitScreen(null)}
          buttons={[
            {
              text: 'Save and leave',
              handler: () => {
                if (pendingExitScreen !== null) {
                  persistActiveSurvey();
                  setScreen(pendingExitScreen);
                  setPendingExitScreen(null);
                }
              },
            },
            {
              text: 'Discard and leave',
              role: 'destructive',
              handler: () => {
                if (pendingExitScreen !== null) {
                  setActiveSurvey(null);
                  setFurniture([]);
                  setSurveyProgressByFloor({});
                  setSurveyHasUnsavedChanges(false);
                  updateFurnitureSelection([]);
                  setSelectedRegion(undefined);
                  setScreen(pendingExitScreen);
                  setPendingExitScreen(null);
                }
              },
            },
            { text: 'Stay', role: 'cancel' },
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
          <div className="seat-quick-actions">
            <button type="button" onClick={() => onUpdate(current => ({ ...current, seats: current.seats.map(seat => ({ ...seat, occupied: true })) }))}>Mark all occupied</button>
            <button type="button" onClick={() => onUpdate(current => ({ ...current, seats: current.seats.map(seat => ({ ...seat, occupied: false })) }))}>Clear all</button>
          </div>
          <div className="seat-visual-grid" aria-label="Seats at selected furniture">
            {item.seats.map((_, index) => {
              const isOccupied = index < occupiedCount;
              return (
                <button
                  type="button"
                  key={`${item.id}-${index}`}
                  className={`seat-tile ${isOccupied ? 'is-occupied' : ''}`}
                  aria-pressed={isOccupied}
                  aria-label={`Mark ${index + 1} ${index === 0 ? 'seat' : 'seats'} occupied`}
                  onClick={() => onUpdate(current => ({
                    ...current,
                    seats: current.seats.map((currentSeat, seatIndex) => ({
                      ...currentSeat,
                      occupied: seatIndex <= index,
                    })),
                  }))}
                >
                  <span className="seat-tile-icon" aria-hidden="true">▣</span>
                  <span>Seat {index + 1}</span>
                  <small>{isOccupied ? 'Occupied' : 'Empty'}</small>
                </button>
              );
            })}
          </div>
        </>
      )}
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
