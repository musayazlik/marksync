import { describeBookmark } from './ai-sort';
import { childrenByParent, isLive, liveRecords } from './records';
import { addProposals, readProposal, type AssistantProposal, type ProposalsFile } from './proposals';
import { flattenBookmarks, isOpenable, searchBookmarks, type SearchNode } from './search';
import { isRootKey, ROOT_KEYS, type RecordMap, type RootKey, type SyncRecord } from './types';
import { tagCounts, type TagMap } from './tags';

/**
 * The bookmark library as the MCP tools and the web viewer see it: the records of
 * sync-state.json and the tags of tags.json, both from the user's Drive.
 * Read-only; changes are only ever proposals. Pure logic, unit tested.
 */

export const ROOT_NAMES: Record<RootKey, string> = {
  toolbar: 'Bookmarks bar',
  menu: 'Bookmarks menu',
  other: 'Other bookmarks',
  mobile: 'Mobile bookmarks',
};

export interface BookmarkView {
  id: string;
  title: string;
  url: string;
  folder: string;
  folderId: string;
  tags?: string[];
}

export interface FolderView {
  id: string;
  path: string;
  bookmarks: number;
  folders: number;
}

/**
 * A bookmark as an AI assistant sees it when sorting or naming: the address
 * without the query string and fragment (they can hold session tokens or
 * personal data), as the extension's own AI sorting sends it.
 */
export interface AiBookmark {
  id: string;
  title: string;
  address: string;
  folder: string;
  tags?: string[];
  /** A proposal for this bookmark is already waiting for the user's approval. */
  pending?: string[];
}

export interface SortingContext {
  folder: { id: string; path: string };
  /** Bookmarks directly in the folder, in folder order. */
  bookmarks: AiBookmark[];
  /** Bookmarks still to sort (beyond `limit` too). */
  total: number;
  /** Bookmarks left out because a move proposal for them is already waiting. */
  waiting: number;
  /** Folders a bookmark may go to: every folder but the one being sorted. */
  folders: { id: string; path: string }[];
  /** Tags already in use, most used first, so the assistant reuses their spelling. */
  tags: { tag: string; count: number }[];
}

/** Proposal kinds waiting per bookmark or folder ID. */
export type PendingMap = ReadonlyMap<string, readonly string[]>;

export const MAX_CONTEXT_BOOKMARKS = 200;
const MAX_CONTEXT_FOLDERS = 1000;
const MAX_CONTEXT_TAGS = 100;

export class Library {
  private readonly byParent: Map<string, SyncRecord[]>;
  private readonly live: Map<string, SyncRecord>;

  constructor(
    readonly records: RecordMap,
    readonly tags: TagMap = {},
  ) {
    this.byParent = childrenByParent(records);
    this.live = new Map(liveRecords(records).map((r) => [r.id, r]));
  }

  /** "Bookmarks bar / Work / Docs" for a folder ID or a top-level key. */
  path(folderId: string): string {
    const parts: string[] = [];
    let id = folderId;
    for (let guard = 0; guard < 300; guard++) {
      if (isRootKey(id)) return [ROOT_NAMES[id], ...parts].join(' / ');
      const r = this.live.get(id);
      if (!r) return parts.join(' / ');
      parts.unshift(r.title || '(untitled)');
      id = r.parentId;
    }
    return parts.join(' / ');
  }

  isFolder(ref: string): boolean {
    return isRootKey(ref) || this.live.get(ref)?.kind === 'folder';
  }

  private tagsOf(id: string): string[] | undefined {
    const tags = this.tags[id]?.tags;
    return tags?.length ? tags : undefined;
  }

  bookmark(r: SyncRecord): BookmarkView {
    const tags = this.tagsOf(r.id);
    return { id: r.id, title: r.title, url: r.url ?? '', folder: this.path(r.parentId), folderId: r.parentId, ...(tags ? { tags } : {}) };
  }

  /** The tree in the shape core/search.ts walks, roots first. */
  private searchTree(): SearchNode[] {
    const node = (r: SyncRecord): SearchNode =>
      r.kind === 'folder'
        ? { id: r.id, title: r.title, children: (this.byParent.get(r.id) ?? []).map(node) }
        : { id: r.id, title: r.title, ...(r.url !== undefined ? { url: r.url } : {}) };
    return [{ id: '', title: '', children: ROOT_KEYS.map((k) => ({ id: k, title: ROOT_NAMES[k], children: (this.byParent.get(k) ?? []).map(node) })) }];
  }

  /** Words in the title, address, folder or tags; "#tag" filters by tag. */
  search(query: string, limit = 20): { total: number; results: BookmarkView[] } {
    const items = flattenBookmarks(this.searchTree(), undefined, undefined, (id) => this.tagsOf(id));
    const { hits, total } = searchBookmarks(items, query, Math.min(100, Math.max(1, limit)));
    return { total, results: hits.map((h) => this.bookmark(this.live.get(h.item.id)!)) };
  }

