import React, { useEffect, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
  type ExtensionSettings,
} from '@/storage/settings';
import { sendBackgroundRequest } from '@/messaging/protocol';
import type { PatVerificationResult } from '@/types/git';
import { CheckIcon, ExternalLinkIcon, KeyIcon, XIcon } from './Icons';

interface SettingsModalProps {
  onClose: () => void;
  onSaved: (settings: ExtensionSettings) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  onClose,
  onSaved,
}) => {
  const [form, setForm] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [showPat, setShowPat] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<
    | { ok: true; data: PatVerificationResult }
    | { ok: false; message: string }
    | null
  >(null);

  useEffect(() => {
    void getSettings().then(setForm);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
    setSaving(false);
    onSaved(saved);
    onClose();
  };

  const handleClearPat = () => {
    setForm((prev) => ({ ...prev, pat: '' }));
    setTestResult(null);
  };

  return (
    <div
      className="gbg-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="gbg-modal" role="dialog" aria-label="GithubGraph Settings">
        <div className="gbg-modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <KeyIcon size={14} />
            <span>GithubGraph Settings</span>
          </span>
          <button
            type="button"
            className="gbg-btn gbg-btn-icon"
            style={{ height: 26 }}
            onClick={onClose}
            aria-label="Close settings"
          >
            <XIcon size={14} />
          </button>
        </div>

        <div className="gbg-modal-body">
          <div className="gbg-field">
            <label className="gbg-field-label" htmlFor="gbg-pat-input">
              GitHub Personal Access Token (stored locally only)
            </label>
            <div className="gbg-field-row">
              <input
                id="gbg-pat-input"
                type={showPat ? 'text' : 'password'}
                className="gbg-input gbg-input-plain"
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
                className="gbg-btn"
                onClick={() => setShowPat((v) => !v)}
              >
                {showPat ? 'Hide' : 'Show'}
              </button>
            </div>

            <div className="gbg-field-row" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="gbg-btn"
                disabled={testing || !form.pat.trim()}
                onClick={() => void handleTest()}
              >
                {testing ? 'Testing...' : 'Test token'}
              </button>
              {form.pat && (
                <button
                  type="button"
                  className="gbg-btn gbg-btn-danger"
                  onClick={handleClearPat}
                >
                  Clear
                </button>
              )}
              <a
                href="https://github.com/settings/tokens/new?description=GithubGraph&scopes=repo"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  marginLeft: 'auto',
                  fontSize: 12,
                  color: 'var(--gbg-fg-accent)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  textDecoration: 'none',
                }}
              >
                <span>Create token</span>
                <ExternalLinkIcon size={11} />
              </a>
            </div>

            <div className="gbg-field-hint">
              Saved only in <code>browser.storage.local</code> (never synced).
              Required for private repositories &amp; fast GraphQL (5,000 req/h).
              For Classic PAT use <code>repo</code> scope (and click{' '}
              <strong>Configure SSO</strong> if your org uses SAML). For
              Fine-grained PAT grant <strong>Contents: Read-only</strong>.
            </div>

            {testResult && (
              <div
                className={`gbg-banner ${testResult.ok ? '' : 'gbg-banner-danger'}`}
                style={{ marginBottom: 0, marginTop: 6, padding: '8px 10px' }}
              >
                {testResult.ok ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <CheckIcon size={14} />
                    <span>
                      Authenticated as <strong>@{testResult.data.login}</strong>
                      {testResult.data.rateLimit
                        ? ` (${testResult.data.rateLimit.remaining}/${testResult.data.rateLimit.limit} req left)`
                        : ''}
                    </span>
                  </span>
                ) : (
                  <span>{testResult.message}</span>
                )}
              </div>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 12,
            }}
          >
            <div className="gbg-field">
              <label className="gbg-field-label" htmlFor="gbg-branch-limit">
                Initial branches loaded
              </label>
              <input
                id="gbg-branch-limit"
                type="number"
                min={5}
                max={100}
                className="gbg-input gbg-input-plain"
                value={form.initialBranchLimit}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    initialBranchLimit: Number(e.target.value) || 30,
                  }))
                }
              />
              <span className="gbg-field-hint">Default: 30 most recent</span>
            </div>

            <div className="gbg-field">
              <label className="gbg-field-label" htmlFor="gbg-commits-per-branch">
                Commits per branch batch
              </label>
              <input
                id="gbg-commits-per-branch"
                type="number"
                min={10}
                max={100}
                className="gbg-input gbg-input-plain"
                value={form.commitsPerBranch}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    commitsPerBranch: Number(e.target.value) || 25,
                  }))
                }
              />
              <span className="gbg-field-hint">Default: 25 per page</span>
            </div>
          </div>

          <div className="gbg-field">
            <label className="gbg-checkbox-row">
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
            <label className="gbg-checkbox-row">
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
              <span>Enable First-parent view by default</span>
            </label>
          </div>
        </div>

        <div className="gbg-modal-footer">
          <button type="button" className="gbg-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="gbg-btn gbg-btn-primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving...' : 'Save & Reload Graph'}
          </button>
        </div>
      </div>
    </div>
  );
};
