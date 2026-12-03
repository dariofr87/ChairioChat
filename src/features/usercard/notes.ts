// Private notes about users (by login), saved on this computer. Shown on the user card and as a ✎ next to their name.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type Notes = { notes: Record<string, string>; setNote: (login: string, text: string) => void };

export const useNotes = create<Notes>()(
  persist(
    (set) => ({
      notes: {},
      setNote: (login, text) =>
        set((s) => {
          const notes = { ...s.notes };
          if (text.trim()) notes[login] = text;
          else delete notes[login];
          return { notes };
        }),
    }),
    { name: 'notes' },
  ),
);
