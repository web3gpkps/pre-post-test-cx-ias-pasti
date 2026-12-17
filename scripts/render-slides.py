"""Render PDF materi ke public/slides/001.webp ... (lebar 960 px, <=150 KB)."""
import sys, io, pathlib
import fitz
from PIL import Image

src, out = sys.argv[1], pathlib.Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
doc = fitz.open(src)
for i, page in enumerate(doc, 1):
    pix = page.get_pixmap(matrix=fitz.Matrix(960 / page.rect.width, 960 / page.rect.width))
    img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    q = 82
    while True:
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=q, method=6)
        if buf.tell() <= 150_000 or q <= 40:
            break
        q -= 6
    (out / f"{i:03d}.webp").write_bytes(buf.getvalue())
    print(i, buf.tell() // 1024, "KB q", q)
print("total", len(doc))
