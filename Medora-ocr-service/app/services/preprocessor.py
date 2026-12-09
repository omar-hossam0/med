"""Image preprocessing utilities to improve OCR accuracy on medical scans and photos."""

from __future__ import annotations

import cv2
import numpy as np
from PIL import Image, ImageOps


def normalize_orientation(pil_img: Image.Image) -> Image.Image:
    """Apply EXIF orientation and convert to RGB."""
    img = ImageOps.exif_transpose(pil_img)
    if img.mode != "RGB":
        img = img.convert("RGB")
    return img


def preprocess_for_ocr(pil_img: Image.Image) -> Image.Image:
    """Clean and enhance a medical document image for OCR.

    Steps:
    1. EXIF orientation normalization.
    2. Upscale small images so fine lab values and units remain legible.
    3. Convert to grayscale and gently denoise.
    4. Enhance local contrast with CLAHE **only when the image is genuinely
       flat**. See `_apply_contrast_enhancement` for why this is conditional.
    """
    img = normalize_orientation(pil_img)
    rgb = np.array(img)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    # Upscale low-resolution images to improve character recognition
    height, width = gray.shape[:2]
    min_dim = min(height, width)
    if min_dim < 1000:
        scale = min(2.0, 1200.0 / max(min_dim, 1))
        gray = cv2.resize(
            gray,
            (int(width * scale), int(height * scale)),
            interpolation=cv2.INTER_CUBIC,
        )

    # Light denoising while preserving thin Arabic diacritics & decimal points
    denoised = cv2.fastNlMeansDenoising(gray, None, h=8, templateWindowSize=7, searchWindowSize=21)

    return Image.fromarray(_apply_contrast_enhancement(denoised))


# Below this 5th-95th percentile spread an image is considered flat enough to
# benefit from local contrast enhancement. A normal phone photo is well above it.
FLAT_CONTRAST_THRESHOLD = 140


def _apply_contrast_enhancement(gray: np.ndarray) -> np.ndarray:
    """CLAHE, but only on images that actually need it.

    Unconditional CLAHE was actively destroying text. Measured on a real
    prescription photo (461x665, tonal spread 202): applying CLAHE at
    clipLimit 2.0 or 1.0 dropped key-token recovery from 4/5 to 1/5 — the thin
    Latin strokes in "Efemyo Eye Drop" were amplified into noise and lost
    entirely. At clipLimit 0.5 the damage disappeared, which confirms the cause
    is over-amplification on an image that already has full tonal range.

    So the enhancement is gated on measured contrast: flat scans and thermal
    prints (where CLAHE genuinely helps) still get it; normal photos, which
    already span the tonal range, are left alone.
    """
    low, high = np.percentile(gray, [5, 95])
    if (high - low) >= FLAT_CONTRAST_THRESHOLD:
        return gray

    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return clahe.apply(gray)
