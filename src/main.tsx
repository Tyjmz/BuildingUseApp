import React from 'react';
import { createRoot } from 'react-dom/client';
import { setupIonicReact } from '@ionic/react';
import '@ionic/react/css/core.css';
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';
import '@ionic/react/css/padding.css';
import '@ionic/react/css/flex-utils.css';
import './theme.css';
import './styles/appShell.css';
import './styles/dashboard.css';
import './styles/auth.css';
import './styles/surveyWorkspace.css';
import './styles/surveyEditor.css';
import './styles/analysis.css';
import './styles/surveyMap.css';
import './styles/furnitureItems.css';
import './styles/manageUsers.css';
import './styles/responsive.css';
import AuthGate from './auth/AuthGate';
import App from './App';

setupIonicReact({ mode: 'md' });
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthGate><App /></AuthGate>
  </React.StrictMode>
);
