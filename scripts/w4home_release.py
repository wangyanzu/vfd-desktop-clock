"""Build and register through the shared W4Home release hook."""
import os
import sys
from pathlib import Path
Import("env", "projenv")
scripts = Path(os.environ.get("W4HOME_SERVER_ROOT", str(Path(env.subst("$PROJECT_DIR")).parent/"w4home-server")))/"scripts"
sys.path.insert(0, str(scripts))
hook = scripts/"platformio-register.py"
exec(compile(hook.read_text(), str(hook), "exec"))
