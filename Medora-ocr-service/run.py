"""Convenience launcher: python run.py

Binds 127.0.0.1:8001 by default.

* Port 8001, because midecalRag already binds 8000 and the two would collide
  (risk R12 in OCR_INTEGRATION_ACTION_PLAN.md).
* Loopback, because this service must never be reachable unauthenticated from
  the network. Only Backend/ calls it. Override with OCR_HOST/OCR_PORT when a
  container or a different deployment topology requires it.
"""

import os

import uvicorn

if __name__ == "__main__":
    host = os.getenv("OCR_HOST", "127.0.0.1")
    port = int(os.getenv("OCR_PORT", "8001"))
    uvicorn.run("app.main:app", host=host, port=port, reload=True)
