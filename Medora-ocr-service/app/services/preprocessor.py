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
    4. Enhance local contrast with CLAHE (works well on uneven phone photos & thermal prints).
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

    # Contrast Limited Adaptive Histogram Equalization
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(denoised)

    return Image.fromarray(enhanced)
