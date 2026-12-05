import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IonToolbar } from '@ionic/react';

export const PageToolbarTarget = createContext<HTMLElement | null>(null);

export default function PageToolbar({
  title,
  selector,
  actions
}: {
  title: string;
  selector?: ReactNode;
  actions?: ReactNode;
}) {
  const target = useContext(PageToolbarTarget);
  if (!target) return null;

  return createPortal(
    <IonToolbar className="page-toolbar">
      <div className="page-toolbar-content">
        <div className="page-toolbar-title">
          <h1>{title}</h1>
          {selector}
        </div>
        {actions && <div className="page-toolbar-actions">{actions}</div>}
      </div>
    </IonToolbar>,
    target
  );
}
