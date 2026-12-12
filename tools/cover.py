"""Cover art from real game frames: a heist screenshot + the mirror-check card + the title. Run after browser_check."""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont
H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, HH = 1920, 1080
bg = Image.open(f'{H}/results/shots/6_heist_grab.png').convert('RGB').resize((W, HH), Image.LANCZOS)
shade = Image.linear_gradient('L').rotate(90).resize((W, HH))          # dark on the left, clear on the right
bg = Image.composite(bg, Image.new('RGB', (W, HH), (5, 4, 10)), shade.point(lambda v: int(40 + v * 0.75)))
card = Image.open(f'{H}/results/shots/3_training.png').convert('RGB').crop((60, 462, 1220, 662))
card = card.resize((int(card.width * 0.95), int(card.height * 0.95)), Image.LANCZOS)
bg.paste(card, (90, 700))
d = ImageDraw.Draw(bg)
def font(size, w):
    f = ImageFont.truetype(f'{H}/assets/fonts/Geologica.ttf', size)
    try: f.set_variation_by_axes([w, 0, 0, 0])
    except Exception: pass
    return f
glow = Image.new('RGBA', (W, HH)); gd = ImageDraw.Draw(glow)
gd.text((90, 150), 'Copycat Crew', font=font(150, 800), fill=(255, 61, 242, 255))
bg.paste(glow.filter(ImageFilter.GaussianBlur(18)), (0, 0), glow.filter(ImageFilter.GaussianBlur(18)))
d.text((90, 150), 'Copycat Crew', font=font(150, 800), fill=(255, 238, 253))
d.text((96, 360), 'Drive for 30 seconds. A neural net learns how you drive,', font=font(40, 500), fill=(235, 228, 250))
d.text((96, 414), 'in your browser tab. Then four copies of you run the getaway.', font=font(40, 500), fill=(235, 228, 250))
d.text((96, 500), 'Grab any clone\'s wheel and the whole crew re-learns from you.', font=font(34, 500), fill=(46, 242, 255))
bg.save(f'{H}/results/cover_1920.jpg', quality=92)
bg.resize((1280, 720), Image.LANCZOS).save(f'{H}/assets/cover.jpg', quality=88)
print('ok')
