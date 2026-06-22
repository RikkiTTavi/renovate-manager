#!/usr/bin/env python3
"""Daemon launcher for the Renovate Operator service.

Uses the classic double-fork daemonization pattern so the uvicorn process
survives the parent shell exiting (the dev sandbox's bash tool reaps child
processes when a command finishes, so a plain `&` / `nohup` / `setsid` isn't
enough on its own).

Usage:
    python3 daemon.py          # starts the daemon
    python3 daemon.py --check  # prints "running <pid>" or "stopped"
    python3 daemon.py --stop   # stops the daemon if running

Writes its pid to /home/z/my-project/mini-services/renovate-operator/operator.pid
and logs to operator.log in the same directory.
"""

from __future__ import annotations

import os
import signal
import sys
import time
from pathlib import Path

BASE = Path("/home/z/my-project/mini-services/renovate-operator")
PIDFILE = BASE / "operator.pid"
LOGFILE = BASE / "operator.log"


def _pid_running(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def read_pid() -> int | None:
    try:
        return int(PIDFILE.read_text().strip())
    except (FileNotFoundError, ValueError):
        return None


def is_running() -> bool:
    pid = read_pid()
    return bool(pid and _pid_running(pid))


def start() -> int:
    if is_running():
        print(f"already running pid={read_pid()}")
        return 0

    # First fork
    if os.fork() > 0:
        # Parent: wait for the daemon to write its pidfile.
        for _ in range(50):
            pid = read_pid()
            if pid and _pid_running(pid):
                print(f"started pid={pid}")
                return 0
            time.sleep(0.1)
        print("daemon did not start (no pidfile)", file=sys.stderr)
        return 1

    # Decouple from parent environment
    os.setsid()
    os.umask(0)

    # Second fork
    if os.fork() > 0:
        os._exit(0)

    # Redirect stdio
    sys.stdout.flush()
    sys.stderr.flush()
    log_fd = os.open(str(LOGFILE), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
    os.dup2(log_fd, 1)
    os.dup2(log_fd, 2)
    devnull = os.open("/dev/null", os.O_RDONLY)
    os.dup2(devnull, 0)
    os.close(log_fd)
    os.close(devnull)

    # Write pidfile
    PIDFILE.write_text(str(os.getpid()) + "\n")

    # Ignore terminal signals
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    signal.signal(signal.SIGTERM, lambda *_: (_cleanup(), os._exit(0)))
    signal.signal(signal.SIGINT, lambda *_: (_cleanup(), os._exit(0)))

    # Exec uvicorn (replaces this process image so the pid stays the same)
    os.chdir(str(BASE))
    os.execvp(
        "python3",
        [
            "python3",
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "0.0.0.0",
            "--port",
            os.environ.get("PORT", "3030"),
        ],
    )
    return 0  # unreachable


def _cleanup() -> None:
    try:
        PIDFILE.unlink()
    except FileNotFoundError:
        pass


def stop() -> int:
    pid = read_pid()
    if not pid or not _pid_running(pid):
        print("not running")
        try:
            PIDFILE.unlink()
        except FileNotFoundError:
            pass
        return 0
    os.kill(pid, signal.SIGTERM)
    for _ in range(30):
        if not _pid_running(pid):
            print(f"stopped pid={pid}")
            _cleanup()
            return 0
        time.sleep(0.1)
    print("did not stop cleanly, sending SIGKILL", file=sys.stderr)
    os.kill(pid, signal.SIGKILL)
    _cleanup()
    return 0


def main() -> int:
    if "--check" in sys.argv:
        if is_running():
            print(f"running {read_pid()}")
        else:
            print("stopped")
        return 0
    if "--stop" in sys.argv:
        return stop()
    return start()


if __name__ == "__main__":
    raise SystemExit(main())
