import React, { useEffect, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
  type ExtensionSettings,
} from '@/storage/settings';
import { sendBackgroundRequest } from '@/messaging/protocol';
import type { PatVerificationResult } from '@/types/git';
import { CheckIcon, ExternalLinkIcon, GitBranchIcon } from '@/components/Icons';

export const App: React.FC = () => {
  const [form, setForm] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [savedPatPresent, setSavedPatPresent] = useState(false);
  const [showPat, setShowPat] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [testResult, setTestResult] = useState<
    | { ok: true; data: PatVerificationResult }
    | { ok: false; message: string }
    | null
  >(null);

  useEffect(() => {
    void getSettings().then((s) => {
      setForm(s);
      setSavedPatPresent(s.pat.length > 0);
    });
  }, []);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await sendBackgroundRequest<PatVerificationResult>({
      type: 'TEST_PAT',
      pat: form.pat,
    });
    setTesting(false);
    if (res.ok) {
      setTestResult({ ok: true, data: res.data });
    } else {
      setTestResult({ ok: false, message: res.error.message });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    const saved = await saveSettings(form);
    setForm(saved);
    setSavedPatPresent(saved.pat.length > 0);
    setSaving(false);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleClearPat = async () => {
    const next = { ...form, pat: '' };
    setForm(next);
    setTestResult(null);
    const saved = await saveSettings(next);
    setSavedPatPresent(saved.pat.length > 0);
  };

  return (
    <div>
      <header className="pop-header">
        <div className="pop-title">
          <GitBranchIcon size={16} />
          <span>GithubGraph</span>
        </div>
        <span className="pop-badge">
          <span
            className={`pop-dot ${savedPatPresent ? 'pop-dot-ok' : 'pop-dot-warn'}`}
          />
          <span>{savedPatPresent ? 'PAT Active' : 'Public Only'}</span>
        </span>
      </header>

      <main className="pop-body">
        <div className="pop-field">
          <div className="pop-row" style={{ justifyContent: 'space-between' }}>
            <label className="pop-label" htmlFor="pop-pat">
              Personal Access Token (local only)
            </label>
            <a
              className="pop-link"
              href="https://github.com/settings/tokens/new?description=GithubGraph&scopes=repo"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>Create PAT</span>
              <ExternalLinkIcon size={11} />
            </a>
          </div>

          <div className="pop-row">
            <input
              id="pop-pat"
              type={showPat ? 'text' : 'password'}
              className="pop-input"
              placeholder="ghp_... or github_pat_..."
              value={form.pat}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, pat: e.target.value }));
                setTestResult(null);
              }}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              className="pop-btn"
              onClick={() => setShowPat((v) => !v)}
            >
              {showPat ? 'Hide' : 'Show'}
            </button>
          </div>

          <div className="pop-row">
            <button
              type="button"
              className="pop-btn"
              disabled={testing || !form.pat.trim()}
              onClick={() => void handleTest()}
            >
              {testing ? 'Testing...' : 'Test token'}
            </button>
            {form.pat && (
              <button
                type="button"
                className="pop-btn pop-btn-danger"
                onClick={() => void handleClearPat()}
              >
                Clear
              </button>
            )}
          </div>

          <div className="pop-hint">
            Stored strictly in <code>storage.local</code> (not synced). Needed
            for private/work repos &amp; fast GraphQL (5,000 req/h). If your org
            uses SAML SSO, authorize the PAT for your org in GitHub token
            settings.
          </div>

          {testResult && (
            <div
              className={`pop-alert ${testResult.ok ? 'pop-alert-ok' : 'pop-alert-err'}`}
            >
              {testResult.ok ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <CheckIcon size={13} />
                  <span>
                    Signed in as <strong>@{testResult.data.login}</strong>
                    {testResult.data.rateLimit
                      ? ` (${testResult.data.rateLimit.remaining}/${testResult.data.rateLimit.limit} left)`
                      : ''}
                  </span>
                </span>
              ) : (
                <span>{testResult.message}</span>
              )}
            </div>
          )}
        </div>

        <div className="pop-grid">
          <div className="pop-field">
            <label className="pop-label" htmlFor="pop-branches">
              Initial branches
            </label>
            <input
              id="pop-branches"
              type="number"
              min={5}
              max={100}
              className="pop-input"
              value={form.initialBranchLimit}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  initialBranchLimit: Number(e.target.value) || 30,
                }))
              }
            />
          </div>
          <div className="pop-field">
            <label className="pop-label" htmlFor="pop-commits">
              Commits / branch
            </label>
            <input
              id="pop-commits"
              type="number"
              min={10}
              max={100}
              className="pop-input"
              value={form.commitsPerBranch}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  commitsPerBranch: Number(e.target.value) || 25,
                }))
              }
            />
          </div>
        </div>

        <div className="pop-field">
          <label className="pop-check">
            <input
              type="checkbox"
              checked={form.showTagsDefault}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  showTagsDefault: e.target.checked,
                }))
              }
            />
            <span>Show tag badges by default</span>
          </label>
          <label className="pop-check">
            <input
              type="checkbox"
              checked={form.firstParentDefault}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  firstParentDefault: e.target.checked,
                }))
              }
            />
            <span>Enable First-parent mode by default</span>
          </label>
        </div>

        <div className="pop-row" style={{ justifyContent: 'flex-end' }}>
          {savedNotice && (
            <span
              style={{
                marginRight: 'auto',
                color: 'var(--pop-success)',
                fontSize: 12,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <CheckIcon size={13} />
              <span>Saved!</span>
            </span>
          )}
          <button
            type="button"
            className="pop-btn pop-btn-primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>
      </main>

      <footer className="pop-footer">
        <span>Open any GitHub repo and click the Graph tab.</span>
      </footer>
    </div>
  );
};
