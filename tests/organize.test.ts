import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ChatMessage } from '../src/core/ai-sort';
import { isBookmarkLanguage, languageLabel, nameLanguageRule, namingLanguage } from '../src/core/bookmark-language';
import {
  buildAssignPrompt,
  buildPlanPrompt,
  organizeBookmarks,
  parseAssignReply,
  parsePlanReply,
  planPaths,
  spread,
  type OrganizeSource,
} from '../src/core/organize';
import { FakeBookmarks } from './fakes';

const b = new FakeBookmarks('chromium');
let answer: (messages: ChatMessage[]) => string = () => '{}';
const asked: ChatMessage[][] = [];

vi.mock('../src/services/sync-service', async (load) => ({
  ...(await load<typeof import('../src/services/sync-service')>()),
  localBookmarks: () => b,
  isApplying: () => false,
  exclusive: (f: () => unknown) => f(),
  runSync: async () => undefined,
}));
vi.mock('../src/services/ai-client', () => ({
  assertPermission: async () => undefined,
  aiRunner: async () => ({
    provider: 'custom',
    model: 'm',
    canResearch: false,
    budgeted: false,
    language: 'en',
    nameLanguage: 'tr',
    parallel: 1,
    complete: async (messages: ChatMessage[]) => {
      asked.push(messages);
      return { text: answer(messages) };
    },
  }),
}));

const { startOrganize, editOrganizeFolder, editOrganizeItem, applyOrganize, discardOrganize } = await import('../src/services/organize-service');
const { aiOrganizeItem, sortLogItem } = await import('../src/shared/state');
const { undoTidy } = await import('../src/sync/tidy');

const source = (ref: string, localId: string, path: string, fixed = false): OrganizeSource => ({
  ref,
  localId,
  title: path.split(' / ').at(-1)!,
  path,
  bookmarks: 1,
  samples: [],
  fixed,
});

describe('bookmark language', () => {
  it('follows the panel, keeps each name, or uses the chosen language', () => {
    expect(namingLanguage('ui', 'de')).toBe('de');
    expect(namingLanguage('keep', 'de')).toBeUndefined();
    expect(namingLanguage('tr', 'en-US')).toBe('tr');
    expect(isBookmarkLanguage('ja')).toBe(true);
    expect(isBookmarkLanguage('xx')).toBe(false);
    expect(languageLabel('tr')).toBe('Türkçe (tr)');
    expect(nameLanguageRule(undefined, 'folder names')).toContain('Keep the language');
    expect(nameLanguageRule('de', 'folder names')).toContain('Deutsch (de)');
  });
});

describe('organize plan', () => {
  const folders = [
    source('f1', 'bar', 'Bookmarks bar', true),
    source('f2', 'other', 'Other bookmarks', true),
    source('f3', 'misc', 'Bookmarks bar / Misc'),
    source('f4', 'food', 'Bookmarks bar / Food'),
    source('f5', 'inner', 'Bookmarks bar / Food / Inner'),
  ];

  it('keeps folders whose parent is a root or an earlier folder, whatever order they come in', () => {
    const plan = parsePlanReply(
      JSON.stringify({
        folders: [
          { id: 'n2', name: 'Web', parent: 'n1' },
          { id: 'n1', name: 'Geliştirme', parent: 'f1', reason: 'Kod' },
          { id: 'n3', name: 'Yemek', parent: 'f1', reuse: 'f4' },
          // A cycle, an unknown parent, a reused root and a duplicate name are dropped.
          { id: 'n4', name: 'Loop A', parent: 'n5' },
          { id: 'n5', name: 'Loop B', parent: 'n4' },
          { id: 'n6', name: 'Lost', parent: 'n99' },
          { id: 'n7', name: 'Root', parent: 'f2', reuse: 'f1' },
          { id: 'n8', name: 'web', parent: 'n1' },
          { id: 'x1', name: 'Bad id', parent: 'f1' },
        ],
      }),
      folders,
    );
    expect(plan.map((f) => [f.ref, f.name, f.parentRef, f.reuse?.localId])).toEqual([
      ['n1', 'Geliştirme', 'f1', undefined],
      ['n2', 'Web', 'n1', undefined],
      ['n3', 'Yemek', 'f1', 'food'],
      ['n7', 'Root', 'f2', undefined],
    ]);
    expect(planPaths(plan, folders).get('n2')).toBe('Bookmarks bar / Geliştirme / Web');
  });

  it('never reuses a folder twice or moves one into its own subfolder, and limits the depth', () => {
    const plan = parsePlanReply(
      JSON.stringify({
        folders: [
          { id: 'n1', name: 'Inner', parent: 'f1', reuse: 'f5' },
          { id: 'n2', name: 'Food', parent: 'n1', reuse: 'f4' },
          { id: 'n3', name: 'Again', parent: 'f2', reuse: 'f5' },
          { id: 'n4', name: 'L2', parent: 'n2' },
          { id: 'n5', name: 'L3', parent: 'n4' },
        ],
      }),
      folders,
    );
    expect(plan.find((f) => f.ref === 'n1')?.reuse?.localId).toBe('inner');
    // Food holds Inner, which is now its parent: Food is made afresh instead.
    expect(plan.find((f) => f.ref === 'n2')?.reuse).toBeUndefined();
    expect(plan.find((f) => f.ref === 'n3')?.reuse).toBeUndefined();
    expect(plan.map((f) => f.ref)).not.toContain('n5');
  });

  it('asks for names in the bookmark language and reasons in the panel language', () => {
    const [system] = buildPlanPrompt({ folders, samples: [], total: 0, language: 'en', nameLanguage: 'tr' });
    expect(system!.content).toContain('Türkçe (tr)');
    expect(system!.content).toContain('"reason" in the language "en"');
    expect(system!.content).toContain('[fixed]');
  });

  it('spreads the samples over the whole library', () => {
    expect(spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5)).toEqual([1, 3, 5, 7, 9]);
  });
});

