from __future__ import annotations

import sys
from pathlib import Path

# Ensure `backend/` is importable when running `python -m pytest backend/tests` from repo root
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
