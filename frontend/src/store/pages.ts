import { create } from 'zustand';
import type { CollectionPage } from '../types';

/** Unsaved edits of a document, kept in memory so switching tabs doesn't lose them. */
export interface PageDraft {
  name: string;
  content: string;
  /** Version the edit started from; sent with the save for conflict detection. */
  baseVersion: number;
}

export const pageDraftFrom = (p: CollectionPage): PageDraft => ({ name: p.name, content: p.content, baseVersion: p.version });

export const pageDraftChanged = (d: PageDraft, p: CollectionPage) => d.name !== p.name || d.content !== p.content;

interface PageStore {
  drafts: Record<string, PageDraft>;
  setDraft: (id: string, d: PageDraft) => void;
  clearDraft: (id: string) => void;
}

export const usePageStore = create<PageStore>((set) => ({
  drafts: {},
  setDraft: (id, d) => set((s) => ({ drafts: { ...s.drafts, [id]: d } })),
  clearDraft: (id) =>
    set((s) => {
      const drafts = { ...s.drafts };
      delete drafts[id];
      return { drafts };
    }),
}));