describe('organize filing', () => {
  const items = organizeBookmarks([
    { id: 'a', title: 'react', url: 'https://react.dev/learn?x=1', folderPath: 'Bar / Misc' },
    { id: 'c', title: 'Soup', url: 'https://food.example/soup', folderPath: 'Bar / Food' },
  ]);

  it('takes known folders and titles, and keeps a bookmark in place on null or an unknown folder', () => {
    expect(items[0]).toMatchObject({ ref: 'b1', address: 'react.dev/learn', now: 'Bar / Misc' });
    const got = parseAssignReply(
      JSON.stringify({ items: [{ ref: 'b1', folder: 'N2', title: 'React belgeleri' }, { ref: 'b2', folder: 'n9', title: 'x' }, { ref: 'b1', folder: 'n1' }] }),
      items,
      ['n1', 'n2'],
      true,
    );
    expect(got).toEqual([
      { item: items[0], folderRef: 'n2', title: 'React belgeleri' },
      { item: items[1], folderRef: null },
    ]);
  });

  it('leaves titles alone when renaming is off', () => {
    const got = parseAssignReply('{"items":[{"ref":"b1","folder":"n1","title":"New"}]}', items, ['n1'], false);
    expect(got[0]).toEqual({ item: items[0], folderRef: 'n1' });
    const [system] = buildAssignPrompt({ items, folders: [{ ref: 'n1', path: 'Bar / Dev' }], retitle: false });
    expect(system!.content).toContain('Do not change titles');
  });
});

/** The ref the prompt gives a folder path, e.g. "f3". */
const refOf = (messages: ChatMessage[], path: string) =>
  messages[1]!.content
    .split('\n')
    .find((l) => l.includes(`: ${path} (`) || l.includes(`: ${path} [fixed]`))
    ?.split(':')[0];

const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 100 && !(await check()); i++) await new Promise((r) => setTimeout(r, 10));
};

