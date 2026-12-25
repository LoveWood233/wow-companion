"""Read-only acceptance check for a running local WoW bridge. No character data is printed."""
import argparse
import http.client
import json
import time


GAMES = {"forever": (18766, "WCF1"), "retail": (18765, "WCP1")}


def read(port, path):
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        client.request("GET", path)
        response = client.getresponse()
        if response.status != 200:
            raise RuntimeError(f"HTTP {response.status}")
        result = json.load(response)
        if not isinstance(result, dict):
            raise RuntimeError("Invalid bridge response")
        return result
    finally:
        client.close()


def verify(game, attempts=20, get=read, sleep=time.sleep):
    port, protocol = GAMES[game]
    health = get(port, "/health")
    instance = health.get("instanceId")
    if (not instance or not health.get("ok") or health.get("service") != "wow-companion-bridge"
            or health.get("game") != game or health.get("protocol") != protocol):
        raise RuntimeError("Wrong bridge, game or protocol")
    last_seen = last_tick = None
    count = 0
    reason = "No fresh heartbeat"
    for index in range(attempts):
        if index:
            sleep(2)
        state = get(port, "/api/status")
        if state.get("instanceId") != instance:
            raise RuntimeError("Bridge restarted")
        if state.get("source") != "screen":
            raise RuntimeError("Screen capture required, demo data excluded")
        status = state.get("connection") or {}
        snapshot = state.get("snapshot") or {}
        age, seen, tick = state.get("ageSeconds"), state.get("lastSeen"), snapshot.get("tick")
        if (state.get("status") != "live" or state.get("error") or state.get("needsProfile")
                or (state.get("config") or {}).get("paused") or not snapshot.get("online")
                or status.get("phase") != "connected" or status.get("consecutive", 0) < 3
                or not isinstance(age, (float, int)) or not 0 <= age < 5
                or not isinstance(seen, str) or not seen or tick is None):
            count = 0
            reason = ("Grid unreadable. Keep the in-game grid visible."
                      if status.get("reason") == "grid-unreadable" else "Waiting for live character data")
            continue
        reason = "Need three fresh heartbeats"
        if last_seen is None or (seen > last_seen and tick != last_tick):
            count += 1
            last_seen, last_tick = seen, tick
            if count == 3:
                return
    raise RuntimeError(reason)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", choices=GAMES)
    args = parser.parse_args()
    try:
        verify(args.game)
    except RuntimeError as error:
        parser.exit(1, f"INCOMPLETE: {error}\n")
    except (OSError, http.client.HTTPException, ValueError):
        parser.exit(1, "INCOMPLETE: Cannot read the local bridge. Check that it is running.\n")
    print(f"PASS {args.game} {GAMES[args.game][1]}: three fresh screen heartbeats")
