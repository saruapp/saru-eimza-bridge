#!/usr/bin/env python3
"""Saru E-İmza Köprüsü için basit PNG ikonları üretir (harici bağımlılık yok)."""
import math
import struct
import zlib
from pathlib import Path

BRAND = (11, 127, 127)
WHITE = (255, 255, 255)


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def png(size: int, path: Path) -> None:
    cx = cy = (size - 1) / 2
    radius = size * 0.46
    # check-mark segments (normalized)
    segs = [((0.27, 0.52), (0.44, 0.69)), ((0.44, 0.69), (0.74, 0.34))]
    thickness = size * 0.075
    rows = []
    for y in range(size):
        row = bytearray([0])  # filter type 0
        for x in range(size):
            px, py = x + 0.5, y + 0.5
            d = math.hypot(px - cx, py - cy)
            if d > radius:
                row += bytes((0, 0, 0, 0))
                continue
            white = False
            nx, ny = px / size, py / size
            for (ax, ay), (bx, by) in segs:
                vx, vy = bx - ax, by - ay
                wx, wy = nx - ax, ny - ay
                t = max(0.0, min(1.0, (wx * vx + wy * vy) / (vx * vx + vy * vy)))
                dist = math.hypot(nx - (ax + t * vx), ny - (ay + t * vy)) * size
                if dist <= thickness:
                    white = True
                    break
            r, g, b = WHITE if white else BRAND
            row += bytes((r, g, b, 255))
        rows.append(bytes(row))
    raw = b"".join(rows)
    data = b"\x89PNG\r\n\x1a\n"
    data += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(raw, 9))
    data += chunk(b"IEND", b"")
    path.write_bytes(data)


out = Path(__file__).resolve().parent.parent / "assets"
out.mkdir(parents=True, exist_ok=True)
png(256, out / "icon.png")
png(32, out / "tray.png")
print("icons written:", out)
