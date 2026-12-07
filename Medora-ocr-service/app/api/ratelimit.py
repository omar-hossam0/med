"""Per-caller sliding-window rate limiting (defect S4).

OCR is either CPU-bound (Tesseract) or credit-billed (Gemini), so an
unthrottled endpoint can be used to exhaust the machine or the billing account.
There was no limiter at all before this module.

The window is deliberately in-process and dependency-free. That is honest for a
single-instance deployment, which is what this service is: it is a CPU-bound
worker that scales by adding instances, and each instance should enforce its own
budget. If the service is ever fronted by several replicas behind one gateway,
the gateway must also enforce a limit — this module cannot see other processes.
"""

from __future__ import annotations

import hashlib
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Deque, Dict


@dataclass
class RateDecision:
    allowed: bool
    remaining: int
    retry_after_seconds: int


class SlidingWindowLimiter:
    """At most ``limit`` hits per ``window_seconds`` for a given key."""

    def __init__(self, limit: int, window_seconds: int = 60) -> None:
        self.limit = max(int(limit), 1)
        self.window_seconds = max(int(window_seconds), 1)
        self._hits: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> RateDecision:
        now = time.monotonic()
        cutoff = now - self.window_seconds

        with self._lock:
            bucket = self._hits.get(key)
            if bucket is None:
                bucket = deque()
                self._hits[key] = bucket

            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= self.limit:
                oldest = bucket[0]
                retry_after = max(1, int(self.window_seconds - (now - oldest)) + 1)
                return RateDecision(False, 0, retry_after)

            bucket.append(now)
            self._prune(cutoff)
            return RateDecision(True, self.limit - len(bucket), 0)

    def _prune(self, cutoff: float) -> None:
        """Drop empty or fully-expired buckets so memory tracks active callers."""
        if len(self._hits) < 1024:
            return
        stale = [key for key, bucket in self._hits.items() if not bucket or bucket[-1] <= cutoff]
        for key in stale:
            self._hits.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


def caller_key(api_key: str | None, client_host: str | None) -> str:
    """Identify a caller without storing the secret itself.

    The API key is hashed so the limiter never holds a plaintext credential in
    memory longer than the request.
    """
    if api_key:
        digest = hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:16]
        return f"key:{digest}"
    return f"ip:{client_host or 'unknown'}"
