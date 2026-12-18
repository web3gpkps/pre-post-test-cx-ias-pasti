-- Testing ulang: satu No Pegawai boleh mengulang pre → materi → post berkali-kali.
-- Tiap ulangan = satu "putaran" baru. Hasil lama tidak dihapus. Laporan menandai baris putaran ke-2 dst.
-- sebagai data orang yang sama. Jalankan sekali setelah 001_portal.sql (aman diulang).

alter table public.progress add column if not exists putaran integer not null default 1;

create table if not exists public.putaran (
  nip      text not null references public.progress (nip),
  no       integer not null,
  mulai_at timestamptz not null default now(),
  materi_at timestamptz,
  primary key (nip, no)
);
alter table public.putaran enable row level security;
revoke all on public.putaran from anon, authenticated;

-- Pindahkan data lama sebagai putaran 1.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'progress' and column_name = 'materi_at') then
    insert into public.putaran (nip, no, mulai_at, materi_at)
    select nip, 1, mulai_at, materi_at from public.progress
    on conflict do nothing;
  end if;
end $$;

alter table public.hasil add column if not exists putaran integer not null default 1;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.hasil'::regclass and contype = 'p' and array_length(conkey, 1) = 3) then
    alter table public.hasil drop constraint hasil_pkey;
    alter table public.hasil add primary key (nip, putaran, tahap);
  end if;
end $$;

drop view if exists public.laporan;

-- Progress JSON: materiAt dan putaran milik putaran yang sedang berjalan.
create or replace function public.portal_progress_json(p public.progress) returns jsonb
language sql stable as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'nip', p.nip, 'nama', p.nama, 'namaNorm', p.nama_norm, 'unit', p.unit, 'station', p.station,
    'kodeCabang', p.kode_cabang, 'hp', p.hp, 'mulaiAt', r.mulai_at, 'materiAt', r.materi_at,
    'putaran', p.putaran))
  from public.putaran r where r.nip = p.nip and r.no = p.putaran
$$;

create or replace function public.portal_state(p_nip text) returns jsonb
language plpgsql stable as $$
declare
  p public.progress;
  pre_row public.hasil;
  post_row public.hasil;
begin
  select * into p from public.progress where nip = p_nip;
  if not found then return null; end if;
  select * into pre_row from public.hasil where nip = p.nip and putaran = p.putaran and tahap = 'pre';
  select * into post_row from public.hasil where nip = p.nip and putaran = p.putaran and tahap = 'post';
  return jsonb_build_object(
    'progress', public.portal_progress_json(p),
    'scores', jsonb_strip_nulls(jsonb_build_object(
      'pre', pre_row.nip is not null, 'post', post_row.nip is not null,
      'skorPre', pre_row.skor, 'skorPost', post_row.skor)));
end $$;

create or replace function public.portal_create(p jsonb) returns jsonb
language plpgsql as $$
declare r public.progress;
begin
  insert into public.progress (nip, nama, nama_norm, unit, station, kode_cabang, hp)
  values (p->'identity'->>'nip', p->'identity'->>'nama', p->>'namaNorm', p->'identity'->>'unit',
          coalesce(p->'identity'->>'station', ''), coalesce(p->'identity'->>'kodeCabang', ''),
          p->'identity'->>'hp')
  on conflict (nip) do nothing;
  insert into public.putaran (nip, no) values (p->'identity'->>'nip', 1) on conflict do nothing;
  select * into r from public.progress where nip = p->'identity'->>'nip';
  return public.portal_progress_json(r);
end $$;

create or replace function public.portal_materi(p_nip text) returns jsonb
language plpgsql as $$
declare r public.progress;
begin
  select * into r from public.progress where nip = p_nip;
  if not found then return null; end if;
  update public.putaran set materi_at = now() where nip = p_nip and no = r.putaran and materi_at is null;
  return public.portal_progress_json(r);
end $$;

-- Simpan hasil untuk putaran yang sedang berjalan. Pertama menang.
create or replace function public.portal_submit(p_nip text, p_tahap text, p_jawaban jsonb, p_benar int, p_total int, p_skor numeric)
returns jsonb language plpgsql as $$
declare r public.hasil; run int;
begin
  select putaran into run from public.progress where nip = p_nip;
  insert into public.hasil (nip, putaran, tahap, jawaban, benar, total, skor)
  values (p_nip, run, p_tahap, p_jawaban, p_benar, p_total, p_skor)
  on conflict (nip, putaran, tahap) do nothing;
  select * into r from public.hasil where nip = p_nip and putaran = run and tahap = p_tahap;
  return jsonb_build_object('benar', r.benar, 'total', r.total, 'skor', r.skor);
end $$;

-- Mulai testing ulang. Hanya bila putaran berjalan sudah selesai (post tersimpan); kalau belum, tidak
-- membuat putaran baru (tahan ketuk ganda). Maksimal 10 putaran per No Pegawai.
create or replace function public.portal_ulang(p_nip text) returns jsonb
language plpgsql as $$
declare r public.progress;
begin
  select * into r from public.progress where nip = p_nip for update;
  if not found then return null; end if;
  if r.putaran < 10 and exists (
    select 1 from public.hasil where nip = p_nip and putaran = r.putaran and tahap = 'post'
  ) then
    update public.progress set putaran = putaran + 1 where nip = p_nip returning * into r;
    insert into public.putaran (nip, no) values (p_nip, r.putaran);
  end if;
  return public.portal_progress_json(r);
end $$;

revoke all on function public.portal_progress_json(public.progress), public.portal_state(text), public.portal_create(jsonb),
  public.portal_materi(text), public.portal_submit(text, text, jsonb, int, int, numeric), public.portal_ulang(text)
  from public, anon, authenticated;
grant execute on function public.portal_progress_json(public.progress), public.portal_state(text), public.portal_create(jsonb),
  public.portal_materi(text), public.portal_submit(text, text, jsonb, int, int, numeric), public.portal_ulang(text)
  to service_role;
grant select, insert, update on public.putaran to service_role;

-- Kolom lama pindah ke tabel putaran (fungsi di atas sudah tidak memakainya).
alter table public.progress drop column if exists materi_at;

-- Laporan: satu baris per putaran. `penanda` menunjukkan baris yang berasal dari orang yang sama.
create or replace view public.laporan with (security_invoker = true) as
select p.nip, p.nama, p.unit, p.station, p.kode_cabang, p.hp,
       r.no as putaran,
       case when r.no = 1 then 'Data asli'
            else 'Testing ulang ke-' || (r.no - 1) || ' (orang yang sama dengan putaran 1)' end as penanda,
       r.mulai_at, r.materi_at,
       pre.benar as benar_pre, pre.skor as skor_pre,
       post.benar as benar_post, post.skor as skor_post,
       (post.skor - pre.skor) as selisih,
       case when post.nip is not null then 'selesai'
            when r.materi_at is not null then 'post test'
            when pre.nip is not null then 'materi'
            else 'pre test' end as tahap
from public.progress p
join public.putaran r on r.nip = p.nip
left join public.hasil pre on pre.nip = p.nip and pre.putaran = r.no and pre.tahap = 'pre'
left join public.hasil post on post.nip = p.nip and post.putaran = r.no and post.tahap = 'post';
revoke all on public.laporan from anon, authenticated;
grant select on public.laporan to service_role;
