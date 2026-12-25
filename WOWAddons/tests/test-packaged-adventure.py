# Exercise a Windows release with a synthetic screen and the packaged bridge.
import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from unittest.mock import patch

TESTS = Path(__file__).resolve().parent
APP = TESTS.parents[1] / 'wow-companion/apps/stage-tamagotchi'
VERSION = re.search(r"companionReleaseVersion = '(\d+\.\d+\.\d+)'",
                    (APP / 'src/shared/product-version.ts').read_text(encoding='utf-8'))[1]
BRIDGE = APP / f'dist-portable-{VERSION}/win-unpacked/resources/wow-companion-bridge'
if not (BRIDGE / 'server.py').is_file():
    raise SystemExit(f'Package {VERSION} first')
sys.dont_write_bytecode = True
sys.path[:0] = [str(BRIDGE), str(TESTS.parent / 'WoWCompanionBridge')]

from connection import ConnectionReader
from server import BridgeServer, capture_loop
from state import CompanionState
from test_bulk_resume import FakeCapture, FakeWindows, image, snapshot
from test_inventory import fragments, inventory
from test_life_state import life


def frame(tick):
    return image(snapshot(tick=tick, seq=tick, realm=""), protocol="WCF1")


def main():
    state = CompanionState(game='forever')
    reader = ConnectionReader(FakeWindows(), 'forever')
    capture = FakeCapture(frame(1))
    stop = threading.Event()

    def frames():
        tick = 1
        while not stop.wait(.35):
            tick += 1
            capture.image = frame(tick)
            if tick % 3 == 0:
                with state.lock:
                    state.ingest(life(t=tick))
                    for part in fragments(inventory(id=tick, observedAt=int(time.time()))):
                        state.ingest(part)

    with (patch("capture.ScreenCapture", return_value=capture),
          patch("window.WindowsGameWindows", return_value=reader.windows),
          patch("connection.ConnectionReader", return_value=reader),
          BridgeServer(("127.0.0.1", 18766), state) as server):
        tasks = [threading.Thread(target=target, daemon=True) for target in
                 (server.serve_forever, frames, lambda: capture_loop(state, stop))]
        for task in tasks:
            task.start()
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline:
                current = state.view()
                if (current['status'] == 'live' and current['inventory']
                        and current['snapshot'].get('loginId') == 'real-game-login'):
                    break
                time.sleep(.2)
            else:
                raise AssertionError(current['connection']['phase'])
            assert current['inventory']['items'][0]['quantity'] == 12
            print('PASS packaged bridge with synthetic screen, login ID and bags', flush=True)
            return subprocess.call(['node', str(TESTS / 'packaged-adventure.cjs')], timeout=125)
        finally:
            stop.set()
            server.shutdown()
            for task in tasks:
                task.join(timeout=3)


if __name__ == '__main__':
    sys.exit(main())
