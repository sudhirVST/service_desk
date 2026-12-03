import { useEffect, useState } from 'react';
import { ComplaintsApi } from '../api/resources.js';
import { useAuth } from '../auth/AuthContext.jsx';

function formatWhen(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

export function CommentThread({ ticketNo }) {
  const { user } = useAuth();
  const [comments, setComments] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const canPost = user.role === 'RCT_VENDOR' || user.role === 'RCT_NETWORK_ADMIN';

  useEffect(() => {
    let cancelled = false;
    ComplaintsApi.comments(ticketNo).then(({ comments }) => {
      if (!cancelled) setComments(comments);
    });
    return () => {
      cancelled = true;
    };
  }, [ticketNo]);

  async function post() {
    if (!draft.trim()) return;
    setBusy(true);
    try {
      const { comments } = await ComplaintsApi.addComment(ticketNo, draft.trim());
      setComments(comments);
      setDraft('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rct-comments">
      <div className="rct-field-label-row" style={{ marginBottom: 8 }}>
        <label>Comments{comments ? ` (${comments.length})` : ''}</label>
      </div>
      {comments === null ? (
        <p className="rct-hint">Loading comments…</p>
      ) : comments.length === 0 ? (
        <p className="rct-hint">
          No comments yet. {canPost ? 'Use this to ask for more detail, share a cost, or flag a problem.' : ''}
        </p>
      ) : (
        <div className="rct-comment-list">
          {comments.map((c) => (
            <div key={c.id} className="rct-comment">
              <div className="rct-comment-head">
                <b>{c.authorName}</b>
                <span className="rct-comment-role">{c.roleLabel}</span>
                <span className="rct-comment-time mono">{formatWhen(c.createdAt)}</span>
              </div>
              <p>{c.body}</p>
            </div>
          ))}
        </div>
      )}
      {canPost && (
        <div className="rct-comment-compose">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="e.g. Need photos of the damage, or: Repair estimate is ₹4,500 — approve to proceed."
          />
          <button className="rct-btn rct-btn-sm" disabled={busy || !draft.trim()} onClick={post}>
            Post Comment
          </button>
        </div>
      )}
    </div>
  );
}
