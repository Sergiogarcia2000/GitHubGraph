import { browser } from 'wxt/browser';

export interface ExtensionSettings {
  pat: string;
  initialBranchLimit: number;
  commitsPerBranch: number;
  showTagsDefault: boolean;
  firstParentDefault: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  pat: '',
  initialBranchLimit: 30,
  commitsPerBranch: 25,
  showTagsDefault: true,
  firstParentDefault: false,
};

const STORAGE_KEY = 'githubBranchGraphSettings';

export async function getSettings(): Promise<ExtensionSettings> {
  try {
    const stored = await browser.storage.local.get(STORAGE_KEY);
    const raw = stored?.[STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
    if (!raw || typeof raw !== 'object') {
      return { ...DEFAULT_SETTINGS };
    }
    return {
      pat: typeof raw.pat === 'string' ? raw.pat.trim() : DEFAULT_SETTINGS.pat,
      initialBranchLimit:
        typeof raw.initialBranchLimit === 'number' &&
        raw.initialBranchLimit >= 5 &&
        raw.initialBranchLimit <= 100
          ? Math.round(raw.initialBranchLimit)
          : DEFAULT_SETTINGS.initialBranchLimit,
      commitsPerBranch:
        typeof raw.commitsPerBranch === 'number' &&
        raw.commitsPerBranch >= 10 &&
        raw.commitsPerBranch <= 100
          ? Math.round(raw.commitsPerBranch)
          : DEFAULT_SETTINGS.commitsPerBranch,
      showTagsDefault:
        typeof raw.showTagsDefault === 'boolean'
          ? raw.showTagsDefault
          : DEFAULT_SETTINGS.showTagsDefault,
      firstParentDefault:
        typeof raw.firstParentDefault === 'boolean'
          ? raw.firstParentDefault
          : DEFAULT_SETTINGS.firstParentDefault,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(
  partial: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next: ExtensionSettings = {
    ...current,
    ...partial,
    pat:
      partial.pat !== undefined
        ? partial.pat.trim()
        : current.pat,
  };
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export function subscribeSettings(
  callback: (settings: ExtensionSettings) => void,
): () => void {
  const listener = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    void getSettings().then(callback);
  };
  browser.storage.onChanged.addListener(listener);
  return () => {
    browser.storage.onChanged.removeListener(listener);
  };
}
