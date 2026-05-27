import os
import socket
from urllib.parse import urlparse
from pathlib import Path
from dotenv import load_dotenv

# Load env variables relative to script path
script_dir = Path(__file__).parent
env_path = script_dir / "backend" / ".env"
load_dotenv(dotenv_path=env_path)

supabase_url = os.getenv("SUPABASE_URL")
gemini_host = "generativelanguage.googleapis.com"

print("--- Network Diagnostics ---")

if supabase_url:
    parsed = urlparse(supabase_url)
    host = parsed.netloc
    print(f"Testing DNS lookup for Supabase host: '{host}'...")
    try:
        ip = socket.gethostbyname(host)
        print(f"✅ Supabase DNS resolved successfully to IP: {ip}")
    except Exception as e:
        print(f"❌ Supabase DNS Resolution FAILED: {e}")
else:
    print("❌ SUPABASE_URL not configured.")

print(f"\nTesting DNS lookup for Gemini host: '{gemini_host}'...")
try:
    ip = socket.gethostbyname(gemini_host)
    print(f"✅ Gemini DNS resolved successfully to IP: {ip}")
except Exception as e:
    print(f"❌ Gemini DNS Resolution FAILED: {e}")
