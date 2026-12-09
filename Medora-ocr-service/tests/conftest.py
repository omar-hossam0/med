"""Test bootstrap.

``app.config`` validates at import time and refuses to start without
``CAREOS_API_KEY``. That is the intended production behaviour, so the test suite
supplies a key *before* anything imports the app. ``_load_dotenv`` uses
``os.environ.setdefault``, so these values win over a developer's local ``.env``.
"""

from __future__ import annotations

import os

os.environ["CAREOS_API_KEY"] = "test-key"
os.environ["APP_ENV"] = "development"
os.environ["OCR_ENGINE"] = "tesseract"
os.environ["MAX_UPLOAD_MB"] = "20"
os.environ["MAX_PDF_PAGES"] = "50"
# The limiter is exercised by its own unit test; the contract suite would
# otherwise trip it after N requests.
os.environ["RATE_LIMIT_PER_MINUTE"] = "100000"
os.environ["GEMINI_API_KEY"] = ""
