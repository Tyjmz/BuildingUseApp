import { useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  IonAlert, IonApp, IonButton, IonContent, IonHeader, IonInput, IonModal, IonPage,
  IonSelect, IonSelectOption, IonTitle, IonToolbar,
} from '@ionic/react';
import { analyticsOutline, arrowBackOutline, checkmarkCircleOutline, cloudDownloadOutline, gridOutline, homeOutline, layersOutline, logOutOutline, peopleOutline, saveOutline, searchOutline } from 'ionicons/icons';
import { IonIcon } from '@ionic/react';
import FloorMap from './components/FloorMap';
import LayoutBuilder from './components/LayoutBuilder';
import SurveyAnalytics from './components/SurveyAnalytics';
import { loadPublishedLayout } from './services/layoutStore';
import {
  createSurvey, downloadSurvey, FurnitureItem, getFloors, getFurnitureTypes, getInitialFurniture,
  getRegions, getSavedLayouts, getSavedSurveys, importSurveys, saveSurvey, summarizeSurvey, Survey,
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
  const [selectedFurnitureIds, setSelectedFurnitureIds] = useState<string[]>([]);
  const [selectedRegion, setSelectedRegion] = useState<string>();
  const [selectedSaved, setSelectedSaved] = useState<Survey | null>(null);
  const [notice, setNotice] = useState('');
  const [pendingFloorId, setPendingFloorId] = useState<number | null>(null);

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
    updateFurnitureSelection([]);
    setSelectedRegion(undefined);
    setScreen('survey');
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
    const nextFloor = floors.find(item => item.id === nextFloorId) ?? floors[0];
    setFloorId(nextFloor.id);
    updateFurnitureSelection([]);
    setSelectedRegion(undefined);
    if (screen === 'survey') {
      const published = loadPublishedLayout(nextFloor.name);
      const startingFurniture = published?.furniture ?? getSavedLayouts()[nextFloor.name] ?? getInitialFurniture(nextFloor.name);
      const nextSurvey = createSurvey(surveyor, nextFloor, startingFurniture);
      setActiveSurvey(nextSurvey);
      setFurniture(nextSurvey.furniture);
    }
  }

  function requestFloorChange(nextFloorId: number) {
    if (nextFloorId === floorId) return;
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
                  onClick={() => setScreen('home')}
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
                  onClick={() => { setSurveys(getSavedSurveys()); setScreen('saved'); }}
                >
                  <IonIcon icon={searchOutline} /> Saved surveys
                </button>
                <button
                  className={screen === 'analysis' ? 'nav-active' : ''}
                  onClick={() => setScreen('analysis')}
                >
                  <IonIcon icon={analyticsOutline} /> Survey analysis
                </button>
                <div className="nav-caption nav-caption-spaced">TOOLS</div>
                <button
                  className={screen === 'layout' ? 'nav-active' : ''}
                  onClick={() => setScreen('layout')}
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
                    <button className="back-link" onClick={() => setScreen('home')}>
                      <IonIcon icon={arrowBackOutline}/> Back to overview
                    </button>
                    <div className="eyebrow">FIELD OBSERVATION</div>
                    <h1>New survey</h1>
                    <p>Choose a floor, then select a space or furniture to record activity.</p>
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
                      <IonSelect value={floorId} aria-label="Choose floor" interface="popover"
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
                      editMode={false}
                      addMode={false}
                      onRegionSelect={region => {
                        setSelectedRegion(region.id);
                        updateFurnitureSelection([]);
                      }}
                      onSelectionChange={ids => {
                        updateFurnitureSelection(ids);
                        if (ids.length) setSelectedRegion(undefined);
                      }}
                    />
                    <div className="map-foot">
                      <span><i className="legend-region"/> Space areas <b>{regions.length}</b></span>
                      <span><i className="legend-furniture"/> Furniture <b>{furniture.length}</b></span>
                      <span><i className="legend-occupancy"/> Occupied <b>{furniture.reduce((sum, item) => sum + item.seats.filter(seat => seat.occupied).length, 0)}</b></span>
                    </div>
                  </section>
                  <aside className="detail-panel">
                    <div className="panel-head">
                      <div className="eyebrow">OBSERVATION DETAILS</div>
                      <h2>{selectedFurnitureIds.length > 1
                        ? `${selectedFurnitureIds.length} furniture pieces selected`
                        : selectedFurniture
                          ? furnitureTypes.find(type => type.ftype === selectedFurniture.typeId)?.name
                          : selectedRegion
                            ? regions.find(region => region.id === selectedRegion)?.name
                            : 'Select a space'}</h2>
                      <p>{selectedFurnitureIds.length > 1
                        ? 'Apply occupancy and activity updates to all selected furniture.'
                        : selectedFurniture
                          ? 'Record who is using this furniture and what they are doing.'
                          : selectedRegion
                            ? `${regions.find(region => region.id === selectedRegion)?.room ?? ''} · Select furniture to record occupancy.`
                            : 'Click furniture markers to select one or more pieces.'}</p>
                    </div>
                    {selectedRegion && !selectedFurniture && (
                      <div className="region-card"><span className="region-dot"/>
                        <div><strong>{regions.find(region => region.id === selectedRegion)?.name}</strong>
                          <small>{regions.find(region => region.id === selectedRegion)?.room}</small></div>
                      </div>
                    )}
                    {selectedFurnitureIds.length > 1 && (
                      <div className="batch-editor">
                        <div className="batch-group">
                          <strong>Seat occupancy</strong>
                          <div className="batch-buttons">
                            <button onClick={() => setSelectedOccupancy(true)}>Mark occupied</button>
                            <button onClick={() => setSelectedOccupancy(false)}>Mark unoccupied</button>
                          </div>
                        </div>
                        <div className="batch-group">
                          <strong>Activities on all seats</strong>
                          {ACTIVITIES.map(activity => (
                            <div className="batch-row" key={activity}>
                              <span>{activity}</span>
                              <div className="batch-buttons">
                                <button onClick={() => setSelectedActivity(activity, true)}>Add</button>
                                <button onClick={() => setSelectedActivity(activity, false)}>Remove</button>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="batch-group">
                          <strong>Whiteboard use</strong>
                          {BOARD_ACTIVITIES.map(activity => (
                            <div className="batch-row" key={activity}>
                              <span>{activity}</span>
                              <div className="batch-buttons">
                                <button onClick={() => setSelectedWhiteboardActivity(activity, true)}>Add</button>
                                <button onClick={() => setSelectedWhiteboardActivity(activity, false)}>Remove</button>
                              </div>
                            </div>
                          ))}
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
                <div className="page-heading compact">
                  <div>
                    <div className="eyebrow">SPACE PLANNING</div>
                    <h1>Layout Builder</h1>
                    <p>Draw areas, arrange furniture, and publish a default layout.</p>
                  </div>
                  <IonSelect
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
                </div>
                <LayoutBuilder
                  key={floor.name}
                  floorName={floor.name}
                  initialRegions={getRegions(floor.name)}
                  initialFurniture={getSavedLayouts()[floor.name] ?? getInitialFurniture(floor.name)}
                  furnitureTypes={furnitureTypes}
                  onPublished={() => setNotice('Default layout published for future surveys')}
                />
              </>
            )}

            {screen === 'saved' && <><div className="page-heading compact"><div><div className="eyebrow">YOUR OBSERVATIONS</div><h1>Saved surveys</h1><p>Review a survey or export your findings.</p></div><div className="heading-actions"><label className="import-button"><IonIcon icon={cloudDownloadOutline}/> Import JSON<input type="file" accept="application/json,.json" onChange={importSurveyFile}/></label><IonButton fill="outline" onClick={() => setSurveys(getSavedSurveys())}><IonIcon slot="start" icon={searchOutline}/> Refresh list</IonButton></div></div>
              {surveys.length ? <div className="survey-table full-table"><div className="table-head"><span>Survey</span><span>Surveyor</span><span>Occupancy</span><span>Date</span><span>Actions</span></div>{surveys.map((survey) => <SurveyRow key={survey.id} survey={survey} onView={viewSurvey} onExport={(format) => downloadSurvey(survey, format)}/>)}</div> : <div className="empty-state"><div>◷</div><h2>No saved surveys yet</h2><p>When you complete a survey, it will be saved here.</p><IonButton onClick={startSurvey}>Start a survey</IonButton></div>}
            </>}

            {screen === 'analysis' && <SurveyAnalytics surveys={surveys} onStartSurvey={startSurvey} />}
          </main>
        </div>
        </IonContent>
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
          <div className="seat-quick-actions">
            <button type="button" onClick={() => onUpdate(current => ({ ...current, seats: current.seats.map(seat => ({ ...seat, occupied: true })) }))}>Mark all occupied</button>
            <button type="button" onClick={() => onUpdate(current => ({ ...current, seats: current.seats.map(seat => ({ ...seat, occupied: false })) }))}>Clear all</button>
          </div>
          <div className="seat-visual-grid" aria-label="Seats at selected furniture">
            {item.seats.map((seat, index) => (
              <button type="button" key={`${item.id}-${index}`} className={`seat-tile ${seat.occupied ? 'is-occupied' : ''}`}
                aria-pressed={seat.occupied} aria-label={`Seat ${index + 1}: ${seat.occupied ? 'occupied' : 'unoccupied'}`}
                onClick={() => editSeat(index, current => ({ ...current, occupied: !current.occupied }))}>
                <span className="seat-tile-icon" aria-hidden="true">▣</span>
                <span>Seat {index + 1}</span>
                <small>{seat.occupied ? 'Occupied' : 'Empty'}</small>
              </button>
            ))}
          </div>
          <div className="seat-activity-editor">
            <strong>Activities for occupied seats</strong>
            <p>Select activities for individual occupied seats below.</p>
            {item.seats.map((seat, index) => seat.occupied && (
              <div className="seat-activity-row" key={`${item.id}-activities-${index}`}>
                <strong>Seat {index + 1}</strong>
                <div className="activity-options">
                  {ACTIVITIES.map(activity => (
                    <label key={activity}>
                      <input type="checkbox" checked={seat.activity.includes(activity)}
                        onChange={event => editSeat(index, current => ({
                          ...current,
                          activity: event.target.checked ? [...new Set([...current.activity, activity])] : current.activity.filter(entry => entry !== activity),
                        }))} />
                      <span>{activity}</span>
                    </label>
                  ))}
                </div>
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
