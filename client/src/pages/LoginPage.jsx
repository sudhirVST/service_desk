import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { ApiError } from '../api/client.js';

function MailIcon() {
  return (
    <svg className="leading" width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect x="1.5" y="3" width="13" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2 4l6 4.5L14 4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg className="leading" width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5 7V5a3 3 0 016 0v2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
function EyeIcon({ open, onClick }) {
  return (
    <svg className="trailing" width="16" height="16" viewBox="0 0 16 16" fill="none" onClick={onClick}>
      <path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" stroke="currentColor" strokeWidth="1.2" />
      {open ? <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.2" /> : <path d="M2 2l12 12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />}
    </svg>
  );
}
function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 01-1.8 2.72v2.26h2.9c1.7-1.57 2.7-3.87 2.7-6.62z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.9-2.26c-.8.54-1.84.86-3.06.86-2.35 0-4.34-1.59-5.05-3.72H.9v2.33A9 9 0 009 18z" />
      <path fill="#FBBC05" d="M3.95 10.7A5.4 5.4 0 013.68 9c0-.59.1-1.16.27-1.7V4.97H.9A9 9 0 000 9c0 1.45.35 2.83.9 4.03l3.05-2.33z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.51.46 3.44 1.35l2.58-2.58C13.46.9 11.43 0 9 0A9 9 0 00.9 4.97l3.05 2.33C4.66 5.17 6.65 3.58 9 3.58z" />
    </svg>
  );
}
function CheckBadge() {
  return (
    <span className="rct-badge-check">
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
        <path d="M2.5 6.2l2.2 2.3L9.5 3.8" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
function TicketIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
      <rect x="1.5" y="4" width="13" height="8" rx="1.3" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6 4v8" stroke="currentColor" strokeWidth="1.2" strokeDasharray="1.6 1.6" />
    </svg>
  );
}
function ShieldIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
      <path d="M8 1.5l5.5 2v3.8c0 3.4-2.3 5.9-5.5 7.2-3.2-1.3-5.5-3.8-5.5-7.2V3.5L8 1.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}
function RocketIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
      <path d="M8 1.5c2.5 1 4 3.5 3.6 7.3-1 .3-2 .8-2.8 1.6-.8.8-1.3 1.8-1.6 2.8-3.8.4-6.3-1.1-7.3-3.6 1.6-.6 3-.4 4 .3-.7-1-1-2.4-.3-4C5.6 4.7 6.9 4.2 8 1.5z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate('/complaints', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to contact login service. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rct-app">
      <div className="rct-login-wrap">
        <div className="rct-login-brand">
          <div className="rct-login-brand-inner">
            <div className="rct-login-wordmark">
              <span>vasista</span>
              <CheckBadge />
            </div>
            <p className="rct-login-tagline">Innovation through high quality research</p>
            <hr className="rct-login-hr" />
            <h2 className="rct-login-product">VISD</h2>
            <p className="rct-login-product-sub">VASISTA INFRA SERVICE DESK</p>
            <hr className="rct-login-hr" />
            <p className="rct-login-pitch">Track device complaints and software requests — all in one place.</p>
            <ul className="rct-login-features">
              <li>
                <span className="rct-login-feature-icon"><TicketIcon /></span>
                Device complaint triage &amp; vendor escalation
              </li>
              <li>
                <span className="rct-login-feature-icon"><ShieldIcon /></span>
                Software request approval &amp; provisioning
              </li>
              <li>
                <span className="rct-login-feature-icon"><RocketIcon /></span>
                Real-time SLA &amp; status tracking
              </li>
            </ul>
          </div>
        </div>

        <div className="rct-login-form-side">
          <div className="rct-login-form-inner">
            <h1>Sign in to VISD</h1>
            <p className="rct-hint">Manage infra complaints and requests where your team works.</p>
            {error && <div className="rct-banner error" style={{ marginBottom: 14 }}>{error}</div>}
            <form onSubmit={handleSubmit}>
              <div className="rct-field">
                <label>Work email</label>
                <div className="rct-login-input-icon">
                  <MailIcon />
                  <input type="email" placeholder="you@vasista.in" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
                </div>
              </div>
              <div className="rct-field">
                <div className="rct-field-row">
                  <label>Password</label>
                  <a className="rct-login-forgot" href="#forgot" onClick={(e) => e.preventDefault()}>
                    Forgot password?
                  </a>
                </div>
                <div className="rct-login-input-icon">
                  <LockIcon />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <EyeIcon open={showPassword} onClick={() => setShowPassword((v) => !v)} />
                </div>
              </div>
              <button className="rct-btn rct-btn-brand" type="submit" disabled={busy}>
                {!busy && (
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path d="M2 8h11M9 4l4 4-4 4" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>

            <div className="rct-login-divider">or continue with</div>
            <button type="button" className="rct-btn rct-btn-google">
              <GoogleIcon /> Google SSO
            </button>

            <div className="rct-login-foot">
              <span>&copy; 2026 Vasista Systems</span>
              <span className="rct-login-status">
                <span className="dot" /> All systems operational
              </span>
            </div>

            <div className="rct-demo-accounts">
              Demo accounts (seeded):
              <div>Employee — emp@irc.local / Employee@123</div>
              <div>Network Admin — admin@irc.local / Admin@123</div>
              <div>Vendor — vendor@irc.local / Vendor@123</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