  folders(max = 2000): FolderView[] {
    const out: FolderView[] = [];
    const visit = (id: string) => {
      for (const c of this.byParent.get(id) ?? []) {
        if (c.kind !== 'folder' || out.length >= max) continue;
        const kids = this.byParent.get(c.id) ?? [];
        out.push({ id: c.id, path: this.path(c.id), bookmarks: kids.filter((k) => k.kind === 'bookmark').length, folders: kids.filter((k) => k.kind === 'folder').length });
        visit(c.id);
      }
    };
    for (const k of ROOT_KEYS) {
      const kids = this.byParent.get(k) ?? [];
      if (!kids.length) continue;
      out.push({ id: k, path: ROOT_NAMES[k], bookmarks: kids.filter((x) => x.kind === 'bookmark').length, folders: kids.filter((x) => x.kind === 'folder').length });
      visit(k);
    }
    return out;
  }

  /** A folder by ID, top-level key or exact path (case-insensitive). */
  resolveFolder(ref: string): string | undefined {
    const r = ref.trim();
    if (this.isFolder(r)) return r;
    const lower = r.toLocaleLowerCase();
    return this.folders().find((f) => f.path.toLocaleLowerCase() === lower)?.id;
  }

  listFolder(ref: string): { id: string; path: string; folders: FolderView[]; bookmarks: BookmarkView[] } | undefined {
    const id = this.resolveFolder(ref);
    if (!id) return undefined;
    const kids = this.byParent.get(id) ?? [];
    return {
      id,
      path: this.path(id),
      folders: kids
        .filter((k) => k.kind === 'folder')
        .map((k) => {
          const inner = this.byParent.get(k.id) ?? [];
          return { id: k.id, path: this.path(k.id), bookmarks: inner.filter((x) => x.kind === 'bookmark').length, folders: inner.filter((x) => x.kind === 'folder').length };
        }),
      bookmarks: kids.filter((k) => k.kind === 'bookmark' && isOpenable(k.url ?? '')).map((k) => this.bookmark(k)),
    };
  }

  get(id: string): BookmarkView | FolderView | undefined {
    const r = this.live.get(id);
    if (!r) return undefined;
    if (r.kind === 'bookmark') return this.bookmark(r);
    return this.listFolder(id) && { id, path: this.path(id), bookmarks: (this.byParent.get(id) ?? []).filter((x) => x.kind === 'bookmark').length, folders: (this.byParent.get(id) ?? []).filter((x) => x.kind === 'folder').length };
  }

  /**
   * Checks proposals against the library: every ID must exist and be of the
   * right kind, a folder never goes into its own subtree, top-level folders
   * are never renamed or merged. Returns the good ones and why the others
   * were refused.
   */
  checkProposals(raw: unknown[], from: string, now: number): { ok: ProposalsFile['items']; refused: string[] } {
    const ok: ProposalsFile['items'] = [];
    const refused: string[] = [];
    const within = (folderId: string, ancestor: string) => {
      for (let id = folderId, guard = 0; !isRootKey(id) && guard < 300; guard++) {
        if (id === ancestor) return true;
        const r = this.live.get(id);
        if (!r) return false;
        id = r.parentId;
      }
      return false;
    };
    raw.forEach((item, i) => {
      const p = readProposal({ ...(item as object), id: crypto.randomUUID(), at: now, from });
      const why = (msg: string) => refused.push(`#${i + 1}: ${msg}`);
      if (!p) return why('not a valid change (see the tool description for the fields).');
      const check = (q: AssistantProposal): string | undefined => {
        if (q.kind === 'move') {
          const r = this.live.get(q.recordId);
          if (!r) return `no bookmark or folder with id ${q.recordId}.`;
          if (!this.isFolder(q.toFolderId)) return `no folder with id ${q.toFolderId}.`;
          if (r.parentId === q.toFolderId) return 'it is already in that folder.';
          if (r.kind === 'folder' && (q.toFolderId === r.id || within(q.toFolderId, r.id))) return 'a folder cannot go into itself or its subfolders.';
          return undefined;
        }
        if (q.kind === 'retitle') {
          const r = this.live.get(q.recordId);
          if (!r || r.kind !== 'bookmark') return `no bookmark with id ${q.recordId}.`;
          if (r.title === q.title) return 'the title is the same.';
          return undefined;
        }
        const f = this.live.get(q.folderId);
        if (!f || f.kind !== 'folder') return `no folder with id ${q.folderId} (top-level folders cannot be changed).`;
        if (q.kind === 'rename') return f.title === q.name ? 'the name is the same.' : undefined;
        if (!this.isFolder(q.intoId)) return `no folder with id ${q.intoId}.`;
        if (within(q.intoId, q.folderId)) return 'a folder cannot be merged into its own subfolder.';
        return undefined;
      };
      const problem = check(p);
      if (problem) why(problem);
      else ok.push(p);
    });
    return { ok, refused };
  }

