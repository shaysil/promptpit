import sys, struct
from PIL import Image, ImageDraw
out = sys.argv[1]
def pic(w, h, shade):
    im = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    for y in range(h):
        d.line([(0, y), (w, y)], fill=(40 + shade, 80 + (y * 150 // h), 200 - (y * 120 // h)))
    d.rectangle([0, 0, w // 4, h // 4], fill=(230, 40, 40))  # red mark at the stored top-left corner
    return im
# JPEG: stored 600x400 (landscape), EXIF Orientation 6, GPS position, XMP packet.
im = pic(600, 400, 0)
exif = Image.Exif()
exif[274] = 6
exif[271] = 'FixtureCam'
gps = {1: 'N', 2: (32.0, 4.0, 0.0), 3: 'E', 4: (34.0, 46.0, 0.0)}
exif[0x8825] = gps
xmp = b'<?xpacket begin="\xef\xbb\xbf" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>fixture</dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
im.save(out + '/rotated-gps.jpg', 'JPEG', quality=80, exif=exif, xmp=xmp)
# GIFs
a = pic(64, 48, 0).convert('P', palette=Image.ADAPTIVE)
b = pic(64, 48, 60).convert('P', palette=Image.ADAPTIVE)
a.save(out + '/one-frame.gif', 'GIF')
a.save(out + '/animated.gif', 'GIF', save_all=True, append_images=[b], duration=200, loop=0)
# HEIC: only a header (ftyp box with brand "heic"); the pipeline refuses it by its magic bytes.
heic = struct.pack('>I', 24) + b'ftypheic' + struct.pack('>I', 0) + b'mif1heic' + b'\x00' * 40
open(out + '/sample.heic', 'wb').write(heic)
