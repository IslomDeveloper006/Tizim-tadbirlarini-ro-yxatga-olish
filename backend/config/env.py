from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent

# .env lives in the repository root. It is deliberately ignored by git.
load_dotenv(ROOT_DIR / ".env")
load_dotenv(BASE_DIR / ".env")