describe('organize run', () => {
  beforeEach(async () => {
    fakeBrowser.i18n.getMessage = ((key: string) => key) as typeof fakeBrowser.i18n.getMessage;
    asked.length = 0;
    await discardOrganize();
  });

  it('plans, takes the user’s edits, applies with logs, removes emptied folders, and undoes a new folder', async () => {
    const misc = await b.add('1', 'Misc');
    const food = await b.add('1', 'Food');
    const react = await b.add(misc, 'react', 'https://react.dev/');
    const mdn = await b.add(misc, 'MDN', 'https://developer.mozilla.org/');
    const pasta = await b.add(misc, 'Pasta', 'https://food.example/pasta');
    const soup = await b.add(food, 'Soup', 'https://food.example/soup');
    const flight = await b.add('2', 'Flights', 'https://flights.example/');

    answer = (m) => {
      if (m[0]!.content.includes('Design the target folder tree')) {
        return JSON.stringify({
          folders: [
            { id: 'n1', name: 'Geliştirme', parent: refOf(m, 'Bookmarks bar') },
            { id: 'n2', name: 'Web', parent: 'n1' },
            { id: 'n3', name: 'Yemek tarifleri', parent: refOf(m, 'Bookmarks bar'), reuse: refOf(m, 'Bookmarks bar / Food') },
          ],
        });
      }
      const ref = (title: string) => m[1]!.content.split('\n').find((l) => l.includes(`"title":"${title}"`))!.split(':')[0];
      return JSON.stringify({
        items: [
          { ref: ref('react'), folder: 'n2', title: 'React belgeleri' },
          { ref: ref('MDN'), folder: 'n2', title: 'MDN' },
          { ref: ref('Pasta'), folder: 'n3', title: 'Pasta' },
          { ref: ref('Soup'), folder: 'n3', title: 'Soup' },
          { ref: ref('Flights'), folder: null, title: 'Flights' },
        ],
      });
    };

    await startOrganize({ scopeId: '', retitle: true });
    await until(async () => (await aiOrganizeItem.getValue())?.state === 'ready');
    const job = (await aiOrganizeItem.getValue())!;
    expect(job.stopped).toBeUndefined();
    expect(job.nameLanguage).toBe('tr');
    expect(job.folders.map((f) => f.name)).toEqual(['Geliştirme', 'Web', 'Yemek tarifleri']);
    // Soup is already in Food (reused) with the same title, Flights stays: neither is listed.
    expect(job.items.map((i) => i.bookmarkId).sort()).toEqual([react, mdn, pasta].sort());
    expect(job.items.find((i) => i.bookmarkId === react)?.newTitle).toBe('React belgeleri');
    expect(asked[1]![0]!.content).toContain('Türkçe (tr)');

    // The user renames a folder, sends MDN elsewhere and keeps its title, and changes a title.
    expect(await editOrganizeFolder('n1', 'Kodlama')).toBe('Kodlama');
    await expect(editOrganizeFolder('n3', 'kodlama')).rejects.toThrow('organizeNameTaken');
    const mdnItem = job.items.find((i) => i.bookmarkId === mdn)!;
    await editOrganizeItem(mdnItem.id, { folderRef: 'n1' });
    const pastaItem = job.items.find((i) => i.bookmarkId === pasta)!;
    await editOrganizeItem(pastaItem.id, { title: 'Makarna tarifi' });

    const edited = (await aiOrganizeItem.getValue())!;
    const result = await applyOrganize({ itemIds: edited.items.map((i) => i.id), folderRefs: edited.folders.map((f) => f.ref), removeEmpty: true });
    expect(result).toMatchObject({ created: 2, renamed: 1, moved: 3, retitled: 2, removed: 1, failed: 0, backedUp: false });

    const bar = await b.getChildren('1');
    expect(bar.map((n) => n.title)).toEqual(['Yemek tarifleri', 'Kodlama']);
    const kodlama = bar.find((n) => n.title === 'Kodlama')!;
    const web = (await b.getChildren(kodlama.id)).find((n) => n.title === 'Web')!;
    expect((await b.getChildren(web.id)).map((n) => n.title)).toEqual(['React belgeleri']);
    expect((await b.getChildren(kodlama.id)).map((n) => n.title)).toEqual(['Web', 'MDN']);
    expect((await b.getChildren(food)).map((n) => n.title)).toEqual(['Soup', 'Makarna tarifi']);
    expect((await b.getChildren('2')).map((n) => n.id)).toEqual([flight]);
    expect(soup).toBeTruthy();

    const log = (await sortLogItem.getValue()) ?? [];
    const actions = log.map((e) => e.tidy?.action).sort();
    expect(actions).toEqual(['create', 'create', 'move', 'move', 'move', 'remove', 'rename', 'retitle', 'retitle'].sort());
    expect((await aiOrganizeItem.getValue())?.state).toBe('done');

    // Undo of a new folder: refused while something is in it, done once it is empty.
    const createdWeb = log.find((e) => e.tidy?.action === 'create' && e.title === 'Web')!;
    await expect(undoTidy(b, createdWeb)).rejects.toThrow('moved');
    await b.move((await b.getChildren(web.id))[0]!.id, { parentId: '2' });
    await undoTidy(b, createdWeb);
    expect((await b.getChildren(kodlama.id)).map((n) => n.title)).toEqual(['MDN']);
  });

  it('skips bookmarks bound for a new folder the user unticked', async () => {
    const box = await b.add('2', 'Box');
    const item = await b.add(box, 'Tool', 'https://tool.example/');
    answer = (m) =>
      m[0]!.content.includes('Design the target folder tree')
        ? JSON.stringify({ folders: [{ id: 'n1', name: 'Tools', parent: refOf(m, 'Box') ?? 'f1' }] })
        : JSON.stringify({ items: [{ ref: 'b1', folder: 'n1', title: 'Tool' }] });
    await startOrganize({ scopeId: box, retitle: false });
    await until(async () => (await aiOrganizeItem.getValue())?.state === 'ready');
    const job = (await aiOrganizeItem.getValue())!;
    expect(job.items).toHaveLength(1);
    const result = await applyOrganize({ itemIds: [job.items[0]!.id], folderRefs: [], removeEmpty: true });
    expect(result).toMatchObject({ created: 0, moved: 0, failed: 1 });
    expect((await b.getChildren(box)).map((n) => n.id)).toEqual([item]);
  });
});
