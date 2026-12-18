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
