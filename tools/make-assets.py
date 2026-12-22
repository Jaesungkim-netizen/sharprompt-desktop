# 앱 아이콘·로고·글꼴·설치 화면 그림을 만든다 (디자인 '발표 무대', 2026-12-22)
# 실행: python3 tools/make-assets.py <sharprompt 저장소> <PretendardVariable.ttf>
#   필요: pip install pillow numpy scipy fonttools brotli
# 결과: ui/(앱 안 화면) · build/(아이콘·설치 화면). 결과물은 저장소에 함께 둔다.
import os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage as nd

SP, FONT = sys.argv[1], sys.argv[2]
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
UI, BUILD = os.path.join(HERE, "ui"), os.path.join(HERE, "build")
NAVY, PAPER, INK2 = (5, 28, 44), (233, 240, 246), (60, 84, 104)


def font(size, weight):
    f = ImageFont.truetype(FONT, size)
    f.set_variation_by_axes([weight])
    return f


def smooth(im, k):
    """배경 제거 때 생긴 톱니 가장자리를 다듬어 k배로 키운다: 가장자리 색은 안쪽 색으로 채우고 윤곽은 새로 그린다"""
    a = np.asarray(im.convert("RGBA")).astype(np.float32)
    alpha = a[..., 3] / 255
    core = nd.binary_erosion(alpha > .9, iterations=2)
    idx = nd.distance_transform_edt(~core, return_distances=False, return_indices=True)
    rgb = a[..., :3][idx[0], idx[1]]
    size = (im.width * k, im.height * k)
    rgb = Image.fromarray(rgb.clip(0, 255).astype(np.uint8)).resize(size, Image.BICUBIC)
    big = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).resize(size, Image.BICUBIC)).astype(np.float32) / 255
    big = nd.gaussian_filter(big, k * 1.5)
    edge = ((big - .5) * 5 + .5).clip(0, 1)
    out = rgb.convert("RGBA")
    out.putalpha(Image.fromarray((edge * 255).astype(np.uint8)))
    return out


def mark(lines=True):
    """로고(어두운 바탕용)에서 심볼만: 별·글자는 빼고, 작은 크기용은 가운데 회색 줄도 뺀다"""
    im = Image.open(os.path.join(SP, "brand/final/logo-dark.png")).convert("RGBA")
    a = np.asarray(im).copy()
    a[:, 378:, 3] = 0                                        # 화살촉 끝(377)에 닿아 있는 별과 글자를 잘라낸다
    lab, n = nd.label(a[..., 3] > 40)
    keep = np.zeros(lab.shape, bool)
    for i, sl in enumerate(nd.find_objects(lab), 1):
        part = lab[sl] == i
        if part.sum() < 60:
            continue
        ribbon = part.sum() > 4000
        if ribbon or lines:
            keep[sl] |= part
    keep = nd.binary_dilation(keep, iterations=1)
    a[..., 3] = np.where(keep, a[..., 3], 0)
    im = Image.fromarray(a)
    im = im.crop(im.getchannel("A").point(lambda v: 255 if v > 60 else 0).getbbox())
    pad = Image.new("RGBA", (im.width + 12, im.height + 12)); pad.paste(im, (6, 6))
    return smooth(pad, 4)


def tile(size, m, inset=0.0, radius=.225, scale=.74, shadow=False):
    """딥블루 둥근 네모 + 심볼. inset = 둘레 여백(맥 아이콘 규격 100/1024)"""
    s = size * 4 if size < 256 else size * 2
    im = Image.new("RGBA", (s, s))
    p = round(s * inset); w = s - 2 * p
    mask = Image.new("L", (s, s)); ImageDraw.Draw(mask).rounded_rectangle([p, p, s - p - 1, s - p - 1], radius=w * radius, fill=255)
    y, x = np.mgrid[0:s, 0:s].astype(np.float32) / s
    t = y[..., None]
    base = np.array((18, 58, 86), np.float32) * (1 - t) + np.array((3, 18, 30), np.float32) * t
    glow = np.exp(-(((x - .5) / .42) ** 2 + ((y - .56) / .30) ** 2))[..., None] * .34      # 무대 조명
    base = base * (1 - glow) + np.array((58, 104, 230), np.float32) * glow
    face = Image.fromarray(base.clip(0, 255).astype(np.uint8)).convert("RGBA"); face.putalpha(mask)
    if shadow:
        sh = Image.new("RGBA", (s, s)); q = Image.new("L", (s, s)); q.paste(mask, (0, round(s * .010))); q = q.filter(ImageFilter.GaussianBlur(s * .012))
        sh.putalpha(q.point(lambda v: int(v * .38))); im.alpha_composite(sh)
    im.alpha_composite(face)
    mw = round(w * scale); mm = m.resize((mw, round(m.height * mw / m.width)), Image.LANCZOS)
    im.alpha_composite(mm, ((s - mw) // 2, (s - mm.height) // 2))
    return im.resize((size, size), Image.LANCZOS)


def lockup(name, h):
    im = smooth(Image.open(os.path.join(SP, f"brand/final/{name}.png")), 2)
    im = im.crop(im.getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox())
    return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)


def stage(w, h, cx=.5, cy=.5, dark=True):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); x /= w; y /= h
    g = np.exp(-(((x - cx) / .55) ** 2 + ((y - cy) / .38) ** 2))[..., None]
    a, b, k = (NAVY, (40, 78, 190), .42) if dark else (PAPER, (170, 192, 246), .50)
    c = np.array(a, np.float32) * (1 - g * k) + np.array(b, np.float32) * g * k
    c += np.random.default_rng(7).uniform(-.5, .5, c.shape)      # 색 띠 방지
    return Image.fromarray(c.clip(0, 255).astype(np.uint8)).convert("RGBA")


