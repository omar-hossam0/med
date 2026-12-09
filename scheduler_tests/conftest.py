"""Test bootstrap for the Scheduler Agent.

Imports `scheduler_api` from the repository root and pins the service key so the
authenticated routes can be exercised without a real secret.
"""

import os
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

os.environ.setdefault("SCHEDULER_API_KEY", "test-service-key")
os.environ.setdefault("SCHEDULER_MAX_BATCH", "25")
os.environ.setdefault("SCHEDULER_MAX_SLOTS", "200")
