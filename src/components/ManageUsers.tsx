import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { IonButton, IonInput, IonSelect, IonSelectOption } from '@ionic/react';
import { getSupabase } from '../data/supabaseClient';
import type { UserRole } from '../auth/AuthGate';

type Feedback = { kind: 'success' | 'error'; message: string };
type AllowedUser = { email: string; role: UserRole; signed_in: boolean };

const EMAIL_PATTERN =
  /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;

function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  const [local = ''] = email.split('@');
  if (
    email.length > 254 ||
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !EMAIL_PATTERN.test(email)
  ) {
    return null;
  }
  return email;
}

function getErrorProperties(error: unknown): { code?: string; message: string } {
  if (error instanceof Error) {
    const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;
    return { code, message: error.message };
  }
  if (typeof error === 'object' && error !== null) {
    const properties = error as { code?: unknown; message?: unknown };
    return {
      code: typeof properties.code === 'string' ? properties.code : undefined,
      message: typeof properties.message === 'string' ? properties.message : ''
    };
  }
  return { message: typeof error === 'string' ? error : '' };
}

function rpcError(operation: string, error: unknown): Error {
  const { code, message } = getErrorProperties(error);
  console.error(`Manage users ${operation} request failed.`, { code, message });
  if (code === 'PGRST202' || code === '42883') {
    return new Error('User management is not installed in the database. Apply migration 0005_user_management.sql.');
  }
  return new Error(message || `Could not ${operation} user. Check the database connection and try again.`);
}

function parseUsers(data: unknown): AllowedUser[] {
  if (!Array.isArray(data)) throw new Error('The database returned an unexpected user list.');
  return data.map((item: unknown) => {
    if (typeof item !== 'object' || item === null) {
      throw new Error('The database returned an unexpected user list.');
    }
    const row = item as Record<string, unknown>;
    if (
      typeof row.email !== 'string' ||
      (row.role !== 'admin' && row.role !== 'surveyor') ||
      typeof row.signed_in !== 'boolean'
    ) {
      throw new Error('The database returned an unexpected user list.');
    }
    return { email: row.email, role: row.role, signed_in: row.signed_in };
  });
}

function roleLabel(role: UserRole): string {
  return role === 'admin' ? 'Admin' : 'Surveyor';
}

