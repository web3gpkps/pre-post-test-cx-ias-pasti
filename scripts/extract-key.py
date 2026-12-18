"""Ekstrak soal, opsi, dan kunci jawaban dari payload Tally publik.

Pemakaian: python -I scripts/extract-key.py <html-tally> <keluaran.json>
Hasil: [{no, q, options:[...], correct:index}]. Kunci hanya dipakai di server.
Soal dikenali dari CONDITIONAL_LOGIC berperbandingan IS pada pertanyaan pilihan ganda.
"""
import json
import re
import sys
from collections import defaultdict

html = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
blocks = json.loads(m.group(1))["props"]["pageProps"]["blocks"]

opts = defaultdict(list)
first_pos = {}
for i, b in enumerate(blocks):
    if b["type"] == "MULTIPLE_CHOICE_OPTION":
        g = b["groupUuid"]
        opts[g].append(b)
        first_pos.setdefault(g, i)

key = {}  # group uuid -> (title, correct option uuid)
for b in blocks:
    if b["type"] != "CONDITIONAL_LOGIC":
        continue
    p = b["payload"]
    for c in p["conditionals"]:
        cp = c["payload"]
        f = cp["field"]
        if f.get("questionType") == "MULTIPLE_CHOICE" and cp["comparison"] == "IS":
            g = f["blockGroupUuid"]
            if g in key and key[g][1] != cp["value"]:
                raise SystemExit(f"kunci ganda untuk {f['title']}")
            key[g] = (f["title"], cp["value"])

out = []
for g in sorted(key, key=lambda x: first_pos[x]):
    title, correct = key[g]
    os_ = sorted(opts[g], key=lambda o: o["payload"]["index"])
    texts = [o["payload"]["text"] for o in os_]
    idx = [o["uuid"] for o in os_].index(correct)
    out.append({"no": len(out) + 1, "q": title, "options": texts, "correct": idx})

if len(out) != 15:
    raise SystemExit(f"harus 15 soal, ditemukan {len(out)}")
json.dump(out, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("ok", len(out), "soal")
