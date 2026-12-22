"""Thread-safe bounded TTL cache, in-flight request coalescing, and cooldowns."""

import threading
import time
from collections import OrderedDict


class TTLCache:
    """Bounded in-memory LRU+TTL cache with optional stale retrieval."""

    def __init__(self, ttl_seconds=600, max_size=256, max_stale_seconds=7200):
        self.ttl_seconds = ttl_seconds
        self.max_size = max_size
        self.max_stale_seconds = max_stale_seconds
        self._store = OrderedDict()
        self._lock = threading.Lock()
        self.hits = 0
        self.misses = 0

    def get(self, key, allow_stale=False):
        now = time.time()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self.misses += 1
                return None, False, None

            age = now - entry["time"]
            if age < self.ttl_seconds:
                self._store.move_to_end(key)
                self.hits += 1
                return entry["data"], True, entry["fetched_at"]

            if allow_stale and age < self.max_stale_seconds:
                self._store.move_to_end(key)
                return entry["data"], True, entry["fetched_at"]

            self.misses += 1
            return None, False, None

    def set(self, key, data, fetched_at=None):
        now = time.time()
        with self._lock:
            self._store[key] = {
                "data": data,
                "time": now,
                "fetched_at": fetched_at,
            }
            self._store.move_to_end(key)
            while len(self._store) > self.max_size:
                self._store.popitem(last=False)

    def stats(self):
        with self._lock:
            return {
                "entries": len(self._store),
                "max_size": self.max_size,
                "ttl_seconds": self.ttl_seconds,
                "hits": self.hits,
                "misses": self.misses,
            }


class CooldownRegistry:
    """Tracks per-upstream cooldown windows after 429 rate-limit responses."""

    def __init__(self, default_cooldown=45, max_cooldown=600):
        self.default_cooldown = default_cooldown
        self.max_cooldown = max_cooldown
        self._cooldowns = {}
        self._lock = threading.Lock()

    def is_limited(self, name):
        with self._lock:
            until = self._cooldowns.get(name, 0)
            return time.time() < until

    def remaining_seconds(self, name):
        with self._lock:
            until = self._cooldowns.get(name, 0)
            return max(0, int(until - time.time()))

    def set_cooldown(self, name, seconds=None):
        duration = self.default_cooldown if seconds is None else seconds
        duration = max(15, min(int(duration), self.max_cooldown))
        with self._lock:
            self._cooldowns[name] = time.time() + duration
        return duration

    def snapshot(self):
        now = time.time()
        with self._lock:
            return {
                name: max(0, int(until - now))
                for name, until in self._cooldowns.items()
                if until > now
            }


class InFlightGroup:
    """Coalesces concurrent identical upstream requests to prevent bursting."""

    def __init__(self):
        self._lock = threading.Lock()
        self._inflight = {}

    def run(self, key, fn):
        with self._lock:
            existing = self._inflight.get(key)
            if existing is None:
                slot = {"event": threading.Event(), "result": None, "error": None}
                self._inflight[key] = slot
                leader = True
            else:
                slot = existing
                leader = False

        if not leader:
            slot["event"].wait(timeout=30)
            if slot["error"] is not None:
                raise slot["error"]
            return slot["result"]

        try:
            res = fn()
            slot["result"] = res
            return res
        except Exception as exc:
            slot["error"] = exc
            raise
        finally:
            with self._lock:
                self._inflight.pop(key, None)
            slot["event"].set()
