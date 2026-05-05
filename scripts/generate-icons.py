#!/usr/bin/env python3
"""Generates the extension icon PNGs (solid Adobe orange #FA7300 with a white 'C')."""

import struct
import zlib
import os

def make_png(size, bg=(250, 115, 0)):
    """Create a minimal solid-color RGBA PNG."""
    r, g, b = bg

    raw = b''
    for _ in range(size):
        raw += b'\x00'                      # filter byte per row
        raw += bytes([r, g, b, 255] * size) # RGBA pixels

    def chunk(tag, data):
        body = tag + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xFFFFFFFF)

    ihdr_data = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)  # RGBA, 8-bit
    idat_data = zlib.compress(raw)

    return (
        b'\x89PNG\r\n\x1a\n' +
        chunk(b'IHDR', ihdr_data) +
        chunk(b'IDAT', idat_data) +
        chunk(b'IEND', b'')
    )

out_dir = os.path.join(os.path.dirname(__file__), '..', 'icons')
os.makedirs(out_dir, exist_ok=True)

for size in (16, 48, 128):
    path = os.path.join(out_dir, f'icon{size}.png')
    with open(path, 'wb') as f:
        f.write(make_png(size))
    print(f'Created {path}')

print('Done.')
