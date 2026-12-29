"""Generate the extension PNG icons with Python's standard library only."""
from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "icons"
OUT.mkdir(exist_ok=True)


def blend(base, overlay, alpha):
    return tuple(round(base[i] * (1 - alpha) + overlay[i] * alpha) for i in range(3))


def make_icon(size):
    scale = 4
    n = size * scale
    white = (255, 255, 255)
    green = (25, 113, 73)
    dark = (18, 91, 58)
    mint = (181, 239, 205)
    pixels = [[(0, 0, 0, 0) for _ in range(n)] for _ in range(n)]

    def set_pixel(x, y, color, alpha=1):
        if 0 <= x < n and 0 <= y < n:
            old = pixels[y][x]
            merged = blend(old[:3], color, alpha)
            pixels[y][x] = (*merged, max(old[3], round(255 * alpha)))

    def rounded_rect(x0, y0, x1, y1, radius, color):
        for y in range(max(0, y0), min(n, y1)):
            for x in range(max(0, x0), min(n, x1)):
                cx = max(x0 + radius - x, 0, x - (x1 - radius - 1))
                cy = max(y0 + radius - y, 0, y - (y1 - radius - 1))
                if cx * cx + cy * cy <= radius * radius:
                    set_pixel(x, y, color)

    def rect(x0, y0, x1, y1, color):
        for y in range(max(0, y0), min(n, y1)):
            for x in range(max(0, x0), min(n, x1)):
                set_pixel(x, y, color)

    rounded_rect(0, 0, n, n, round(n * .23), green)
    # Spreadsheet outline and grid.
    left, top, right, bottom = [round(n * v) for v in (.20, .18, .80, .68)]
    stroke = max(2, round(n * .055))
    rect(left, top, right, top + stroke, white)
    rect(left, bottom - stroke, right, bottom, white)
    rect(left, top, left + stroke, bottom, white)
    rect(right - stroke, top, right, bottom, white)
    rect(left, top + round(n * .15), right, top + round(n * .15) + stroke, white)
    rect(left + round(n * .29), top, left + round(n * .29) + stroke, bottom, white)
    # Download arrow in a contrasting circular badge.
    cx, cy, radius = round(n * .68), round(n * .70), round(n * .245)
    for y in range(cy - radius, cy + radius):
        for x in range(cx - radius, cx + radius):
            if (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2:
                set_pixel(x, y, dark)
    rect(round(n * .62), round(n * .55), round(n * .74), round(n * .73), mint)
    for row in range(round(n * .13)):
        width = round(n * .25) - row * 2
        y = round(n * .69) + row
        rect(round(n * .68) - width // 2, y, round(n * .68) + width // 2, y + 1, mint)
    rect(round(n * .51), round(n * .84), round(n * .85), round(n * .90), mint)

    # Box-filter supersampling.
    output = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            samples = [pixels[y * scale + dy][x * scale + dx] for dy in range(scale) for dx in range(scale)]
            for channel in range(4):
                row.append(round(sum(sample[channel] for sample in samples) / len(samples)))
        output.append(bytes(row))
    return b"".join(output)


def png(size):
    raw = make_icon(size)
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9))
            + chunk(b"IEND", b""))


for icon_size in (16, 32, 48, 128):
    path = OUT / f"icon-{icon_size}.png"
    path.write_bytes(png(icon_size))
    print(path.relative_to(ROOT))