export default function ManageUsers() {
  const [users, setUsers] = useState<AllowedUser[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('surveyor');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [loadError, setLoadError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('surveyor');
  const adminCount = users.filter(user => user.role === 'admin').length;

  async function reloadUsers(): Promise<boolean> {
    setIsLoading(true);
    setLoadError('');
    try {
      const { data, error } = await getSupabase().rpc('list_allowed_users');
      if (error) throw rpcError('load', error);
      setUsers(parseUsers(data));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load approved users.';
      setLoadError(message);
      return false;
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void reloadUsers();
  }, []);

  async function addUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = normalizeEmail(email);
    setFeedback(null);
    if (!normalizedEmail) {
      setFeedback({ kind: 'error', message: 'Enter a valid email address.' });
      return;
    }
    if (users.some(user => user.email === normalizedEmail)) {
      setFeedback({ kind: 'error', message: 'That email already has access.' });
      return;
    }

    setIsAdding(true);
    try {
      const { data, error } = await getSupabase().rpc('add_allowed_email', {
        p_email: normalizedEmail,
        p_role: role
      });
      if (error) throw rpcError('add', error);
      if (data !== true) {
        setFeedback({ kind: 'error', message: 'That email already has access.' });
        return;
      }
      setEmail('');
      setFeedback({
        kind: 'success',
        message: `${normalizedEmail} was approved as ${roleLabel(role)}. They can sign in later with Google.`
      });
      await reloadUsers();
    } catch (error) {
      setFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not add user.'
      });
    } finally {
      setIsAdding(false);
    }
  }

  function beginEdit(user: AllowedUser) {
    setFeedback(null);
    setEditingEmail(user.email);
    setEditEmail(user.email);
    setEditRole(user.role);
  }

  async function saveEdit(user: AllowedUser) {
    const normalizedEmail = normalizeEmail(editEmail);
    setFeedback(null);
    if (!normalizedEmail) {
      setFeedback({ kind: 'error', message: 'Enter a valid email address.' });
      return;
    }
    if (users.some(item => item.email !== user.email && item.email === normalizedEmail)) {
      setFeedback({ kind: 'error', message: 'That email already has access.' });
      return;
    }
    if (user.role === 'admin' && editRole !== 'admin' && adminCount <= 1) {
      setFeedback({ kind: 'error', message: 'You cannot demote the last Admin.' });
      return;
    }

    setBusyEmail(user.email);
    try {
      const { data, error } = await getSupabase().rpc('update_allowed_email', {
        p_email: user.email,
        p_new_email: normalizedEmail,
        p_role: editRole
      });
      if (error) throw rpcError('update', error);
      if (data !== true) {
        setFeedback({ kind: 'error', message: 'That email already has access.' });
        return;
      }
      setEditingEmail(null);
      setFeedback({
        kind: 'success',
        message: normalizedEmail === user.email
          ? `${normalizedEmail} was updated.`
          : `Email updated to ${normalizedEmail}. The person must sign in with the new Google email.`
      });
      await reloadUsers();
    } catch (error) {
      setFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not update user.'
      });
    } finally {
      setBusyEmail(null);
    }
  }

  async function deleteUser(user: AllowedUser) {
    if (user.role === 'admin' && adminCount <= 1) {
      setFeedback({ kind: 'error', message: 'You cannot delete the last Admin.' });
      return;
    }
    if (!window.confirm(`Remove ${user.email}? This will revoke their access immediately.`)) return;

    setFeedback(null);
    setBusyEmail(user.email);
    try {
      const { data, error } = await getSupabase().rpc('delete_allowed_email', {
        p_email: user.email
      });
      if (error) throw rpcError('delete', error);
      if (data !== true) {
        setFeedback({ kind: 'error', message: 'That approved email no longer exists.' });
        return;
      }
      setFeedback({ kind: 'success', message: `${user.email} was removed and access revoked.` });
      await reloadUsers();
    } catch (error) {
      setFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not delete user.'
      });
    } finally {
      setBusyEmail(null);
    }
  }

  return (
    <section className="manage-users">
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE ACCESS</div>
          <h1>Manage users</h1>
          <p>Approve email access and assign one role to each person.</p>
        </div>
      </div>

      <form className="manage-users-card" noValidate onSubmit={event => void addUser(event)}>
        <div className="manage-users-fields">
          <div className="manage-users-field">
            <label htmlFor="approved-user-email">Email address</label>
            <IonInput
              id="approved-user-email"
              type="email"
              inputMode="email"
              autocomplete="email"
              required
              maxlength={254}
              placeholder="name@example.edu"
              value={email}
              disabled={isAdding}
              onIonInput={event => setEmail(event.detail.value ?? '')}
            />
          </div>
          <div className="manage-users-field">
            <label htmlFor="approved-user-role">Role</label>
            <IonSelect
              id="approved-user-role"
              value={role}
              interface="popover"
              aria-label="Role for new user"
              disabled={isAdding}
              onIonChange={event => {
                if (event.detail.value === 'admin' || event.detail.value === 'surveyor') {
                  setRole(event.detail.value);
                }
              }}
            >
              <IonSelectOption value="admin">Admin</IonSelectOption>
              <IonSelectOption value="surveyor">Surveyor</IonSelectOption>
            </IonSelect>
          </div>
          <IonButton type="submit" disabled={isAdding || !email.trim()}>
            {isAdding ? 'Adding…' : 'Add user'}
          </IonButton>
        </div>
        <p className="manage-users-help">
          This approves access only. It does not create an account or send an invitation or verification email.
          The person signs in later using Google with this email.
        </p>
      </form>

      <div className="manage-users-list-heading">
        <div>
          <h2>Approved users</h2>
          <p>Active means the person has signed in to the app at least once.</p>
        </div>
        <IonButton fill="outline" size="small" onClick={() => void reloadUsers()} disabled={isLoading}>
          Refresh
        </IonButton>
      </div>

      {feedback && (
        <p className={`manage-users-feedback ${feedback.kind}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
          {feedback.message}
        </p>
      )}
      {loadError && <p className="manage-users-feedback error" role="alert">{loadError}</p>}

      <div className="manage-users-table-wrap">
        <table className="manage-users-table">
          <caption className="visually-hidden">Approved workspace users</caption>
          <thead>
            <tr>
              <th scope="col">Email</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col"><span className="visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {isLoading && users.length === 0 ? (
              <tr><td colSpan={4}>Loading approved users…</td></tr>
            ) : users.length === 0 ? (
              <tr><td colSpan={4}>{loadError ? 'The user list could not be loaded.' : 'No approved users found.'}</td></tr>
            ) : users.map(user => {
              const isEditing = editingEmail === user.email;
              const isBusy = busyEmail === user.email;
              return (
                <tr key={user.email}>
                  <td>
                    {isEditing ? (
                      <IonInput
                        className="manage-user-edit-input"
                        type="email"
                        inputMode="email"
                        aria-label={`Edit email for ${user.email}`}
                        value={editEmail}
                        disabled={isBusy}
                        onIonInput={event => setEditEmail(event.detail.value ?? '')}
                      />
                    ) : user.email}
                  </td>
                  <td>
                    {isEditing ? (
                      <IonSelect
                        className="manage-user-edit-select"
                        value={editRole}
                        interface="popover"
                        aria-label={`Edit role for ${user.email}`}
                        disabled={isBusy}
                        onIonChange={event => {
                          if (event.detail.value === 'admin' || event.detail.value === 'surveyor') {
                            setEditRole(event.detail.value);
                          }
                        }}
                      >
                        <IonSelectOption value="admin">Admin</IonSelectOption>
                        <IonSelectOption
                          value="surveyor"
                          disabled={user.role === 'admin' && adminCount <= 1}
                        >
                          Surveyor
                        </IonSelectOption>
                      </IonSelect>
                    ) : roleLabel(user.role)}
                  </td>
                  <td>
                    <span className={`manage-user-status${user.signed_in ? ' active' : ''}`}>
                      {user.signed_in ? 'Active' : 'Not signed in'}
                    </span>
                  </td>
                  <td className="manage-user-actions">
                    {isEditing ? (
                      <>
                        <IonButton size="small" onClick={() => void saveEdit(user)} disabled={isBusy}>
                          Save
                        </IonButton>
                        <IonButton size="small" fill="clear" onClick={() => setEditingEmail(null)} disabled={isBusy}>
                          Cancel
                        </IonButton>
                      </>
                    ) : (
                      <>
                        <IonButton
                          size="small"
                          fill="clear"
                          aria-label={`Edit ${user.email}`}
                          onClick={() => beginEdit(user)}
                        >
                          Edit
                        </IonButton>
                        <IonButton
                          size="small"
                          fill="clear"
                          color="danger"
                          aria-label={`Delete ${user.email}`}
                          onClick={() => void deleteUser(user)}
                          disabled={isBusy || (user.role === 'admin' && adminCount <= 1)}
                          title={user.role === 'admin' && adminCount <= 1 ? 'The last Admin cannot be deleted' : undefined}
                        >
                          Delete
                        </IonButton>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
