import { useState } from 'react';
import { authApi } from '../services/api';

export interface AccessReviewDetails {
  people: { name: string; email: string }[];
  shareLinks: number;
  aiKey: boolean;
  connections: number;
}

const button =
  'w-full min-h-11 py-3 px-4 font-medium rounded-lg transition-colors disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600';
const primary = `${button} bg-brand-600 hover:bg-brand-700 text-white`;
const secondary = `${button} bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 text-gray-900 dark:text-white ring-1 ring-gray-300 dark:ring-gray-600`;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Asked after a password reset or a Google sign-in, when other people or keys are attached to
 * the account. They are paused on the server until this is answered, so closing
 * the page is safe: the question comes back at the next sign-in.
 */
export default function AccessReview({
  review,
  onDone,
  passwordSaved = false,
}: {
  review: AccessReviewDetails;
  onDone: () => void;
  /** Straight after a reset: say that the new password took. */
  passwordSaved?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [startedClean, setStartedClean] = useState(false);

  const answer = async (choice: 'yes' | 'no') => {
    setBusy(true);
    setError('');
    try {
      await authApi.answerAccessReview(choice);
      if (choice === 'yes') onDone();
      else setStartedClean(true);
    } catch {
      setError('That did not save. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  // The full count sits above the names, so nobody below the fold is missed.
  const paused = [
    review.people.length > 0 && count(review.people.length, 'person', 'people'),
    review.shareLinks > 0 && count(review.shareLinks, 'share link', 'share links'),
    review.aiKey && '1 AI key',
    review.connections > 0 && count(review.connections, 'connected account', 'connected accounts'),
  ].filter((line): line is string => Boolean(line));

  return (
    // Top of the screen on a phone, so the cookie bar never covers a button.
    <main className="min-h-screen flex items-start sm:items-center justify-center bg-gradient-to-br from-brand-50 via-white to-blue-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-800 px-4 py-4">
      <div className="w-full max-w-md bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 sm:p-8 ring-1 ring-gray-200/50 dark:ring-gray-700/50">
        {startedClean ? (
          <div className="space-y-4" role="status">
            <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Only you have access now</h1>
            <p className="text-base text-gray-600 dark:text-gray-300">
              Your canvases are still here. Invite people, share a canvas or add an AI key whenever you like.
            </p>
            <button type="button" className={primary} onClick={onDone}>
              Go to my canvases
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Did you set up this workspace?</h1>
            <p className="text-base text-gray-600 dark:text-gray-300">
              {passwordSaved && 'Your new password is saved. '}Your canvases stay either way. These are paused until you
              answer:
            </p>
            <p className="text-base font-medium text-gray-900 dark:text-white">{paused.join(', ')}</p>
            {review.people.length > 0 && (
              <ul
                aria-label="People with access"
                tabIndex={0}
                className="max-h-36 sm:max-h-64 overflow-y-auto rounded-lg bg-gray-50 dark:bg-gray-900/40 px-4 divide-y divide-gray-200 dark:divide-gray-700 text-sm text-gray-900 dark:text-white"
              >
                {review.people.map((person) => (
                  <li key={person.email} className="py-2.5">
                    <span className="block font-medium break-words">{person.name}</span>
                    <span className="block text-gray-600 dark:text-gray-300 break-all">{person.email}</span>
                  </li>
                ))}
              </ul>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
            <div className="space-y-3">
              <button type="button" className={primary} disabled={busy} onClick={() => void answer('yes')}>
                Yes, keep everything
              </button>
              <button type="button" className={secondary} disabled={busy} onClick={() => void answer('no')}>
                No, start clean
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
