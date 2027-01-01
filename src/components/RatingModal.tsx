import { useEffect, useState } from 'react';
import { Copy, ExternalLink, MessageSquare, Star } from 'lucide-react';
import { Modal, InfoNote, cx } from './ui';
import {
  FEEDBACK_REPO_URL, RATING_TAGS, buildRatingIssue, ratingStars, ratingWord, readRating, saveRating,
  type ModusRating,
} from '../lib/feedback';
import { APP_VERSION } from '../lib/changelog';

type Notice = { tone: 'green' | 'blue' | 'amber'; text: string };

export default function RatingModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved?: (rating: ModusRating) => void }) {
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [hover, setHover] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Load the saved rating each time the popup opens.
  useEffect(() => {
    if (!open) return;
    const saved = readRating();
    setRating(saved?.rating || 0);
    setTags(saved?.tags || []);
    setComment(saved?.comment || '');
    setHover(0);
    setNotice(null);
  }, [open]);

  const shown = hover || rating;
  const issue = rating > 0 ? buildRatingIssue(rating, tags, comment) : null;

  function persist(sent: boolean): ModusRating | null {
    if (rating < 1) return null;
    const prev = readRating();
    const saved: ModusRating = {
      rating,
      tags,
      comment: comment.trim(),
      appVersion: APP_VERSION,
      updatedAt: new Date().toISOString(),
      sentAt: sent ? new Date().toISOString() : (prev?.sentAt && prev.rating === rating ? prev.sentAt : undefined),
    };
    saveRating(saved);
    onSaved?.(saved);
    return saved;
  }

  function handleClose() {
    persist(false);
    onClose();
  }

  function handleSend() {
    if (!issue) return;
    persist(true);
    setNotice({ tone: 'green', text: 'GitHub opened in a new tab with your rating in an issue draft. Press Submit new issue there to send it.' });
  }

  async function handleCopy() {
    if (!issue) return;
    persist(false);
    const text = `${issue.title}\n\n${issue.body}\n\nPost it at ${FEEDBACK_REPO_URL}/issues`;
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ tone: 'blue', text: 'Feedback copied to the clipboard. Paste it into a new issue in the MODUS feedback repository, or share it directly with the developer.' });
    } catch {
      setNotice({ tone: 'amber', text: 'The browser did not allow clipboard access. Select your text and copy it by hand, or open the GitHub issue draft.' });
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Rate MODUS"
      subtitle="How is MODUS working for you? Your rating helps decide what to build next."
      size="md"
      footer={
        <div className="rate-footer">
          <button type="button" className="btn" onClick={handleClose}>{rating > 0 ? 'Close' : 'Not now'}</button>
          <button type="button" className="btn" onClick={() => void handleCopy()} disabled={rating < 1}><Copy size={14} />Copy feedback</button>
          {issue ? (
            <a className="btn btn-primary" href={issue.url} target="_blank" rel="noopener noreferrer" onClick={handleSend}><ExternalLink size={14} />Send feedback on GitHub</a>
          ) : (
            <button type="button" className="btn btn-primary" disabled><ExternalLink size={14} />Send feedback on GitHub</button>
          )}
        </div>
      }
    >
      <div className="rate-form" data-testid="rating-dialog">
        <div className="field">
          <span className="label">Your rating</span>
          <div className="rate-stars" role="radiogroup" aria-label="Rate MODUS from 1 to 5 stars" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} star${n === 1 ? '' : 's'}`}
                className={cx('rate-star', n <= shown && 'on')}
                onMouseEnter={() => setHover(n)}
                onFocus={() => setHover(n)}
                onBlur={() => setHover(0)}
                onClick={() => { setRating(n); setNotice(null); }}
              >
                <Star size={24} fill={n <= shown ? 'currentColor' : 'none'} />
              </button>
            ))}
            <span className="rate-word" data-testid="rating-word">{rating > 0 ? `${ratingStars(rating)} ${ratingWord(rating)}` : 'Pick 1 to 5 stars'}</span>
          </div>
        </div>
        <div className="field">
          <span className="label">What stands out? (optional)</span>
          <div className="rate-tags">
            {RATING_TAGS.map((tag) => {
              const on = tags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={on}
                  className={cx('rate-tag', on && 'on')}
                  onClick={() => { setTags((cur) => (cur.includes(tag) ? cur.filter((x) => x !== tag) : [...cur, tag])); setNotice(null); }}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
        <label className="field">
          <span className="label">Your comment (optional)</span>
          <textarea
            className="textarea"
            rows={4}
            maxLength={1000}
            value={comment}
            onChange={(e) => { setComment(e.target.value); setNotice(null); }}
            placeholder="What works well? What should be better?"
            aria-label="Rating comment"
          />
          <span className="field-hint">{comment.length} / 1000 characters</span>
        </label>
        {notice ? (
          <InfoNote tone={notice.tone} icon={<MessageSquare size={15} />}>{notice.text}</InfoNote>
        ) : (
          <InfoNote tone="neutral">
            <strong>Send feedback on GitHub</strong> opens a new issue draft in the public <a href={FEEDBACK_REPO_URL} target="_blank" rel="noopener noreferrer">MODUS feedback repository</a>. Nothing is posted until you press Submit new issue on GitHub. No GitHub account? Press Copy feedback and share it directly. Do not include private information.
          </InfoNote>
        )}
      </div>
    </Modal>
  );
}
