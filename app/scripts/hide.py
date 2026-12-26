# python3 hide.py IMAGE.iso NAME: marks a file in the top folder as hidden, the way ISO 9660 does it, so the Finder leaves it out.
import struct, sys
name = sys.argv[2].encode()
with open(sys.argv[1], "r+b") as f:
    f.seek(16 * 2048 + 156); root = f.read(34); at, size = struct.unpack("<I", root[2:6])[0] * 2048, struct.unpack("<I", root[10:14])[0]; f.seek(at); d = f.read(size); i = n = 0
    while i < size:
        l = d[i]
        if not l: i = (i // 2048 + 1) * 2048; continue
        if b"NM" + bytes([5 + len(name), 1, 0]) + name in d[i:i + l]: f.seek(at + i + 25); f.write(bytes([d[i + 25] | 1])); n += 1
        i += l
sys.exit(0 if n == 1 else name.decode() + " is not in the image")
