export type Stage = 'pre' | 'materi' | 'post' | 'done';

export interface StageFacts {
  preDone: boolean; // hasil pre test tersimpan
  materiDone: boolean; // slide terakhir sudah dibuka
  postDone: boolean; // hasil post test tersimpan
}

/** Mesin tahap: NEW → PRE_DONE → MATERI_DONE → POST_DONE. Tahap tidak pernah mundur. */
export function deriveStage(f: StageFacts): Stage {
  if (!f.preDone) return 'pre';
  if (!f.materiDone) return 'materi';
  if (!f.postDone) return 'post';
  return 'done';
}

