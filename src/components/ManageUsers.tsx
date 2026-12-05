import { useState } from 'react';
import type { FormEvent } from 'react';
import { IonButton, IonInput } from '@ionic/react';
import { getSupabase } from '../data/supabaseClient';

type Feedback = { kind: 'success' | 'error'; message: string };

export default function ManageUsers() {
  const [email, setEmail] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  async function addUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    setFeedback(null);
    setIsAdding(true);
    try {
      const { data, error } = await getSupabase().rpc('add_allowed_email', {
        p_email: normalizedEmail
      });
      if (error) throw error;
      if (data === false) {
        setFeedback({ kind: 'error', message: `${normalizedEmail} is already approved.` });
        return;
      }
      if (data !== true) throw new Error('The server returned an unexpected response.');
      setEmail('');
      setFeedback({
        kind: 'success',
        message: `${normalizedEmail} was added as an admin. They can sign in with Google using this email.`
      });
    } catch (error) {
      setFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not add this email.'
      });
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <section className="manage-users">
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE ACCESS</div>
          <h1>Manage users</h1>
          <p>Approve one email at a time for Google sign-in.</p>
        </div>
      </div>
      <form className="manage-users-card" noValidate onSubmit={event => void addUser(event)}>
        <label htmlFor="approved-user-email">Email address</label>
        <div className="manage-users-form-row">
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
          <IonButton type="submit" disabled={isAdding || !email.trim()}>
            {isAdding ? 'Adding…' : 'Add'}
          </IonButton>
        </div>
        <p className="manage-users-help">
          The person can sign in later with Google. Adding an email does not create an account or send an invitation.
        </p>
        {feedback && (
          <p className={`manage-users-feedback ${feedback.kind}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
            {feedback.message}
          </p>
        )}
      </form>
    </section>
  );
}
