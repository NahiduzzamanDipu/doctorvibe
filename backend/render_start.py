"""Start Django and Celery together on a single free Render web instance."""
import os
import signal
import subprocess
import sys
import time


def run_management_command(*args):
    subprocess.run([sys.executable, "manage.py", *args], check=True)


def main():
    run_management_command("migrate", "--noinput")
    run_management_command("bootstrap_reference")

    children = []
    stopping = False

    def stop_children(_signum, _frame):
        nonlocal stopping
        stopping = True
        for child in children:
            if child.poll() is None:
                child.terminate()

    signal.signal(signal.SIGTERM, stop_children)
    signal.signal(signal.SIGINT, stop_children)

    children.append(
        subprocess.Popen(
            [
                "celery", "-A", "config", "worker", "--beat", "--loglevel=INFO",
                "--concurrency=1", "--max-tasks-per-child=50", "--schedule=/tmp/celerybeat-schedule",
            ],
            env=os.environ.copy(),
        )
    )
    children.append(
        subprocess.Popen(
            [
                "gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:" + os.getenv("PORT", "8000"),
                "--workers", "1", "--timeout", "60", "--access-logfile", "-", "--error-logfile", "-",
            ],
            env=os.environ.copy(),
        )
    )

    try:
        while True:
            exited = next((child for child in children if child.poll() is not None), None)
            if exited is not None:
                if stopping:
                    return 0
                return exited.returncode or 1
            time.sleep(1)
    finally:
        stop_children(signal.SIGTERM, None)
        for child in children:
            try:
                child.wait(timeout=20)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


if __name__ == "__main__":
    raise SystemExit(main())
