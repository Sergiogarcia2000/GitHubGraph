import type { GraphRow } from './layout';

export interface RowFilterCriteria {
  query: string;
  author: string; // empty string means all authors
}

export interface AuthorOption {
  key: string;
  label: string;
  login?: string;
  avatarUrl?: string;
  count: number;
}

export function getAuthorKey(row: GraphRow): string {
  return (
    row.commit.authorLogin?.toLowerCase() ||
    row.commit.authorEmail?.toLowerCase() ||
    row.commit.authorName.toLowerCase()
  );
}

export function extractAuthorOptions(rows: GraphRow[]): AuthorOption[] {
  const map = new Map<string, AuthorOption>();
  for (const row of rows) {
    const key = getAuthorKey(row);
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(key, {
        key,
        label: row.commit.authorName,
        login: row.commit.authorLogin,
        avatarUrl: row.commit.authorAvatarUrl,
        count: 1,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.label.localeCompare(b.label);
  });
}

export function filterGraphRows(
  rows: GraphRow[],
  criteria: RowFilterCriteria,
): { rows: GraphRow[]; isFiltered: boolean } {
  const q = criteria.query.trim().toLowerCase();
  const author = criteria.author.trim().toLowerCase();

  if (!q && !author) {
    return { rows, isFiltered: false };
  }

  const filtered = rows.filter((row) => {
    if (author && getAuthorKey(row) !== author) {
      return false;
    }
    if (q) {
      const c = row.commit;
      const inSha = c.sha.toLowerCase().startsWith(q);
      const inMessage = c.message.toLowerCase().includes(q);
      const inAuthor =
        c.authorName.toLowerCase().includes(q) ||
        (c.authorLogin?.toLowerCase().includes(q) ?? false) ||
        c.authorEmail.toLowerCase().includes(q);
      const inRefs =
        row.branches.some((b) => b.name.toLowerCase().includes(q)) ||
        row.tags.some((t) => t.name.toLowerCase().includes(q));
      if (!inSha && !inMessage && !inAuthor && !inRefs) {
        return false;
      }
    }
    return true;
  });

  return { rows: filtered, isFiltered: true };
}
