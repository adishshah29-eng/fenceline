"""Settings from drone/.env and the environment, and the site map from shared/zones.json."""
import json
import os
from pathlib import Path

DRONE_DIR = Path(__file__).resolve().parent.parent
ZONES_FILE = DRONE_DIR.parent / "shared" / "zones.json"


def setting(name: str, default: str = "") -> str:
    """A real environment variable wins over the same name in drone/.env."""
    if name in os.environ:
        return os.environ[name]
    env_file = DRONE_DIR / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            key, sep, value = line.partition("=")
            if sep and key.strip() == name:
                return value.strip() or default
    return default


def load_site() -> dict:
    return json.loads(ZONES_FILE.read_text(encoding="utf-8"))
