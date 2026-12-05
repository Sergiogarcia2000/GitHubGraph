# GithubGraph

A cross-browser extension (**Chrome, Edge, and Firefox**) that adds a Bitbucket-style vertical **All-Branches Commit Graph** natively inside GitHub repositories via a dedicated **Graph** tab.

---

## Features

- **Native GitHub `Graph` tab**: Injected into the repository navigation bar alongside *Code*, *Issues*, and *Pull requests*. Supports GitHub's modern Primer React UI, SPA/Turbo navigation, and automatically adapts to **Light, Dark, Dark Dimmed, and High Contrast** GitHub themes.
- **Vertical multi-branch SVG graph**: Topological-chronological ordering (safe against clock skew), multi-color branch lanes with smooth Bézier branch/merge curves, distinct merge commit nodes, inline branch & tag badges, author avatars, copyable short SHAs, and relative/exact dates.
- **Smart progressive loading for large repos**: Loads the default branch + the most recently active branches first, with a **Load more commits** button and a searchable **Branch selector** that can fetch any unloaded branch on demand.
- **Filters & view controls**:
  - Multi-branch selector to isolate specific branches.
  - Quick search by commit message, author, SHA, branch, or tag.
  - Author dropdown filter.
  - **Tags** toggle (show/hide tag badges).
  - **First-parent** toggle (`git log --first-parent` style simplification of complex merge histories).
- **Slide-over commit detail panel**: Click any commit row to view the full commit message, clickable parent commits (jump directly to parent in the graph), `+`/`-` diff stats, changed files list with status badges (`A`, `M`, `D`, `R`), and a direct link to GitHub.
- **Works with public & private/organization repositories**:
  - **Public repos**: works out of the box with zero configuration via GitHub's public REST API (60 req/h).
  - **Private / work repos & faster loading**: add a GitHub Personal Access Token (PAT) to use GitHub's **GraphQL API** (5,000 req/h), including automatic **SAML SSO** detection with a direct authorization link.

---

## Installation

### Prerequisites (when building from source)

- [Node.js](https://nodejs.org/) v20+ and `npm`

### 1. Clone and build the extension

```bash
git clone https://github.com/<your-username>/GithubGraph.git
cd GithubGraph
npm install
```

Build for your browser:

```bash
# Chrome / Edge (Manifest V3) -> .output/chrome-mv3/
npm run build

# Firefox -> .output/firefox-mv2/
npm run build:firefox

# Or build both at once
npm run build:all
```

> **Tip:** To generate distributable `.zip` bundles (for example, to attach to GitHub Releases), run `npm run zip:all`.

### 2. Load the extension in your browser

#### Google Chrome

1. Open `chrome://extensions` in the address bar.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the folder `.output/chrome-mv3`.
5. Open any GitHub repository (or refresh an already open GitHub tab) and click the new **Graph** tab.

#### Microsoft Edge

1. Open `edge://extensions` in the address bar.
2. Enable **Developer mode** (left sidebar toggle).
3. Click **Load unpacked**.
4. Select the folder `.output/chrome-mv3`.
5. Open or refresh any GitHub repository and click the **Graph** tab.

#### Mozilla Firefox

1. Open `about:debugging#/runtime/this-firefox` in the address bar.
2. Click **Load Temporary Add-on...**.
3. Select the file `.output/firefox-mv2/manifest.json`.
4. Open or refresh any GitHub repository and click the **Graph** tab.

---

## Obtaining & Configuring a GitHub PAT (Personal Access Token)

A PAT is **optional** for public repositories, but **recommended** (and required for private/organization repositories) because it unlocks GitHub's fast GraphQL API and increases the rate limit from **60 req/h** to **5,000 req/h**.

### Option A: Classic PAT *(Recommended if your company uses SAML SSO)*

1. On GitHub, click your **avatar** (top-right) → **Settings**.
2. Scroll down to the bottom of the left sidebar and click **Developer settings**.
3. Go to **Personal access tokens** → **Tokens (classic)**.
4. Click **Generate new token** → **Generate new token (classic)** *(direct link: `https://github.com/settings/tokens/new`)*.
5. Fill in the fields:
   - **Note**: `GithubGraph`
   - **Expiration**: choose your preferred expiration (e.g., 90 days)
   - **Select scopes**: check **`repo`** *(required to read commits/branches of private repositories)*
6. Click **Generate token** and copy the generated token (`ghp_...`).
7. **If your work organization uses SAML SSO**: back on the tokens list page, click **Configure SSO** next to your new token and click **Authorize** for your organization.

### Option B: Fine-grained PAT *(Read-only, least privilege)*

1. Go to **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. Select the **Resource owner** (your personal account or organization) and **Repository access**.
3. Under **Repository permissions**, set **Contents** to **Read-only** *(Metadata is selected automatically)*.
4. Click **Generate token** and copy the token (`github_pat_...`).
   *(Note: some organizations restrict fine-grained tokens or require admin approval. If so, use Option A.)*

### Adding the PAT to GithubGraph

1. Click the **GithubGraph** icon in your browser toolbar — or click **Settings** inside any repository's **Graph** tab.
2. Paste your PAT into the token field.
3. Click **Test token** to verify your username and remaining API quota.
4. Click **Save**. The Graph tab will automatically reload using GraphQL.

---

## Privacy & Security

- Your Personal Access Token is stored **exclusively in `browser.storage.local`** on your device — it is **never synced** to browser cloud storage.
- All API calls are executed from the extension's isolated background script directly to `https://api.github.com`.
- **Zero telemetry, zero analytics, zero third-party servers.**

---

## Development

```bash
# Start dev mode with HMR (Chrome/Edge)
npm run dev

# Start dev mode (Firefox)
npm run dev:firefox

# TypeScript typecheck
npm run typecheck

# Run unit tests (Vitest)
npm test

# Build & package ZIP archives for Chrome/Edge and Firefox
npm run zip:all
```

### Tech Stack

- [WXT](https://wxt.dev/) (cross-browser Manifest V3 / Firefox build framework)
- React 19 + TypeScript
- Custom lightweight SVG DAG commit graph engine ([src/graph/layout.ts](src/graph/layout.ts))
- Vitest for unit tests

---

## License

[MIT](LICENSE)
