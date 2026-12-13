"""Configure an offline scheduler before pytest imports scheduler_api."""

import os
import pathlib
import secrets
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

os.environ["PYTHON_DOTENV_DISABLED"] = "1"
os.environ["LANGSMITH_TRACING"] = "false"
os.environ["LANGCHAIN_TRACING_V2"] = "false"
os.environ["GROQ_API_KEY"] = secrets.token_hex(32)
os.environ["SCHEDULER_API_KEY"] = secrets.token_hex(32)
os.environ["SCHEDULER_MAX_BATCH"] = "25"
os.environ["SCHEDULER_MAX_SLOTS"] = "200"
