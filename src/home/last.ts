// last.ts (HOMEBASE) — where its settings are kept, and the desk as it was
// last left (the front page's card and the way down to it show it like that).

import { checkProject, newProject, type Project } from './model';
import { LIVE } from './palettes';

export const HOME_KEY = 'homebase.v1';
export const PROJECTS_KEY = 'homebase.projects';
export const SYNTHS_KEY = 'homebase.synths';

export interface HomeLook { project: Project; light: number; lampOn: boolean }

export function lastHome(): HomeLook {
  try {
    const saved = JSON.parse(localStorage.getItem(HOME_KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      const light = typeof saved.light === 'number' && saved.light >= 0 && saved.light <= LIVE ? Math.round(saved.light) : LIVE;
      return { project: checkProject(saved.project), light, lampOn: saved.lampOn !== false };
    }
  } catch { /* nothing saved, or storage blocked */ }
  return { project: newProject(), light: LIVE, lampOn: true };
}
