# Generates site/img/cover-1280x720.png (Open Graph image). Run: python make_cover.py
from PIL import Image, ImageDraw, ImageFont
W, H = 1280, 720
im = Image.new("RGB", (W, H), "#1f5f4a")
d = ImageDraw.Draw(im)
def font(size, bold=False):
    for name in (["segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"] if bold else ["segoeui.ttf", "arial.ttf", "DejaVuSans.ttf"]):
        try: return ImageFont.truetype(name, size)
        except OSError: pass
    return ImageFont.load_default()
d.rectangle([0, H - 18, W, H], fill="#e2b04a")
d.text((80, 90), "FREE CALCULATOR", font=font(34, True), fill="#e2b04a")
d.text((80, 140), "Holiday Tipping", font=font(104, True), fill="#ffffff")
d.text((80, 255), "Calculator 2026", font=font(104, True), fill="#ffffff")
d.text((80, 400), "How much to tip your mail carrier, nanny, cleaner,", font=font(40), fill="#d9ece4")
d.text((80, 452), "teacher, doorman and more, added into one budget.", font=font(40), fill="#d9ece4")
y = 560
for label in ["Etiquette ranges", "USPS $20 rule", "Print / CSV / share"]:
    w = d.textlength(label, font=font(30, True)) + 44
    d.rounded_rectangle([80 if y == 560 and label == "Etiquette ranges" else x, y, (80 if label == "Etiquette ranges" else x) + w, y + 58], radius=29, fill="#174a3a")
    x0 = 80 if label == "Etiquette ranges" else x
    d.text((x0 + 22, y + 11), label, font=font(30, True), fill="#ffffff")
    x = x0 + w + 16
d.text((W - 80, 110), "QuietStack Labs", font=font(28), fill="#d9ece4", anchor="ra")
im.save("site/img/cover-1280x720.png", optimize=True)
