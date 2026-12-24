import { create } from 'zustand';

/** Whether the v1 → v2 upgrade animation is showing (the account menu can replay it). */
export const useV2Intro = create<{ open: boolean; show: () => void; hide: () => void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));
