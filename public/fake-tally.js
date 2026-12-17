const q = new URLSearchParams(location.search);
const stage = q.get('stage') === 'post' ? 'post' : 'pre';
document.getElementById('judul').textContent = stage === 'pre' ? 'Pre Test (simulasi)' : 'Post Test (simulasi)';
document.getElementById('nama').textContent = q.get('nama') || '';
const dl = document.getElementById('data');
for (const [k, label] of [['nip', 'No Pegawai'], ['unit', 'Unit'], ['station', 'Station'], ['hp', 'No HP']]) {
  if (!q.get(k)) continue;
  const dt = document.createElement('dt'); dt.textContent = label;
  const dd = document.createElement('dd'); dd.textContent = q.get(k);
  dl.append(dt, dd);
}
const btn = document.getElementById('kirim');
btn.addEventListener('click', async () => {
  btn.disabled = true;
  // Meniru Tally yang menulis baris ke Sheet (hanya mode lokal). Skor di sini ANGKA ACAK, hanya simulasi.
  await fetch('/api/dev/tally-submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage, nip: q.get('nip'), token: q.get('token'), skor: (stage === 'pre' ? 55 : 80) + Math.floor(Math.random() * 20) }),
  });
  document.getElementById('msg').textContent = 'Terkirim.';
  // Format sama dengan Tally: string JSON dikirim ke window induk.
  parent.postMessage(JSON.stringify({ event: 'Tally.FormSubmitted', payload: {} }), '*');
});
