import { create } from 'zustand';

/** Phone-only UI state shared between the bottom navigation and the tab switcher. */
export const useMobileUi = create<{ tabsOpen: boolean; setTabsOpen: (v: boolean) => void }>((set) => ({
  tabsOpen: false,
  setTabsOpen: (tabsOpen) => set({ tabsOpen }),
}));