  aiBookmark(r: SyncRecord, pending?: PendingMap): AiBookmark {
    const tags = this.tagsOf(r.id);
    const waiting = pending?.get(r.id);
    return {
      id: r.id,
      ...describeBookmark(r.title, r.url),
      folder: this.path(r.parentId),
      ...(tags ? { tags } : {}),
      ...(waiting?.length ? { pending: [...waiting] } : {}),
    };
  }

  /**
   * Bookmarks in a folder (and, with `recursive`, its subfolders), in tree
   * order. `skip`: leave out bookmarks with a proposal of this kind waiting,
   * counted in `waiting`, so an assistant does not propose the same thing twice.
   */
  bookmarksIn(
    folderId: string,
    opts: { recursive?: boolean; limit?: number; pending?: PendingMap; skip?: string } = {},
  ): { bookmarks: AiBookmark[]; total: number; waiting: number } {
    const limit = Math.max(1, opts.limit ?? 50);
    const out: AiBookmark[] = [];
    let total = 0;
    let waiting = 0;
    const visit = (id: string, depth: number) => {
      for (const r of this.byParent.get(id) ?? []) {
        if (r.kind === 'folder') {
          if (opts.recursive && depth < 50) visit(r.id, depth + 1);
          continue;
        }
        if (!isOpenable(r.url ?? '')) continue;
        if (opts.skip && opts.pending?.get(r.id)?.includes(opts.skip)) {
          waiting++;
          continue;
        }
        total++;
        if (out.length < limit) out.push(this.aiBookmark(r, opts.pending));
      }
    };
    visit(folderId, 0);
    return { bookmarks: out, total, waiting };
  }

  /** Tags in use, most used first. */
  tagList(max = MAX_CONTEXT_TAGS): { tag: string; count: number }[] {
    const lists: string[][] = [];
    for (const [id, entry] of Object.entries(this.tags)) if (this.live.has(id) && entry.tags.length) lists.push(entry.tags);
    return tagCounts(lists).slice(0, max);
  }

  /**
   * What an assistant needs to sort the bookmarks of one folder (an "inbox"):
   * the bookmarks, the folders they can go to, and the tags in use. The same
   * information the extension's AI sorting gives its model.
   */
  sortingContext(folderRef: string, opts: { limit?: number; pending?: PendingMap } = {}): SortingContext | undefined {
    const id = this.resolveFolder(folderRef);
    if (!id) return undefined;
    const { bookmarks, total, waiting } = this.bookmarksIn(id, { limit: Math.min(MAX_CONTEXT_BOOKMARKS, opts.limit ?? 50), skip: 'move', ...(opts.pending ? { pending: opts.pending } : {}) });
    return {
      folder: { id, path: this.path(id) },
      bookmarks,
      total,
      waiting,
      folders: this.folders(MAX_CONTEXT_FOLDERS)
        .filter((f) => f.id !== id)
        .map((f) => ({ id: f.id, path: f.path })),
      tags: this.tagList(),
    };
  }

  /**
   * What an assistant needs to name the bookmarks of some folders: their
   * bookmarks (with `recursive`, those of the subfolders too, each bookmark
   * once) and the tags in use. Folders that do not exist are listed in `missing`.
   */
  namingContext(
    folderRefs: readonly string[],
    opts: { recursive?: boolean; limit?: number; pending?: PendingMap } = {},
  ): { folders: { id: string; path: string }[]; missing: string[]; bookmarks: AiBookmark[]; total: number; waiting: number; tags: { tag: string; count: number }[] } {
    const limit = Math.min(MAX_CONTEXT_BOOKMARKS, Math.max(1, opts.limit ?? 100));
    const folders: { id: string; path: string }[] = [];
    const missing: string[] = [];
    for (const ref of folderRefs) {
      const id = this.resolveFolder(ref);
      if (!id) missing.push(ref);
      else if (!folders.some((f) => f.id === id)) folders.push({ id, path: this.path(id) });
    }
    const seen = new Set<string>();
    const bookmarks: AiBookmark[] = [];
    let total = 0;
    let waiting = 0;
    for (const f of folders) {
      // Everything, to count and de-duplicate; only `limit` are returned.
      const got = this.bookmarksIn(f.id, { recursive: opts.recursive ?? false, limit: MAX_CONTEXT_BOOKMARKS * 50, skip: 'retitle', ...(opts.pending ? { pending: opts.pending } : {}) });
      waiting += got.waiting;
      for (const b of got.bookmarks) {
        if (seen.has(b.id)) continue;
        seen.add(b.id);
        total++;
        if (bookmarks.length < limit) bookmarks.push(b);
      }
    }
    return { folders, missing, bookmarks, total, waiting, tags: this.tagList() };
  }

  /** Counts for the server's instructions. */
  stats(): { bookmarks: number; folders: number } {
    let bookmarks = 0;
    let folders = 0;
    for (const r of this.live.values()) {
      if (!isLive(r)) continue;
      if (r.kind === 'bookmark') bookmarks++;
      else folders++;
    }
    return { bookmarks, folders };
  }
}

export { addProposals };
