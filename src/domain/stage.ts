export type Stage = 'pre' | 'materi' | 'post' | 'done';

export interface StageFacts {
  preDone: boolean; // baris Tally pre dengan token sah
  materiDone: boolean; // slide terakhir sudah dibuka
  postDone: boolean; // baris Tally post dengan token sah
}

/** Mesin tahap: NEW → PRE_DONE → MATERI_DONE → POST_DONE. Tahap tidak pernah mundur. */
export function deriveStage(f: StageFacts): Stage {
  if (!f.preDone) return 'pre';
  if (!f.materiDone) return 'materi';
  if (!f.postDone) return 'post';
  return 'done';
}