full, small = mark(True), mark(False)

# ---- 아이콘
tile(1024, full, inset=100 / 1024, shadow=True).save(os.path.join(BUILD, "icon-mac.png"))
tile(1024, full, inset=.02).save(os.path.join(BUILD, "icon.png"))
sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
frames = [tile(s, small if s <= 32 else full, inset=0 if s <= 32 else .02, scale=.86 if s <= 32 else .78) for s in sizes]
frames[-1].save(os.path.join(BUILD, "icon.ico"), sizes=[(s, s) for s in sizes], append_images=frames[:-1])
tile(256, full, inset=.02).save(os.path.join(UI, "icon.png"))

# ---- 앱 안 화면의 로고 (어두운 바탕용·밝은 바탕용)
for n in ("dark", "light"):
    lockup(f"logo-{n}", 160).save(os.path.join(UI, f"logo-{n}.png"))

# ---- 맥 dmg 배경 (창 640×420, 2배 그림 함께). Finder 가 파일 이름을 검은 글자로 쓰므로 밝은 바탕
for k, suf in ((1, ""), (2, "@2x")):
    W, H = 640 * k, 420 * k
    im = stage(W, H, .5, .52, dark=False); d = ImageDraw.Draw(im)
    lg = lockup("logo-light", 44 * k); im.alpha_composite(lg, ((W - lg.width) // 2, 36 * k))
    f = font(15 * k, 600); s = "SharPrompt를 응용 프로그램 폴더로 끌어 놓으세요"
    d.text(((W - d.textlength(s, font=f)) / 2, 100 * k), s, font=f, fill=NAVY)
    f = font(12 * k, 500); s = "Drag SharPrompt into Applications"
    d.text(((W - d.textlength(s, font=f)) / 2, 124 * k), s, font=f, fill=INK2)
    big = Image.new("RGBA", (W * 2, H * 2)); e = ImageDraw.Draw(big); u = 2 * k; y = 250 * u; c = (31, 79, 224, 255)
    e.line([(286 * u, y), (350 * u, y)], fill=c, width=4 * u)
    e.line([(338 * u, y - 13 * u), (352 * u, y), (338 * u, y + 13 * u)], fill=c, width=4 * u, joint="curve")
    for px, py in ((286, 250), (338, 237), (338, 263)): e.ellipse([(px - 2) * u, (py - 2) * u, (px + 2) * u, (py + 2) * u], fill=c)
    im.alpha_composite(big.resize((W, H), Image.LANCZOS))
    im.convert("RGB").save(os.path.join(BUILD, f"background{suf}.png"))

# ---- 윈도우 설치 프로그램 그림 (NSIS 규격: 옆 그림 164×314, 위 그림 150×57, 24비트 bmp)
im = stage(164 * 4, 314 * 4, .5, .42)
m = full.resize((430, round(full.height * 430 / full.width)), Image.LANCZOS); im.alpha_composite(m, ((656 - 430) // 2, 330))
d = ImageDraw.Draw(im)
for y, s, z, w, c in ((800, "SharPrompt", 84, 800, (255, 255, 255)), (920, "전략가의 AI 프롬프트 첨삭", 45, 500, (185, 204, 219))):
    f = font(z, w); d.text(((656 - d.textlength(s, font=f)) / 2, y), s, font=f, fill=c)
im.convert("RGB").resize((164, 314), Image.LANCZOS).save(os.path.join(BUILD, "installerSidebar.bmp"))
im = Image.new("RGBA", (600, 228), (255, 255, 255, 255)); lg = lockup("logo-light", 112); im.alpha_composite(lg, (600 - lg.width - 36, 58))
im.convert("RGB").resize((150, 57), Image.LANCZOS).save(os.path.join(BUILD, "installerHeader.bmp"))

# ---- 글꼴: 한글 2,350자 + 로마자·문장부호만 담은 Pretendard 가변 글꼴 (인터넷이 없어도 같은 글꼴로 보이게)
ks = "".join(bytes([a, b]).decode("euc-kr") for a in range(0xB0, 0xC9) for b in range(0xA1, 0xFF))
extra = "".join(chr(c) for c in range(0x20, 0x17F)) + "–—‘’“”…·•›‹→←©™₩、。「」『』"
open("/tmp/_glyphs.txt", "w").write(ks + extra)
subprocess.run([sys.executable, "-m", "fontTools.subset", FONT, "--text-file=/tmp/_glyphs.txt", "--flavor=woff2",
                "--layout-features=kern,liga,calt,ccmp,locl,mark", "--output-file=" + os.path.join(UI, "pretendard.woff2")], check=True)
