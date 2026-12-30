"""Start and stop one ArduPilot simulator as a separate program."""
import socket
import subprocess
from pathlib import Path

from api.settings import DRONE_DIR, setting

PARAMS = DRONE_DIR / "sim" / "copter.parm"
PORT = 5760
STARTUP_SPEEDUP = 10  # GPS takes about 40 seconds to settle at normal speed


def port_in_use(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


class Simulator:
    """One simulated drone, listening on tcp:127.0.0.1:5760.

    It starts up fast. DroneLink(speedup=...) sets the flying speed just before takeoff.
    """

    def __init__(self) -> None:
        program = setting("ARDUCOPTER_PATH")
        if not program or not Path(program).is_file():
            raise RuntimeError("Set ARDUCOPTER_PATH in drone/.env to your ArduCopter simulator program")
        if port_in_use(PORT):
            raise RuntimeError(f"Port {PORT} is busy. Is another simulator already running?")
        work = DRONE_DIR / ".sitl"
        work.mkdir(exist_ok=True)
        self._log = open(work / "simulator.log", "wb")
        try:
            # --wipe forgets old settings, so every run starts the same way.
            self._process = subprocess.Popen(
                [program, "--model", "+", "--wipe", "--speedup", str(STARTUP_SPEEDUP), "--defaults", str(PARAMS)],
                cwd=work, stdout=self._log, stderr=subprocess.STDOUT,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError:
            self._log.close()
            raise

    def stop(self) -> None:
        self._process.terminate()
        try:
            self._process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self._process.kill()
            self._process.wait()
        self._log.close()

    def __enter__(self) -> "Simulator":
        return self

    def __exit__(self, *_) -> None:
        self.stop()
