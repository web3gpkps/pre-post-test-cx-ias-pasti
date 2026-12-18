/**
 * Penyimpanan di perangkat peserta (localStorage), agar isian tidak hilang saat tab tertutup
 * atau tautan dibuka lagi, seperti Google Form. Isinya data pribadi: hapus lewat "Keluar".
 */
const DRAFT = 'pt.identity.draft.v1';
const RESUME = 'pt.resume.v1';

export interface Draft {
  nip: string;
  nama: string;
  unit: string;
  station: string;
  kodeCabang: string;
  hp: string;
}
export interface Resume {
  nip: string;
  nama?: string;
}

function read<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* penyimpanan penuh atau diblokir: abaikan, alur tetap jalan */
  }
}
function remove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* abaikan */
  }
}

export const loadDraft = () => read<Draft>(DRAFT);
export const saveDraft = (d: Draft) => write(DRAFT, d);
export const clearDraft = () => remove(DRAFT);
export const loadResume = () => read<Resume>(RESUME);
export const saveResume = (r: Resume) => write(RESUME, r);
export const clearResume = () => remove(RESUME);

/** Jawaban tes yang sedang diisi, disimpan per No Pegawai dan tahap agar tidak hilang saat tab tertutup. */
export interface QuizDraft {
  answers: (number | null)[];
  i: number;
}
const quizKey = (nip: string, stage: string) => `pt.quiz.${stage}.${nip}.v1`;
export const loadQuizDraft = (nip: string, stage: string) => read<QuizDraft>(quizKey(nip, stage));
export const saveQuizDraft = (nip: string, stage: string, d: QuizDraft) => write(quizKey(nip, stage), d);
export const clearQuizDraft = (nip: string, stage: string) => remove(quizKey(nip, stage));
/** Hapus semua draf tes di perangkat ini (saat Keluar). */
export function clearAllQuizDrafts() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('pt.quiz.')) localStorage.removeItem(k);
  } catch {
    /* abaikan */
  }
}
