"""
HUMAN TOYBOX 汎用ゲームアセット前処理パイプライン (scripts/process_game_asset.py)

Nano Banana 等で生成した高精細画像を、商用2Dゲーム(PixiJS v8)で
フチ汚れゼロ・回転ブレゼロ・スマホ軽量で使える透過PNGへ自動変換します。

主な機能:
- green (#00FF00) / magenta (#FF00FF) クロマキー背景の滑らかなアルファ抽出
- エッジ色かぶり除去（Spill Defringe）：半透明ピクセルから緑/マゼンタ成分を数学的に除去し、
  明るい木目・氷・石床の上でもフチ汚れが出ないクリーンな輪郭を保証
- 任意オプション --inner-translucent：ハニカムバリア内側の透過表現を自然保持
- 非透明バウンディングボックス自動検出＆重心センタリング＋対称パディング（回転時の軸ブレ0！）
- 指定解像度（デフォルト512x512）へLANCZOS高品質リサイズ＆PNG最適化出力
"""
import argparse
import os
import sys
import numpy as np
from PIL import Image, ImageFilter


def extract_chroma_alpha(arr_rgb: np.ndarray, key: str, inner_translucent: bool = False):
    r = arr_rgb[:, :, 0].astype(np.float32)
    g = arr_rgb[:, :, 1].astype(np.float32)
    b = arr_rgb[:, :, 2].astype(np.float32)

    if key == 'green':
        # 緑クロマキー: GがR,Bの最大値よりどれだけ飛び抜けているかで距離判定
        rb_max = np.maximum(r, b)
        key_excess = g - rb_max
        # 完全透過(>=42) 〜 完全不透明(<=8) の滑らかソフトマット
        t = np.clip((key_excess - 8.0) / 34.0, 0.0, 1.0)
        alpha = 1.0 - t

        # Spill Defringe（緑かぶり除去）：エッジの半透明部でGをmax(R,B)側へ引き戻す
        defringe_mask = (key_excess > 4.0) & (alpha > 0.01)
        g_clean = np.where(defringe_mask, np.minimum(g, rb_max + 4.0), g)
        r_clean, b_clean = r, b

    elif key == 'magenta':
        # マゼンタクロマキー(#FF00FF): min(R,B)がGよりどれだけ高いかで判定（エメラルド・金と0%干渉！）
        rb_min = np.minimum(r, b)
        key_excess = rb_min - g
        t = np.clip((key_excess - 10.0) / 38.0, 0.0, 1.0)
        alpha = 1.0 - t

        # Spill Defringe（マゼンタかぶり除去）
        defringe_mask = (key_excess > 4.0) & (alpha > 0.01)
        r_clean = np.where(defringe_mask, np.minimum(r, g + np.maximum(0.0, r - b) + 6.0), r)
        b_clean = np.where(defringe_mask, np.minimum(b, g + np.maximum(0.0, b - r) + 6.0), b)
        g_clean = g

        if inner_translucent:
            # ハニカムドーム等の内側（中心に近い薄いベール部）はキャラ視認性のため最大透過度を調整
            h, w = alpha.shape
            yy, xx = np.mgrid[0:h, 0:w]
            cy, cx = h * 0.5, w * 0.5
            rad = np.hypot(xx - cx, yy - cy) / (min(h, w) * 0.48)
            lum = (r_clean * 0.299 + g_clean * 0.587 + b_clean * 0.114)
            soft_inner = (rad < 0.72) & (lum > 70.0) & (alpha < 0.92)
            alpha = np.where(soft_inner, alpha * 0.78, alpha)

    elif key == 'blue':
        # 純青クロマキー(#0000FF): エメラルド緑＋コーラル赤（回復ハート等）と0%干渉！
        rg_max = np.maximum(r, g)
        key_excess = b - rg_max
        t = np.clip((key_excess - 10.0) / 36.0, 0.0, 1.0)
        alpha = 1.0 - t
        defringe_mask = (key_excess > 4.0) & (alpha > 0.01)
        b_clean = np.where(defringe_mask, np.minimum(b, rg_max + 4.0), b)
        r_clean, g_clean = r, g

    elif key == 'black_luma':
        # 縁なし自然発光VFX専用：純黒(#000000)背景からの数学的アンプリマルチプライ（黒縁・緑汚れ完全ゼロ！）
        # alpha = max(R,G,B)/255、純色復元 C_pure = C / alpha で、明るい盤面上でも透明感ある自然発光を再現！
        max_c = np.maximum(np.maximum(r, g), b)
        # 暗部ノイズ(<=10)を綺麗に落とし、滑らかな発光透過カーブを作る
        raw_a = np.clip((max_c - 10.0) / 245.0, 0.0, 1.0)
        # 少しメリハリを残しつつ軽やかな透過度へ
        alpha = np.power(raw_a, 0.92)
        safe_div = np.maximum(raw_a, 0.04)
        r_clean = np.clip(r / safe_div, 0.0, 255.0)
        g_clean = np.clip(g / safe_div, 0.0, 255.0)
        b_clean = np.clip(b / safe_div, 0.0, 255.0)
        if inner_translucent:
            h, w = alpha.shape
            yy, xx = np.mgrid[0:h, 0:w]
            rad = np.hypot(xx - w * 0.5, yy - h * 0.5) / (min(h, w) * 0.48)
            alpha = np.where(rad < 0.76, alpha * 0.72, alpha)
    else:
        raise ValueError(f'Unsupported chroma key: {key}')

    # 極めて薄いノイズピクセルを完全クリア（ゴミ残し防止）
    alpha = np.where(alpha < 0.06, 0.0, alpha)

    out = np.zeros((arr_rgb.shape[0], arr_rgb.shape[1], 4), dtype=np.uint8)
    out[:, :, 0] = np.clip(r_clean, 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(g_clean, 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(b_clean, 0, 255).astype(np.uint8)
    out[:, :, 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    return out


def center_and_resize(rgba: np.ndarray, out_w: int, out_h: int, pad_ratio: float = 0.06, stretch: bool = False) -> Image.Image:
    alpha = rgba[:, :, 3]
    ys, xs = np.where(alpha > 20)
    if len(xs) == 0 or len(ys) == 0:
        return Image.fromarray(rgba, mode='RGBA').resize((out_w, out_h), Image.LANCZOS)

    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    crop = Image.fromarray(rgba[y0:y1, x0:x1], mode='RGBA')

    cw, ch = crop.size
    inner_w = max(16, int(round(out_w * (1.0 - pad_ratio * 2.0))))
    inner_h = max(16, int(round(out_h * (1.0 - pad_ratio * 2.0))))
    if stretch:
        nw, nh = inner_w, inner_h
    else:
        scale = min(inner_w / max(1, cw), inner_h / max(1, ch))
        nw = max(1, int(round(cw * scale)))
        nh = max(1, int(round(ch * scale)))
    resized = crop.resize((nw, nh), Image.LANCZOS)

    canvas = Image.new('RGBA', (out_w, out_h), (0, 0, 0, 0))
    ox = (out_w - nw) // 2
    oy = (out_h - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def apply_circular_outline(im: Image.Image, radius: int, color=(28, 16, 59)) -> Image.Image:
    if radius <= 0:
        return im
    arr = np.array(im.convert('RGBA'))
    a = arr[:, :, 3].astype(np.float32) / 255.0
    h, w = a.shape
    padded = np.pad(a, radius, mode='constant', constant_values=0.0)
    dilated = np.zeros_like(a)
    r2 = radius * radius
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            if dx * dx + dy * dy <= r2:
                sl = padded[radius + dy:radius + dy + h, radius + dx:radius + dx + w]
                dilated = np.maximum(dilated, sl)
    # 滑らかなアンチエイリアス輪郭へ微ぼかし＋くっきり濃紺仕上げ
    mask_im = Image.fromarray(np.clip(dilated * 255.0, 0, 255).astype(np.uint8), mode='L')
    mask_im = mask_im.filter(ImageFilter.GaussianBlur(0.55))
    mask_arr = np.clip((np.array(mask_im, dtype=np.float32) / 255.0) * 1.12, 0.0, 1.0)
    outline_arr = np.zeros((h, w, 4), dtype=np.uint8)
    outline_arr[:, :, 0] = color[0]
    outline_arr[:, :, 1] = color[1]
    outline_arr[:, :, 2] = color[2]
    outline_arr[:, :, 3] = np.clip(mask_arr * 255.0, 0, 255).astype(np.uint8)
    outline_im = Image.fromarray(outline_arr, mode='RGBA')
    return Image.alpha_composite(outline_im, im.convert('RGBA'))


def main():
    parser = argparse.ArgumentParser(description='HUMAN TOYBOX Sprite Asset Preprocessor')
    parser.add_argument('input', help='Input image path')
    parser.add_argument('output', help='Output transparent PNG path')
    parser.add_argument('--key', choices=['green', 'magenta', 'blue', 'black_luma'], default='green')
    parser.add_argument('--size', type=int, default=512)
    parser.add_argument('--width', type=int, default=0)
    parser.add_argument('--height', type=int, default=0)
    parser.add_argument('--pad', type=float, default=0.06)
    parser.add_argument('--stretch', action='store_true')
    parser.add_argument('--inner-translucent', action='store_true')
    parser.add_argument('--outline-px', type=int, default=0)
    args = parser.parse_args()

    out_w = args.width if args.width > 0 else args.size
    out_h = args.height if args.height > 0 else args.size

    im = Image.open(args.input).convert('RGB')
    arr = np.array(im)
    rgba = extract_chroma_alpha(arr, args.key, inner_translucent=args.inner_translucent)
    final_im = center_and_resize(rgba, out_w, out_h, pad_ratio=args.pad, stretch=args.stretch)
    if args.outline_px > 0:
        final_im = apply_circular_outline(final_im, args.outline_px)

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    final_im.save(args.output, format='PNG', optimize=True)
    kb = os.path.getsize(args.output) / 1024.0
    print(f'[ASSET OK] {args.output} ({out_w}x{out_h}, {kb:.1f} KB, key={args.key}, outline={args.outline_px}px)')


if __name__ == '__main__':
    main()
