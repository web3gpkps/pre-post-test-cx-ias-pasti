-- Portal Pre Test, Materi, Post Test CX IAS PASTI.
-- Jalankan sekali di Supabase: SQL Editor > New query > tempel > Run.
-- Hanya server (kunci secret / service_role) yang boleh mengakses. Tidak ada kebijakan untuk anon.
-- Soal dan kunci jawaban TIDAK ada di repo: isi tabel `soal` lewat berkas lokal .data/seed-soal.sql.

create table if not exists public.progress (
  nip         text primary key,
  nama        text not null,
  nama_norm   text not null,
  unit        text not null,
  station     text not null default '',
  kode_cabang text not null default '',
  hp          text not null,
  mulai_at    timestamptz not null default now(),
  materi_at   timestamptz
);

-- Soal pre dan post sama persis. `kunci` = indeks opsi benar (mulai 0), hanya dibaca server.
create table if not exists public.soal (
  no     integer primary key,
  teks   text not null,
  opsi   jsonb not null,
  kunci  integer not null
);

-- Satu hasil per peserta per tahap. Kunci utama menjamin pre dan post selalu cocok per No Pegawai.
create table if not exists public.hasil (
  nip        text not null references public.progress (nip),
  tahap      text not null check (tahap in ('pre', 'post')),
  jawaban    jsonb not null,
  benar      integer not null,
  total      integer not null,
  skor       numeric not null,
  dikirim_at timestamptz not null default now(),
  primary key (nip, tahap)
);

alter table public.progress enable row level security;
alter table public.soal enable row level security;
alter table public.hasil enable row level security;
revoke all on public.progress, public.soal, public.hasil from anon, authenticated;

-- JSON Progress dengan nama kunci yang dipakai server.
create or replace function public.portal_progress_json(p public.progress) returns jsonb
language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'nip', p.nip, 'nama', p.nama, 'namaNorm', p.nama_norm, 'unit', p.unit, 'station', p.station,
    'kodeCabang', p.kode_cabang, 'hp', p.hp, 'mulaiAt', p.mulai_at, 'materiAt', p.materi_at))
$$;

-- Progress + skor dalam satu panggilan.
create or replace function public.portal_state(p_nip text) returns jsonb
language plpgsql stable as $$
declare
  p public.progress;
  pre_row public.hasil;
  post_row public.hasil;
begin
  select * into p from public.progress where nip = p_nip;
  if not found then return null; end if;
  select * into pre_row from public.hasil where nip = p.nip and tahap = 'pre';
  select * into post_row from public.hasil where nip = p.nip and tahap = 'post';
  return jsonb_build_object(
    'progress', public.portal_progress_json(p),
    'scores', jsonb_strip_nulls(jsonb_build_object(
      'pre', pre_row.nip is not null, 'post', post_row.nip is not null,
      'skorPre', pre_row.skor, 'skorPost', post_row.skor)));
end $$;

-- Pertama menang: tidak menimpa identitas yang sudah ada.
create or replace function public.portal_create(p jsonb) returns jsonb
language plpgsql as $$
declare r public.progress;
begin
  insert into public.progress (nip, nama, nama_norm, unit, station, kode_cabang, hp)
  values (p->'identity'->>'nip', p->'identity'->>'nama', p->>'namaNorm', p->'identity'->>'unit',
          coalesce(p->'identity'->>'station', ''), coalesce(p->'identity'->>'kodeCabang', ''),
          p->'identity'->>'hp')
  on conflict (nip) do nothing;
  select * into r from public.progress where nip = p->'identity'->>'nip';
  return public.portal_progress_json(r);
end $$;

create or replace function public.portal_materi(p_nip text) returns jsonb
language plpgsql as $$
declare r public.progress;
begin
  update public.progress set materi_at = now() where nip = p_nip and materi_at is null;
  select * into r from public.progress where nip = p_nip;
  if not found then return null; end if;
  return public.portal_progress_json(r);
end $$;

-- No Pegawai berkerabat: yang pendek (min. 6 digit) adalah ekor dari yang panjang.
create or replace function public.portal_related(p_nip text) returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(public.portal_progress_json(p)), '[]'::jsonb)
  from public.progress p
  where p.nip <> p_nip and (
    (char_length(p.nip) < char_length(p_nip) and char_length(p.nip) >= 6 and right(p_nip, char_length(p.nip)) = p.nip)
    or
    (char_length(p_nip) < char_length(p.nip) and char_length(p_nip) >= 6 and right(p.nip, char_length(p_nip)) = p_nip)
  )
$$;

-- Soal beserta kunci, urut nomor. Hanya server yang memanggil; kunci tidak pernah dikirim ke peserta.
create or replace function public.portal_soal() returns jsonb
language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('no', no, 'q', teks, 'options', opsi, 'correct', kunci) order by no), '[]'::jsonb)
  from public.soal
$$;

-- Simpan hasil. Pertama menang: kirim ulang tidak menimpa. Mengembalikan hasil yang tersimpan.
create or replace function public.portal_submit(p_nip text, p_tahap text, p_jawaban jsonb, p_benar int, p_total int, p_skor numeric)
returns jsonb language plpgsql as $$
declare r public.hasil;
begin
  insert into public.hasil (nip, tahap, jawaban, benar, total, skor)
  values (p_nip, p_tahap, p_jawaban, p_benar, p_total, p_skor)
  on conflict (nip, tahap) do nothing;
  select * into r from public.hasil where nip = p_nip and tahap = p_tahap;
  return jsonb_build_object('benar', r.benar, 'total', r.total, 'skor', r.skor);
end $$;

revoke all on function public.portal_progress_json(public.progress), public.portal_state(text), public.portal_create(jsonb),
  public.portal_materi(text), public.portal_related(text), public.portal_soal(),
  public.portal_submit(text, text, jsonb, int, int, numeric) from public, anon, authenticated;
grant execute on function public.portal_progress_json(public.progress), public.portal_state(text), public.portal_create(jsonb),
  public.portal_materi(text), public.portal_related(text), public.portal_soal(),
  public.portal_submit(text, text, jsonb, int, int, numeric) to service_role;
grant select, insert, update on public.progress, public.hasil to service_role;
grant select on public.soal to service_role;

-- Laporan untuk admin (Table Editor / ekspor CSV): skor pre, post, selisih, dan tahap.
create or replace view public.laporan with (security_invoker = true) as
select p.nip, p.nama, p.unit, p.station, p.kode_cabang, p.hp, p.mulai_at, p.materi_at,
       pre.benar as benar_pre, pre.skor as skor_pre,
       post.benar as benar_post, post.skor as skor_post,
       (post.skor - pre.skor) as selisih,
       case when post.nip is not null then 'selesai'
            when p.materi_at is not null then 'post test'
            when pre.nip is not null then 'materi'
            else 'pre test' end as tahap
from public.progress p
left join public.hasil pre on pre.nip = p.nip and pre.tahap = 'pre'
left join public.hasil post on post.nip = p.nip and post.tahap = 'post';
revoke all on public.laporan from anon, authenticated;
grant select on public.laporan to service_role;
